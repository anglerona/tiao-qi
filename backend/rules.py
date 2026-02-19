from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Set, Tuple

from board import DIRS, GOAL_A_ID, GOAL_B_ID, NEIGHBORS_ID, POS_OF, ID_OF, add

Seat = str
NodeId = int


@dataclass(frozen=True)
class Move:
    seat: Seat
    start: NodeId
    path: List[NodeId]


def other_seat(seat: Seat) -> Seat:
    return "B" if seat == "A" else "A"


def is_empty(pieces: Dict[NodeId, Optional[Seat]], node: NodeId) -> bool:
    return pieces.get(node) is None


def occupant(pieces: Dict[NodeId, Optional[Seat]], node: NodeId) -> Optional[Seat]:
    return pieces.get(node)


def legal_step_landings(pieces: Dict[NodeId, Optional[Seat]], start: NodeId) -> List[NodeId]:
    return [nb for nb in NEIGHBORS_ID[start] if is_empty(pieces, nb)]


def legal_jump_landings(pieces: Dict[NodeId, Optional[Seat]], start: NodeId) -> List[Tuple[NodeId, NodeId]]:
    out: List[Tuple[NodeId, NodeId]] = []
    q, r = POS_OF[start]

    for dq, dr in DIRS:
        k = 1
        while True:
            over_ax = (q + dq * k, r + dr * k)
            over_id = ID_OF.get(over_ax)
            if over_id is None:
                break
            if pieces[over_id] is None:
                k += 1
                continue

            landing_ax = (q + dq * (2 * k), r + dr * (2 * k))
            landing_id = ID_OF.get(landing_ax)
            if landing_id is None:
                break
            if pieces[landing_id] is not None:
                break

            clear = True
            for t in range(k + 1, 2 * k):
                mid_ax = (q + dq * t, r + dr * t)
                mid_id = ID_OF.get(mid_ax)
                if mid_id is None or pieces[mid_id] is not None:
                    clear = False
                    break

            if clear:
                out.append((over_id, landing_id))

            break

    return out


def legal_jump_sequences(pieces: Dict[NodeId, Optional[Seat]], start: NodeId) -> List[List[NodeId]]:
    sequences: List[List[NodeId]] = []

    def dfs(current: NodeId, visited: Set[NodeId], path: List[NodeId]):
        for _over, landing in legal_jump_landings(pieces, current):
            if landing in visited:
                continue
            visited.add(landing)
            path.append(landing)

            sequences.append(path.copy())
            dfs(landing, visited, path)

            path.pop()
            visited.remove(landing)

    dfs(start, set(), [])
    return sequences


def validate_move(state: dict, move: Move) -> Optional[str]:
    if state["status"] != "playing":
        return "Game is not in playing state."
    if move.seat != state["turn"]:
        return "Not your turn."

    pieces: Dict[NodeId, Optional[Seat]] = state["pieces"]
    if occupant(pieces, move.start) != move.seat:
        return "You don't have a piece there."
    if not move.path:
        return "Path cannot be empty."
    
    if len(move.path) > 1 and move.path[0] in NEIGHBORS_ID[move.start]:
        return "You cannot combine a step and a jump in the same turn."

    if len(move.path) == 1 and move.path[0] in NEIGHBORS_ID[move.start]:
        if not is_empty(pieces, move.path[0]):
            return "Destination is not empty."
        return None

    current = move.start
    for landing in move.path:
        legal = {land for (_over, land) in legal_jump_landings(pieces, current)}
        if landing not in legal:
            return "Illegal jump sequence."
        current = landing

    return None


def is_win(state: dict, seat: Seat) -> bool:
    pieces: Dict[NodeId, Optional[Seat]] = state["pieces"]
    goal = GOAL_A_ID if seat == "A" else GOAL_B_ID
    return all(pieces.get(n) == seat for n in goal)


def apply_move(state: dict, move: Move) -> dict:
    pieces = dict(state["pieces"])
    pieces[move.start] = None
    pieces[move.path[-1]] = move.seat

    new_state = dict(state)
    new_state["pieces"] = pieces
    new_state["lastMove"] = {"seat": move.seat, "from": move.start, "path": move.path}
    new_state["version"] = state["version"] + 1

    if is_win(new_state, move.seat):
        new_state["status"] = "finished"
        new_state["winner"] = move.seat
    else:
        new_state["turn"] = other_seat(move.seat)

    return new_state
