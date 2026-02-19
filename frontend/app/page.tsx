"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Seat = "A" | "B";
type GameState = {
  turn: Seat;
  pieces: Record<number, Seat | null>;
  status: "playing" | "finished";
  winner: Seat | null;
  version: number;
  lastMove: any;
};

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
    const landings: number[] = Array.isArray(data.jumpLandings) ? data.jumpLandings : [];
    jumpCacheRef.current.set(cacheKey, landings);
    return landings;
  };

  const newGame = async () => {
    const g = await fetch(`${API}/game/new`, { method: "POST" }).then((r) => r.json());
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

      const g = await fetch(`${API}/game/new`, { method: "POST" }).then((r) => r.json());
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
        const steps = (board.neighbors[selected] || []).filter((nb) => state.pieces[nb] === null);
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

    if (moveKind === "step") return;

    if (moveStart !== null && path.length > 0 && moveKind === "jump") {
      if (highlighted.has(nodeId)) setPath((p) => [...p, nodeId]);
      return;
    }

    const occ = state.pieces[nodeId];

    if (occ === state.turn) {
      setSelected(nodeId);
      setMoveStart(nodeId);
      setPath([]);
      setMoveKind(null);
      return;
    }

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

  if (!board || !state) return <div className="p-6">Loading…</div>;

  const vb = board.viewBox;

  return (
    <div className="min-h-screen p-6 flex flex-col items-center gap-4 bg-gray-50">
      <div className="w-full max-w-5xl flex items-center justify-between">
        <div className="text-lg font-semibold">
          Turn: <span className="font-mono">{state.turn}</span>
          {state.status === "finished" && (
            <span className="ml-3 rounded-full px-3 py-1 text-sm bg-green-100 text-green-800">
              Winner: {state.winner}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={newGame} className="px-4 py-2 rounded-xl border bg-white">
            New Game
          </button>
          <div className="text-xs text-gray-600 font-mono">v{state.version}</div>
        </div>
      </div>

      <div className="w-full max-w-5xl rounded-2xl border bg-white p-4 shadow-sm">
        <svg viewBox={`${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`} className="w-full h-auto">
          {board.nodes.map((n) => {
            const occ = state.pieces[n.id];
            const isSel = n.id === selected || (path.length > 0 && n.id === path[path.length - 1]);
            const isHi = highlighted.has(n.id);

            return (
              <g key={n.id} onClick={() => onClickNode(n.id)} className="cursor-pointer">
                <circle
                  cx={n.x}
                  cy={n.y}
                  r={10}
                  stroke="black"
                  strokeWidth={isSel ? 2.5 : 1}
                  fill={isHi ? "#e5e7eb" : "white"}
                />
                {occ && (
                  <circle
                    cx={n.x}
                    cy={n.y}
                    r={7}
                    fill={occ === "A" ? "#111827" : "#2563eb"}
                  />
                )}
              </g>
            );
          })}

          {moveStart !== null && path.length > 0 && (
            <polyline
              fill="none"
              stroke="#111827"
              strokeWidth="2"
              points={[
                nodeById.get(moveStart),
                ...path.map((id) => nodeById.get(id)),
              ]
                .filter(Boolean)
                .map((p: any) => `${p.x},${p.y}`)
                .join(" ")}
            />
          )}
        </svg>
      </div>

      <div className="w-full max-w-5xl flex flex-wrap items-center gap-2">
        <button
          onClick={confirmMove}
          disabled={path.length === 0 || state.status !== "playing"}
          className="px-4 py-2 rounded-xl bg-black text-white disabled:opacity-40"
        >
          Confirm Move
        </button>
        <button onClick={resetSelection} className="px-4 py-2 rounded-xl border bg-white">
          Cancel
        </button>
        <button
          onClick={undo}
          disabled={path.length === 0}
          className="px-4 py-2 rounded-xl border bg-white disabled:opacity-40"
        >
          Undo
        </button>

        <div className="ml-auto text-sm text-gray-600">
          Selected: {selected ?? "—"} | Path: {path.length ? path.join(" → ") : "—"}
          {moveKind ? ` | Move: ${moveKind}` : ""}
        </div>
      </div>

      <div className="w-full max-w-5xl text-sm text-gray-600">
        Turn rule: one adjacent step OR a jump chain. Jump landings are computed by the server (supports long jumps).
      </div>
    </div>
  );
}
