from __future__ import annotations

import asyncio
import random
import time
import uuid
from typing import Dict, Optional

from fastapi import (
    Cookie,
    FastAPI,
    Header,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from board import HOME_A_ID, HOME_B_ID, get_board_render_data
from rules import (
    Move,
    apply_move,
    validate_move,
    legal_jump_landings,
    legal_step_landings,
    legal_jump_sequences,
    other_seat,
)

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,  # cookies allowed (optional now)
    allow_methods=["*"],
    allow_headers=["*"],
)

BOARD = get_board_render_data(size=18.0, padding=28.0)
NODE_IDS = [n["id"] for n in BOARD["nodes"]]

GAMES: Dict[str, dict] = {}

ROOMS: Dict[str, dict] = {}  # code -> room dict
ROOM_SOCKETS: Dict[str, Dict[str, WebSocket]] = {}  # code -> sid -> ws

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
ROOM_TTL_SECONDS = 60 * 60  # 1 hour

# A reload also closes the connection, so give players time to come back.
RECONNECT_SECONDS = 15
LEAVE_TIMERS: Dict[tuple[str, str], asyncio.Task] = {}  # (code, sid) -> timer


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
            gid = room.get("gameId")
            if gid:
                GAMES.pop(gid, None)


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


def cancel_leave_timer(code: str, sid: str):
    timer = LEAVE_TIMERS.pop((code, sid), None)
    if timer:
        timer.cancel()


def start_leave_timer(code: str, sid: str):
    """The player loses if they do not reconnect in time."""

    async def wait_then_forfeit():
        await asyncio.sleep(RECONNECT_SECONDS)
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
    return {"gameId": game_id, "state": state}


@app.get("/game/{game_id}")
def game_get(game_id: str):
    state = GAMES.get(game_id)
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
    state = GAMES.get(game_id)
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
    return {"state": new_state}


@app.get("/game/{game_id}/jump_landings/{node_id}")
def jump_landings(game_id: str, node_id: int):
    state = GAMES.get(game_id)
    if not state:
        raise HTTPException(status_code=404, detail="Game not found")
    pieces = state["pieces"]
    return {"jumpLandings": [land for (_over, land) in legal_jump_landings(pieces, node_id)]}


class AiMoveRequest(BaseModel):
    difficulty: str = "easy"
    clientVersion: Optional[int] = None


@app.post("/game/{game_id}/ai_move")
def game_ai_move(game_id: str, req: AiMoveRequest):
    state = GAMES.get(game_id)
    if not state:
        raise HTTPException(status_code=404, detail="Game not found")

    if state["status"] != "playing":
        raise HTTPException(status_code=400, detail="Game is not in playing state.")

    if req.clientVersion is not None and req.clientVersion != state["version"]:
        raise HTTPException(status_code=409, detail="State out of date. Refresh state.")

    seat = state["turn"]
    pieces = state["pieces"]

    legal_moves: list[Move] = []

    for node_id, occ in pieces.items():
        if occ != seat:
            continue

        for dest in legal_step_landings(pieces, node_id):
            legal_moves.append(Move(seat=seat, start=node_id, path=[dest]))

        for seq in legal_jump_sequences(pieces, node_id):
            if seq:
                legal_moves.append(Move(seat=seat, start=node_id, path=seq))

    if not legal_moves:
        raise HTTPException(status_code=400, detail="AI has no legal moves.")

    move = random.choice(legal_moves)

    err = validate_move(state, move)
    if err:
        raise HTTPException(status_code=400, detail=f"AI picked invalid move: {err}")

    new_state = apply_move(state, move)
    GAMES[game_id] = new_state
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
    while code in ROOMS:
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
    room = ROOMS.get(code)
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
    state = GAMES.get(gid)
    if not state:
        raise HTTPException(status_code=500, detail="Game state missing")

    body = {"code": code, "seat": seat, "state": state, "sid": sid_val}
    if cookie_val:
        resp = JSONResponse(content=body)
        resp.set_cookie("sid", cookie_val, httponly=True, samesite="lax")
        return resp
    return body


@app.get("/room/{code}/jump_landings/{node_id}")
def room_jump_landings(code: str, node_id: int):
    code = code.strip().upper()
    room = ROOMS.get(code)
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    gid = room["gameId"]
    state = GAMES.get(gid)
    if not state:
        raise HTTPException(status_code=404, detail="Game not found")

    pieces = state["pieces"]
    return {"jumpLandings": [land for (_over, land) in legal_jump_landings(pieces, node_id)]}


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
    room = ROOMS.get(code)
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
    room = ROOMS.get(code)
    if not room:
        await websocket.send_json({"type": "error", "detail": "Room not found"})
        await websocket.close()
        return

    ROOM_SOCKETS.setdefault(code, {})
    ROOM_SOCKETS[code][sid_val] = websocket
    cancel_leave_timer(code, sid_val)

    # The other player may have left before this one arrived.
    for other_sid in room["seats"].values():
        if (
            other_sid
            and other_sid not in ROOM_SOCKETS[code]
            and (code, other_sid) not in LEAVE_TIMERS
        ):
            start_leave_timer(code, other_sid)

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
            start_leave_timer(code, sid_val)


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
    room = ROOMS.get(code)
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    # Only seated players can leave/forfeit
    if not seat_for_sid(room, sid_val):
        raise HTTPException(status_code=403, detail="You are not in this room")

    await forfeit_room(code, sid_val)
    return {"ok": True}