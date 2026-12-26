import { type GameState, type Seat } from "./BottomBar";

// Holes where this player may trade places with an opponent's piece. This is
// only allowed when their goal has no empty holes. The backend has the same
// rule in rules.py, and it has the final say.
export function swapHoles(
  board: { goalA: number[]; goalB: number[] },
  pieces: GameState["pieces"],
  seat: Seat,
): number[] {
  const goal = seat === "A" ? board.goalA : board.goalB;
  if (goal.some((id) => pieces[id] === null)) return [];
  return goal.filter((id) => pieces[id] !== seat);
}
