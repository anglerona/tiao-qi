from __future__ import annotations

import asyncio
import os
import random
import time
import uuid
from contextlib import asynccontextmanager
from typing import Dict, Literal, Optional

from fastapi import (
    Cookie,
    FastAPI,
    Header,
    HTTPException,
    Query,
    Request,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

import storage
from ai import easy_move, medium_move
from board import HOME_A_ID, HOME_B_ID, get_board_render_data
from rules import (
    Move,
    apply_move,
    validate_move,
    legal_jump_landings,
    other_seat,
    swap_holes,
)
from storage import GAMES, ROOMS, StorageError


@asynccontextmanager
async def lifespan(_app: FastAPI):
    storage.start()
    yield
    storage.stop()


app = FastAPI(lifespan=lifespan)


@app.exception_handler(StorageError)
async def storage_error(_request: Request, _error: StorageError):
    return JSONResponse(
        status_code=503,
        content={"detail": "Could not reach the saved games. Try again."},
    )


# The websites that may use this API, separated by commas.
ALLOWED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,  # cookies allowed (optional now)
    allow_methods=["*"],
    allow_headers=["*"],
)

BOARD = get_board_render_data(size=18.0, padding=28.0)
NODE_IDS = [n["id"] for n in BOARD["nodes"]]

ROOM_SOCKETS: Dict[str, Dict[str, WebSocket]] = {}  # code -> sid -> ws

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
ROOM_TTL_SECONDS = 24 * 60 * 60  # 1 day

# A reload also closes the connection, so give players time to come back.
RECONNECT_SECONDS = 15
# After a server restart, both players have to find their way back. One may be
# much faster than the other, so be more patient.
RESTART_RECONNECT_SECONDS = 120
LEAVE_TIMERS: Dict[tuple[str, str], asyncio.Task] = {}  # (code, sid) -> timer
# Players who connected since the server started: (code, sid)
SEEN_PLAYERS: set[tuple[str, str]] = set()


def now_ts() -> float:
    return time.time()


def gen_code(n: int = 6) -> str:
    return "".join(random.choice(CODE_ALPHABET) for _ in range(n))


def room_cleanup():
    t = now_ts()
    expired = [code for code, room in ROOMS.items() if room.get("expiresAt", 0) < t]
    for code in expired:
        ROOM_SOCKETS.pop(code, None)
        room = ROOMS.pop(code, None)
        if room:
            for sid in room["seats"].values():
                SEEN_PLAYERS.discard((code, sid))
            gid = room.get("gameId")
            if gid:
                GAMES.pop(gid, None)


async def load_room(code: str) -> Optional[dict]:
    """
    Finds a room, and gets its game ready in GAMES. This may ask the database,
    so it runs in a thread and other players do not have to wait.
    """

    def load():
        room = storage.get_room(code)
        if room:
            storage.get_game(room["gameId"])
        return room

    return await asyncio.to_thread(load)


async def save_room_and_game(room: dict):
    def save():
        storage.save_game(room["gameId"])
        storage.save_room(room)

    await asyncio.to_thread(save)


def get_or_set_sid(existing_sid: Optional[str]) -> tuple[str, Optional[str]]:
    """
    Returns (sid_value, cookie_to_set_or_None)
    """
    if existing_sid:
        return existing_sid, None
    new_sid = str(uuid.uuid4())
    return new_sid, new_sid


def read_sid(cookie_sid: Optional[str], header_sid: Optional[str]) -> Optional[str]:
    return cookie_sid or header_sid


async def broadcast_state(code: str):
    room = ROOMS.get(code)
    if not room:
        return
    gid = room["gameId"]
    state = GAMES.get(gid)
    if not state:
        return

    payload = {
        "type": "state",
        "state": state,
        "room": {"code": code, "status": room["status"]},
    }

    sockets = ROOM_SOCKETS.get(code, {})
    dead = []
    for sid, ws in sockets.items():
        try:
            await ws.send_json(payload)
        except Exception:
            dead.append(sid)

    for sid in dead:
        sockets.pop(sid, None)


def seat_for_sid(room: dict, sid: str) -> Optional[str]:
    """Returns "A" or "B", or None if this person is not in the room."""
    for seat, seat_sid in room["seats"].items():
        if seat_sid == sid:
            return seat
    return None


