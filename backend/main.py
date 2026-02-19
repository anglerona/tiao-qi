from __future__ import annotations
import uuid
from typing import Dict, Optional
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from board import HOME_A_ID, HOME_B_ID, get_board_render_data
from rules import Move, apply_move, validate_move, legal_jump_landings


app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BOARD = get_board_render_data(size=18.0, padding=28.0)
NODE_IDS = [n["id"] for n in BOARD["nodes"]]

GAMES: Dict[str, dict] = {}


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

