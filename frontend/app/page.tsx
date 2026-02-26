"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import BottomBar, { type GameState } from "@/app/components/BottomBar";
import TopOverlay from "@/app/components/TopOverlay";

type BoardNode = { id: number; q: number; r: number; x: number; y: number };
type BoardData = {
  nodes: BoardNode[];
  neighbors: Record<number, number[]>;
  homeA: number[];
  homeB: number[];
  goalA: number[];
  goalB: number[];
  viewBox: { minX: number; minY: number; width: number; height: number };
  dirs: [number, number][];
};

const API = "http://localhost:8000";

// Rotate so the current player's home points DOWN.
// If it’s not pointing down on A’s turn, tweak this by ±30° steps.
const BASE_ANGLE_A_POINTS_DOWN = 90;

// UI layout
const BOTTOM_BAR_H = 84; // px; used to keep board from being hidden behind the bar

export default function Home() {
  const [board, setBoard] = useState<BoardData | null>(null);
  const [gameId, setGameId] = useState<string | null>(null);
  const [state, setState] = useState<GameState | null>(null);

  const [selected, setSelected] = useState<number | null>(null);
  const [moveStart, setMoveStart] = useState<number | null>(null);
  const [path, setPath] = useState<number[]>([]);
  const [moveKind, setMoveKind] = useState<"step" | "jump" | null>(null);

  const [legalSteps, setLegalSteps] = useState<number[]>([]);
  const [legalJumpLandings, setLegalJumpLandings] = useState<number[]>([]);

  const jumpCacheRef = useRef<Map<string, number[]>>(new Map());

  const nodeById = useMemo(() => {
    const m = new Map<number, BoardNode>();
    board?.nodes.forEach((n) => m.set(n.id, n));
    return m;
  }, [board]);

  const resetSelection = () => {
    setSelected(null);
    setMoveStart(null);
    setPath([]);
    setMoveKind(null);
    setLegalSteps([]);
    setLegalJumpLandings([]);
  };

  const fetchJumpLandings = async (fromId: number, version: number) => {
    if (!gameId) return [];
    const cacheKey = `${version}:${fromId}`;
    const cached = jumpCacheRef.current.get(cacheKey);
    if (cached) return cached;

    const res = await fetch(`${API}/game/${gameId}/jump_landings/${fromId}`);
    const data = await res.json();
    const landings: number[] = Array.isArray(data.jumpLandings)
      ? data.jumpLandings
      : [];
    jumpCacheRef.current.set(cacheKey, landings);
    return landings;
  };

  const newGame = async () => {
    const g = await fetch(`${API}/game/new`, { method: "POST" }).then((r) =>
      r.json(),
    );
    setGameId(g.gameId);
    setState(g.state);
    jumpCacheRef.current.clear();
    resetSelection();
  };

  const confirmMove = async () => {
    if (!state || !gameId) return;
    if (moveStart === null || path.length === 0) return;

    const res = await fetch(`${API}/game/${gameId}/move`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        seat: state.turn,
        from: moveStart,
        path,
        clientVersion: state.version,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      alert(data.detail || "Move failed");
      return;
    }

    setState(data.state);
    jumpCacheRef.current.clear();
    resetSelection();
  };

  const undo = () => {
    if (path.length === 0) return;
    const next = path.slice(0, -1);
    setPath(next);
    if (next.length === 0) setMoveKind(null);
  };

  useEffect(() => {
    (async () => {
      const b = await fetch(`${API}/board`).then((r) => r.json());
      setBoard(b);

      const g = await fetch(`${API}/game/new`, { method: "POST" }).then((r) =>
        r.json(),
      );
      setGameId(g.gameId);
      setState(g.state);
      jumpCacheRef.current.clear();
    })();
  }, []);

  useEffect(() => {
    if (!board || !state) return;

    let cancelled = false;

    (async () => {
      if (moveKind === "step") {
        if (!cancelled) {
          setLegalSteps([]);
          setLegalJumpLandings([]);
        }
        return;
      }

      if (moveStart !== null && path.length > 0 && moveKind === "jump") {
        const cur = path[path.length - 1];
        const jumps = await fetchJumpLandings(cur, state.version);

        if (!cancelled) {
          setLegalSteps([]);
          setLegalJumpLandings(jumps);
        }
        return;
      }

      if (selected !== null) {
        const steps = (board.neighbors[selected] || []).filter(
          (nb) => state.pieces[nb] === null,
        );
        const jumps = await fetchJumpLandings(selected, state.version);

        if (!cancelled) {
          setLegalSteps(steps);
          setLegalJumpLandings(jumps);
        }
        return;
      }

      if (!cancelled) {
        setLegalSteps([]);
        setLegalJumpLandings([]);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [board, state, selected, moveStart, path, moveKind, gameId]);

  const highlighted = useMemo(() => {
    const s = new Set<number>();
    legalSteps.forEach((x) => s.add(x));
    legalJumpLandings.forEach((x) => s.add(x));
    return s;
  }, [legalSteps, legalJumpLandings]);

  const onClickNode = (nodeId: number) => {
    if (!state || state.status !== "playing") return;

    // Reset any unconfirmed move by clicking the start position.
    if (moveStart !== null && path.length > 0 && nodeId === moveStart) {
      setPath([]);
      setMoveKind(null);
      setSelected(moveStart);
      return;
    }

    // If chaining jumps, only accept highlighted jump landings.
    if (moveStart !== null && path.length > 0 && moveKind === "jump") {
      if (highlighted.has(nodeId)) setPath((p) => [...p, nodeId]);
      return;
    }

    const occ = state.pieces[nodeId];

    // Selecting a piece that belongs to current turn
    if (occ === state.turn) {
      setSelected(nodeId);
      setMoveStart(nodeId);
      setPath([]);
      setMoveKind(null);
      return;
    }

    // Picking a destination (step or first jump)
    if (selected !== null && highlighted.has(nodeId)) {
      if (legalSteps.includes(nodeId)) {
        setMoveKind("step");
        setPath([nodeId]);
        return;
      }
      if (legalJumpLandings.includes(nodeId)) {
        setMoveKind("jump");
        setPath([nodeId]);
        return;
      }
    }
  };

  if (!board || !state) return <div className="min-h-screen p-6">Loading…</div>;

  const vb = board.viewBox;

  // ✅ Correct rotation center (must include minX/minY)
  const cx = vb.minX + vb.width / 2;
  const cy = vb.minY + vb.height / 2;

  // ✅ Pad viewBox so rotation never clips at top/bottom
  const PAD = 60; // try 40–100 if needed
  const paddedViewBox = `${vb.minX - PAD} ${vb.minY - PAD} ${
    vb.width + PAD * 2
  } ${vb.height + PAD * 2}`;

  const turnAngle =
    state.turn === "A"
      ? BASE_ANGLE_A_POINTS_DOWN
      : BASE_ANGLE_A_POINTS_DOWN + 180;

  // ✅ Color helpers (ensures polyline matches the MOVING piece, not just state.turn)
  const seatColor = (seat: "A" | "B") => (seat === "A" ? "#a855f7" : "#22c55e");

  const movingSeat =
    moveStart !== null ? (state.pieces[moveStart] as "A" | "B" | null) : null;

  // Fallback to state.turn if movingSeat is null for any reason
  const activeSeat = movingSeat ?? state.turn;
  const activeColor = seatColor(activeSeat);

  return (
    <div className="relative min-h-screen w-full bg-linear-to-br from-[#0f0f14] via-[#12121a] to-[#0f0f14] text-gray-200">
      {/* Top overlay */}
      <TopOverlay
        turn={state.turn}
        status={state.status}
        winner={state.winner}
      />

      {/* BOARD */}
      <div
        className="absolute left-0 top-0 w-full overflow-hidden"
        style={{ height: `calc(100vh - ${BOTTOM_BAR_H}px)` }}
      >
        <svg
          viewBox={paddedViewBox}
          className="h-full w-full"
          preserveAspectRatio="xMidYMid meet"
        >
          <g
            style={{
              transformOrigin: `${cx}px ${cy}px`,
              transform: `rotate(${turnAngle}deg)`,
              transition: "transform 300ms ease-in-out",
            }}
          >
            {board.nodes.map((n) => {
              const occ = state.pieces[n.id];
              const isSel =
                n.id === selected ||
                (path.length > 0 && n.id === path[path.length - 1]);
              const isHi = highlighted.has(n.id);

              // Selection stroke matches the piece color (prevents “purple accents” on green moves)
              const selColor = occ ? seatColor(occ) : activeColor;

              return (
                <g
                  key={n.id}
                  onClick={() => onClickNode(n.id)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={n.x}
                    cy={n.y}
                    r={10}
                    stroke={isSel ? selColor : "#27272a"}
                    strokeWidth={isSel ? 2.5 : 1}
                    fill={isHi ? "#1f1f2a" : "#15151d"}
                    style={
                      isSel
                        ? { filter: `drop-shadow(0 0 6px ${selColor})` }
                        : undefined
                    }
                  />

                  {occ && (
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={7}
                      fill={seatColor(occ)}
                      style={{
                        filter: `drop-shadow(0 0 6px ${seatColor(occ)})`,
                      }}
                    />
                  )}
                </g>
              );
            })}

            {moveStart !== null && path.length > 0 && (
              <polyline
                fill="none"
                stroke={activeColor}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ filter: `drop-shadow(0 0 8px ${activeColor})` }}
                points={[
                  nodeById.get(moveStart),
                  ...path.map((id) => nodeById.get(id)),
                ]
                  .filter(Boolean)
                  .map((p: any) => `${p.x},${p.y}`)
                  .join(" ")}
              />
            )}
          </g>
        </svg>
      </div>

      {/* Bottom bar */}
      <BottomBar
        state={state}
        selected={selected}
        path={path}
        moveKind={moveKind}
        bottomBarHeight={BOTTOM_BAR_H}
        onConfirm={confirmMove}
        onUndo={undo}
        onCancel={resetSelection}
        onNewGame={newGame}
      />
    </div>
  );
}
