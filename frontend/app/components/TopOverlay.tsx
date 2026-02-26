"use client";

export type Seat = "A" | "B";

export type GameStatus = "playing" | "finished";

type Props = {
  turn: Seat;
  status: GameStatus;
  winner: Seat | null;
};

export default function TopOverlay({
  turn,
  status,
  winner,
}: Props) {
  const activeColor = turn === "A" ? "#a855f7" : "#22c55e";

  return (
    <div className="pointer-events-none absolute left-0 top-0 w-full p-4">
      <div
        className="pointer-events-auto inline-flex items-center gap-4 rounded-xl border border-zinc-800 bg-[#12121a]/80 px-5 py-3 backdrop-blur-xl"
        style={{
          boxShadow: `0 0 20px ${activeColor}20`,
        }}
      >
        {/* Turn Indicator */}
        <div className="flex items-center gap-3">
          <div
            className="h-3 w-3 rounded-full"
            style={{
              backgroundColor: activeColor,
              boxShadow: `0 0 8px ${activeColor}`,
            }}
          />
          <div className="text-sm font-medium text-zinc-400">
            Turn
          </div>
          <div
            className="text-sm font-mono font-semibold"
            style={{
              color: activeColor,
              textShadow: `0 0 8px ${activeColor}`,
            }}
          >
            {turn}
          </div>
        </div>

        {/* Winner */}
        {status === "finished" && winner && (
          <div
            className="ml-4 rounded-md border px-3 py-1 text-xs font-semibold"
            style={{
              borderColor: winner === "A" ? "#a855f7" : "#22c55e",
              color: winner === "A" ? "#a855f7" : "#22c55e",
              boxShadow: `0 0 12px ${
                winner === "A" ? "#a855f7" : "#22c55e"
              }40`,
            }}
          >
            Winner: {winner}
          </div>
        )}
      </div>
    </div>
  );
}