"use client";
import { useRouter } from "next/navigation";

export type Seat = "A" | "B";

export type GameState = {
  turn: Seat;
  pieces: Record<number, Seat | null>;
  status: "playing" | "finished";
  winner: Seat | null;
  version: number;
  lastMove: any;
};

type Props = {
  state: GameState;
  selected: number | null;
  path: number[];
  moveKind: "step" | "jump" | null;
  bottomBarHeight?: number;

  onConfirm: () => void;
  onUndo: () => void;
  onCancel: () => void;
  onNewGame: () => void;
  onExit?: () => Promise<void>; // runs before going back to mode select
};

export default function BottomBar({
  state,
  selected,
  path,
  moveKind,
  bottomBarHeight = 84,

  onConfirm,
  onUndo,
  onCancel,
  onNewGame,
  onExit,
}: Props) {
  const router = useRouter();

  const canConfirm = state.status === "playing" && path.length > 0;
  const canUndo = path.length > 0;
  // Only a swap can end on a hole that already has a piece.
  const isSwap = path.length > 0 && state.pieces[path[path.length - 1]] !== null;

  const exitToModes = async () => {
    await onExit?.();
    router.push("/"); // mode select page
  };

  return (
    <div
      className="fixed bottom-0 left-0 z-50 w-full border-t border-zinc-700 bg-[#12121a]/90 backdrop-blur-xl"
      style={{ height: bottomBarHeight }}
    >
      <div className="mx-auto flex h-full max-w-6xl items-center gap-3 px-6">
        <button
          onClick={onConfirm}
          disabled={!canConfirm}
          className="cursor-pointer rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black transition hover:bg-gray-300 disabled:opacity-30"
        >
          {isSwap ? "Confirm Swap" : "Confirm"}
        </button>

        <button
          onClick={onUndo}
          disabled={!canUndo}
          className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-gray-300 transition hover:bg-zinc-800 disabled:opacity-30"
        >
          Undo
        </button>

        <button
          onClick={onCancel}
          className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-gray-300 transition hover:bg-zinc-800"
        >
          Cancel
        </button>

        <button
          onClick={onNewGame}
          className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-gray-300 transition hover:bg-zinc-800"
        >
          New Game
        </button>

        <div className="ml-auto">
          <button
            onClick={exitToModes}
            className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-gray-300 transition hover:bg-zinc-800"
            title="Back to mode selection"
          >
            Exit Game
          </button>
        </div>
      </div>
    </div>
  );
}
