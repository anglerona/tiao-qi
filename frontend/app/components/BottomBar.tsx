"use client";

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
}: Props) {
  const canConfirm = state.status === "playing" && path.length > 0;
  const canUndo = path.length > 0;

  return (
    <div
      className="fixed bottom-0 left-0 z-50 w-full border-t border-zinc-800 bg-[#12121a]/90 backdrop-blur-xl"
      style={{ height: bottomBarHeight }}
    >
      <div className="mx-auto flex h-full max-w-6xl items-center gap-3 px-6">
        <button
          onClick={onConfirm}
          disabled={!canConfirm}
          className="rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-purple-500 disabled:opacity-30"
        >
          Confirm
        </button>

        <button
          onClick={onUndo}
          disabled={!canUndo}
          className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-gray-300 transition hover:bg-zinc-800 disabled:opacity-30"
        >
          Undo
        </button>

        <button
          onClick={onCancel}
          className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-gray-300 transition hover:bg-zinc-800"
        >
          Cancel
        </button>

        <button
          onClick={onNewGame}
          className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-gray-300 transition hover:bg-zinc-800"
        >
          New Game
        </button>

        <div className="ml-auto text-right text-xs text-zinc-400">
          <div>
            Turn:{" "}
            <span
              className={`font-mono ${
                state.turn === "A" ? "text-purple-400" : "text-green-400"
              }`}
            >
              {state.turn}
            </span>{" "}
            • v{state.version}
          </div>
          <div className="opacity-60">
            {selected !== null && <>Selected {selected} • </>}
            {moveKind && <>Move {moveKind} • </>}
            {path.length > 0 && <>Path {path.join("→")}</>}
          </div>
        </div>
      </div>
    </div>
  );
}