async def forfeit_room(code: str, sid: str):
    """The player with this sid leaves, so the other player wins."""
    room = ROOMS.get(code)
    if not room:
        return
    seat = seat_for_sid(room, sid)
    state = GAMES.get(room["gameId"])
    if not seat or not state:
        return

    # No opponent yet, or the game is already over: nobody to give the win to.
    if room["status"] != "playing" or state["status"] != "playing":
        return

    GAMES[room["gameId"]] = {
        **state,
        "status": "finished",
        "winner": other_seat(seat),
        "version": state["version"] + 1,
        "lastMove": {
            "kind": "forfeit",
            "seat": seat,
            "detail": f"Player {seat} left the game",
        },
    }
    room["status"] = "finished"
    await broadcast_state(code)
    await save_room_and_game(room)


def cancel_leave_timer(code: str, sid: str):
    timer = LEAVE_TIMERS.pop((code, sid), None)
    if timer:
        timer.cancel()


def start_leave_timer(code: str, sid: str, seconds: float):
    """The player loses if they do not reconnect in time."""

    async def wait_then_forfeit():
        await asyncio.sleep(seconds)
        LEAVE_TIMERS.pop((code, sid), None)
        await forfeit_room(code, sid)

    cancel_leave_timer(code, sid)
    LEAVE_TIMERS[(code, sid)] = asyncio.create_task(wait_then_forfeit())


def new_game_state() -> dict:
    pieces: Dict[int, Optional[str]] = {nid: None for nid in NODE_IDS}
    for nid in HOME_A_ID:
        pieces[nid] = "A"
    for nid in HOME_B_ID:
        pieces[nid] = "B"

    return {
        "turn": "A",
        "pieces": pieces,
        "status": "playing",
        "winner": None,
        "version": 1,
        "lastMove": None,
    }


def jump_landings_for_turn(state: dict, node_id: int) -> list[int]:
    """Where the current player can jump to from this hole."""
    pieces = state["pieces"]
    swaps = swap_holes(pieces, state["turn"])
    if node_id in swaps:  # a swap ends the move
        return []
    return [land for (_over, land) in legal_jump_landings(pieces, node_id, swaps)]


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/board")
def board():
    return BOARD


# -----------------------------
# Local/Solo (unchanged)
# -----------------------------

class NewGameResponse(BaseModel):
    gameId: str
    state: dict


@app.post("/game/new", response_model=NewGameResponse)
def game_new():
    game_id = str(uuid.uuid4())
    state = new_game_state()
    GAMES[game_id] = state
    storage.save_game(game_id)
    storage.delete_old()
    return {"gameId": game_id, "state": state}


@app.get("/game/{game_id}")
def game_get(game_id: str):
    state = storage.get_game(game_id)
    if not state:
        raise HTTPException(status_code=404, detail="Game not found")
    return {"state": state}


class MoveRequest(BaseModel):
    seat: str = Field(pattern="^(A|B)$")
    from_node: int = Field(alias="from")
    path: list[int]
    clientVersion: Optional[int] = None


@app.post("/game/{game_id}/move")
def game_move(game_id: str, req: MoveRequest):
    state = storage.get_game(game_id)
    if not state:
        raise HTTPException(status_code=404, detail="Game not found")

    if req.clientVersion is not None and req.clientVersion != state["version"]:
        raise HTTPException(status_code=409, detail="State out of date. Refresh state.")

    move = Move(seat=req.seat, start=req.from_node, path=req.path)
    err = validate_move(state, move)
    if err:
        raise HTTPException(status_code=400, detail=err)

    new_state = apply_move(state, move)
    GAMES[game_id] = new_state
    storage.save_game(game_id)
    return {"state": new_state}


@app.get("/game/{game_id}/jump_landings/{node_id}")
def jump_landings(game_id: str, node_id: int):
    state = storage.get_game(game_id)
    if not state:
        raise HTTPException(status_code=404, detail="Game not found")
    return {"jumpLandings": jump_landings_for_turn(state, node_id)}


class AiMoveRequest(BaseModel):
    difficulty: Literal["easy", "medium"] = "easy"
    clientVersion: Optional[int] = None


