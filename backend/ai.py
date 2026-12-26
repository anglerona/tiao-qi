from __future__ import annotations

import random
from collections import deque
from typing import Dict, List, Optional

from board import GOAL_A_ID, GOAL_B_ID, POS_OF
from rules import (
    Move,
    NodeId,
    Seat,
    legal_jump_landings,
    legal_step_landings,
    swap_holes,
)

Pieces = Dict[NodeId, Optional[Seat]]

# How many of the best-looking moves the medium AI studies more closely.
MOVES_TO_STUDY = 12
# The next move counts a little less, because the board may change before it.
NEXT_MOVE_WEIGHT = 0.9


def distance(a: NodeId, b: NodeId) -> int:
    """How many steps apart two holes are."""
    dq = POS_OF[a][0] - POS_OF[b][0]
    dr = POS_OF[a][1] - POS_OF[b][1]
    return max(abs(dq), abs(dr), abs(dq + dr))


def costs_to_goal(goal: List[NodeId]) -> Dict[NodeId, int]:
    # The tip is the goal hole at the very end of the star's point.
    tip = max(goal, key=lambda n: abs(POS_OF[n][0]))
    # Squared, so pieces far behind matter most and none get left there.
    return {n: distance(n, tip) ** 2 for n in POS_OF}


COST: Dict[Seat, Dict[NodeId, int]] = {
    "A": costs_to_goal(GOAL_A_ID),
    "B": costs_to_goal(GOAL_B_ID),
}


def all_moves(pieces: Pieces, seat: Seat) -> List[Move]:
    """Every hole each piece can reach, with one short path to each."""
    moves: List[Move] = []
    swaps = swap_holes(pieces, seat)

    for start, occupant in pieces.items():
        if occupant != seat:
            continue

        paths = {n: [n] for n in legal_step_landings(pieces, start, swaps)}

        seen = {start}
        queue = deque([(start, [])])
        while queue:
            node, path = queue.popleft()
            for _over, landing in legal_jump_landings(pieces, node, swaps):
                if landing in seen:
                    continue
                seen.add(landing)
                new_path = path + [landing]
                paths.setdefault(landing, new_path)
                if landing not in swaps:  # a swap ends the move
                    queue.append((landing, new_path))

        moves += [Move(seat=seat, start=start, path=p) for p in paths.values()]

    return moves


def gain(move: Move) -> int:
    """How much closer to the goal this move gets. Higher is better."""
    cost = COST[move.seat]
    return cost[move.start] - cost[move.path[-1]]


def easy_move(pieces: Pieces, seat: Seat) -> Optional[Move]:
    moves = all_moves(pieces, seat)
    return random.choice(moves) if moves else None


def medium_move(pieces: Pieces, seat: Seat) -> Optional[Move]:
    """Picks the best pair: this move, plus the best move it allows next turn."""
    best: List[Move] = []
    best_score = float("-inf")

    moves = sorted(all_moves(pieces, seat), key=gain, reverse=True)
    for move in moves[:MOVES_TO_STUDY]:
        after = dict(pieces)
        end = move.path[-1]
        after[move.start], after[end] = after[end], seat

        next_gain = max((gain(m) for m in all_moves(after, seat)), default=0)
        score = gain(move) + NEXT_MOVE_WEIGHT * max(next_gain, 0)

        if score > best_score:
            best, best_score = [move], score
        elif score == best_score:
            best.append(move)

    return random.choice(best) if best else None