@app.post("/game/{game_id}/ai_move")
def game_ai_move(game_id: str, req: AiMoveRequest):
    state = storage.get_game(game_id)
    if not state:
        raise HTTPException(status_code=404, detail="Game not found")

    if state["status"] != "playing":
        raise HTTPException(status_code=400, detail="Game is not in playing state.")

    if req.clientVersion is not None and req.clientVersion != state["version"]:
        raise HTTPException(status_code=409, detail="State out of date. Refresh state.")

    seat = state["turn"]
    pieces = state["pieces"]

    if req.difficulty == "medium":
        move = medium_move(pieces, seat)
    else:
        move = easy_move(pieces, seat)
    if not move:
        raise HTTPException(status_code=400, detail="AI has no legal moves.")

    err = validate_move(state, move)
    if err:
        raise HTTPException(status_code=400, detail=f"AI picked invalid move: {err}")

    new_state = apply_move(state, move)
    GAMES[game_id] = new_state
    storage.save_game(game_id)
    return {"state": new_state, "move": {"seat": seat, "from": move.start, "path": move.path}}


# -----------------------------
# ONLINE
# -----------------------------

class RoomNewResponse(BaseModel):
    code: str
    seat: str
    state: dict
    sid: str


@app.post("/room/new", response_model=RoomNewResponse)
def room_new(
    sid: Optional[str] = Cookie(default=None),
    x_sid: Optional[str] = Header(default=None, alias="X-Session-Id"),
):
    room_cleanup()

    existing_sid = read_sid(sid, x_sid)
    sid_val, cookie_val = get_or_set_sid(existing_sid)

    game_id = str(uuid.uuid4())
    state = new_game_state()
    GAMES[game_id] = state

    code = gen_code()
    while storage.get_room(code):
        code = gen_code()

    ROOMS[code] = {
        "roomId": str(uuid.uuid4()),
        "code": code,
        "gameId": game_id,
        "status": "waiting",
        "seats": {"A": sid_val, "B": None},
        "createdAt": now_ts(),
        "expiresAt": now_ts() + ROOM_TTL_SECONDS,
    }
    ROOM_SOCKETS.setdefault(code, {})
    storage.save_game(game_id)
    storage.save_room(ROOMS[code])
    storage.delete_old()

    body = {"code": code, "seat": "A", "state": state, "sid": sid_val}
    if cookie_val:
        resp = JSONResponse(content=body)
        resp.set_cookie("sid", cookie_val, httponly=True, samesite="lax")
        return resp
    return body


class RoomJoinRequest(BaseModel):
    code: str


class RoomJoinResponse(BaseModel):
    code: str
    seat: str
    state: dict
    sid: str


@app.post("/room/join", response_model=RoomJoinResponse)
def room_join(
    req: RoomJoinRequest,
    sid: Optional[str] = Cookie(default=None),
    x_sid: Optional[str] = Header(default=None, alias="X-Session-Id"),
):
    room_cleanup()

    existing_sid = read_sid(sid, x_sid)
    sid_val, cookie_val = get_or_set_sid(existing_sid)

    code = req.code.strip().upper()
    room = storage.get_room(code)
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    if room["seats"].get("A") == sid_val:
        seat = "A"
    elif room["seats"].get("B") == sid_val:
        seat = "B"
    else:
        if room["seats"].get("B") is None:
            room["seats"]["B"] = sid_val
            room["status"] = "playing"
            seat = "B"
        else:
            raise HTTPException(status_code=409, detail="Room is full")

    room["expiresAt"] = now_ts() + ROOM_TTL_SECONDS

    gid = room["gameId"]
    state = storage.get_game(gid)
    if not state:
        raise HTTPException(status_code=500, detail="Game state missing")
    storage.save_room(room)

    body = {"code": code, "seat": seat, "state": state, "sid": sid_val}
    if cookie_val:
        resp = JSONResponse(content=body)
        resp.set_cookie("sid", cookie_val, httponly=True, samesite="lax")
        return resp
    return body


@app.get("/room/{code}/jump_landings/{node_id}")
def room_jump_landings(code: str, node_id: int):
    code = code.strip().upper()
    room = storage.get_room(code)
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    gid = room["gameId"]
    state = storage.get_game(gid)
    if not state:
        raise HTTPException(status_code=404, detail="Game not found")

    return {"jumpLandings": jump_landings_for_turn(state, node_id)}


class OnlineMoveRequest(BaseModel):
    from_node: int = Field(alias="from")
    path: list[int]
    clientVersion: Optional[int] = None


@app.post("/room/{code}/move")
async def room_move(
    code: str,
    req: OnlineMoveRequest,
    sid: Optional[str] = Cookie(default=None),
    x_sid: Optional[str] = Header(default=None, alias="X-Session-Id"),
):
    room_cleanup()

    sid_val = read_sid(sid, x_sid)
    if not sid_val:
        raise HTTPException(status_code=401, detail="Missing session. Join/create first.")

    code = code.strip().upper()
    room = await load_room(code)
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    if room["seats"].get("A") == sid_val:
        seat = "A"
    elif room["seats"].get("B") == sid_val:
        seat = "B"
    else:
        raise HTTPException(status_code=403, detail="You are not in this room")

    gid = room["gameId"]
    state = GAMES.get(gid)
    if not state:
        raise HTTPException(status_code=404, detail="Game not found")

    if req.clientVersion is not None and req.clientVersion != state["version"]:
        raise HTTPException(status_code=409, detail="State out of date. Refresh state.")

    move = Move(seat=seat, start=req.from_node, path=req.path)
    err = validate_move(state, move)
    if err:
        raise HTTPException(status_code=400, detail=err)

    new_state = apply_move(state, move)
    GAMES[gid] = new_state
    room["expiresAt"] = now_ts() + ROOM_TTL_SECONDS

    await broadcast_state(code)
    await save_room_and_game(room)
    return {"ok": True, "state": new_state}


@app.websocket("/ws/room/{code}")
async def ws_room(
    websocket: WebSocket,
    code: str,
    sid: Optional[str] = Cookie(default=None),
    sid_q: Optional[str] = Query(default=None, alias="sid"),
):
    await websocket.accept()

    sid_val = sid or sid_q
    if not sid_val:
        await websocket.send_json({"type": "error", "detail": "Missing session. Join/create first."})
        await websocket.close()
        return

    code = code.strip().upper()
    try:
        room = await load_room(code)
    except StorageError:
        await websocket.close()  # the player's page will try again
        return
    if not room:
        await websocket.send_json({"type": "error", "detail": "Room not found"})
        await websocket.close()
        return

    ROOM_SOCKETS.setdefault(code, {})
    ROOM_SOCKETS[code][sid_val] = websocket
    SEEN_PLAYERS.add((code, sid_val))
    cancel_leave_timer(code, sid_val)

    # The other player may have left before this one arrived.
    for other_sid in room["seats"].values():
        if (
            other_sid
            and other_sid not in ROOM_SOCKETS[code]
            and (code, other_sid) not in LEAVE_TIMERS
        ):
            seen = (code, other_sid) in SEEN_PLAYERS
            start_leave_timer(
                code,
                other_sid,
                RECONNECT_SECONDS if seen else RESTART_RECONNECT_SECONDS,
            )

    await broadcast_state(code)

    try:
        while True:
            msg = await websocket.receive_json()
            if isinstance(msg, dict) and msg.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        sockets = ROOM_SOCKETS.get(code, {})
        # After a quick reload, the new connection may already be here. Keep it.
        if sockets.get(sid_val) is websocket:
            sockets.pop(sid_val)
        if sid_val not in sockets and code in ROOMS and seat_for_sid(room, sid_val):
            start_leave_timer(code, sid_val, RECONNECT_SECONDS)


@app.post("/room/{code}/leave")
async def room_leave(
    code: str,
    sid: Optional[str] = Cookie(default=None),
    x_sid: Optional[str] = Header(default=None, alias="X-Session-Id"),
):
    sid_val = read_sid(sid, x_sid)
    if not sid_val:
        raise HTTPException(status_code=401, detail="Missing session. Join/create first.")

    code = code.strip().upper()
    room = await load_room(code)
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    # Only seated players can leave/forfeit
    if not seat_for_sid(room, sid_val):
        raise HTTPException(status_code=403, detail="You are not in this room")

    await forfeit_room(code, sid_val)
    return {"ok": True}