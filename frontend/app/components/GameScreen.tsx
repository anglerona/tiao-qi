"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import BottomBar, { type GameState } from "./BottomBar";
import TopOverlay from "./TopOverlay";
import WakingNote from "./WakingNote";
import { swapHoles } from "./swapHoles";
import { API, fetchWithRetry } from "../api";
import { forgetGame, rememberGame } from "../savedGame";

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

type Mode = "local" | "solo" | "online";
export type Difficulty = "easy" | "medium";

// Rotate so the current player's home points DOWN.
const BASE_ANGLE_A_POINTS_DOWN = 90;

// UI layout
const BOTTOM_BAR_H = 84; // px; used to keep board from being hidden behind the bar

type Props = {
  mode: Mode;
  difficulty?: Difficulty; // solo only
  onNewGame?: () => void; // replaces the usual restart
  continueId?: string; // a saved game to go on with
};

export default function GameScreen({
  mode,
  difficulty = "easy",
  onNewGame,
  continueId,
}: Props) {
  const [board, setBoard] = useState<BoardData | null>(null);
  const [gameId, setGameId] = useState<string | null>(null);
  const [state, setState] = useState<GameState | null>(null);

  const [selected, setSelected] = useState<number | null>(null);
  const [moveStart, setMoveStart] = useState<number | null>(null);
  const [path, setPath] = useState<number[]>([]);
  const [moveKind, setMoveKind] = useState<"step" | "jump" | null>(null);

  const [legalSteps, setLegalSteps] = useState<number[]>([]);
  const [legalJumpLandings, setLegalJumpLandings] = useState<number[]>([]);

  const [aiThinking, setAiThinking] = useState(false);
  const [waiting, setWaiting] = useState(false); // for the server
  const [confirming, setConfirming] = useState(false);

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

    const res = await fetchWithRetry(
      `${API}/game/${gameId}/jump_landings/${fromId}`,
    );
    const data = await res.json();
    const landings: number[] = Array.isArray(data.jumpLandings)
      ? data.jumpLandings
      : [];
    jumpCacheRef.current.set(cacheKey, landings);
    return landings;
  };

  const showState = (next: GameState) => {
    setState(next);
    jumpCacheRef.current.clear();
    resetSelection();
  };

  const startNewGame = async () => {
    const g = await fetchWithRetry(`${API}/game/new`, { method: "POST" }).then(
      (r) => r.json(),
    );
    setGameId(g.gameId);
    showState(g.state);
  };

  // Gets the game from the server. Returns null if it no longer exists.
  const loadGame = async (id: string): Promise<GameState | null> => {
    const res = await fetchWithRetry(`${API}/game/${id}`);
    return res.ok ? (await res.json()).state : null;
  };

  const isAiTurn = (s: GameState) =>
    mode === "solo" && s.status === "playing" && s.turn === "B";

  const newGame = async () => {
    if (aiThinking) return;
    if (onNewGame) {
      onNewGame();
      return;
    }

    await startNewGame();
  };

  const playAiMove = async (id: string, version: number) => {
    setAiThinking(true);
    try {
      await new Promise((r) => setTimeout(r, 350));

      while (true) {
        const res = await fetch(`${API}/game/${id}/ai_move`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ difficulty, clientVersion: version }),
        }).catch(() => null);

        if (res?.ok) {
          showState((await res.json()).state);
          return;
        }

        // The server may have restarted, before or after it saved the move.
        // Look at the game to find out, and only ask again if needed.
        const fresh = await loadGame(id);
        if (!fresh) {
          alert("This game no longer exists. Please start a new one.");
          return;
        }
        showState(fresh);
        if (!isAiTurn(fresh)) return;
        version = fresh.version;
        await new Promise((r) => setTimeout(r, 2000));
      }
    } finally {
      setAiThinking(false);
    }
  };

  const confirmMove = async () => {
    if (aiThinking || confirming) return;
    if (!state || !gameId) return;
    if (moveStart === null || path.length === 0) return;

    let next: GameState | null = null;
    setConfirming(true);
    try {
      const res = await fetch(`${API}/game/${gameId}/move`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seat: state.turn,
          from: moveStart,
          path,
          clientVersion: state.version,
        }),
      }).catch(() => null);

      if (res?.ok) {
        next = (await res.json()).state;
      } else if (res && res.status !== 409 && res.status < 500) {
        const data = await res.json();
        alert(data.detail || "Move failed");
        return;
      } else {
        // We do not know if the move was saved, so ask for the real board.
        next = await loadGame(gameId);
      }
    } finally {
      setConfirming(false);
    }

    if (!next) {
      alert("This game no longer exists. Please start a new one.");
      return;
    }
    // Same board as before: keep the chosen path, so they can press Confirm.
    if (next.version === state.version) {
      alert("Your move was not saved. Please press Confirm again.");
      return;
    }

    showState(next);
    if (isAiTurn(next)) await playAiMove(gameId, next.version);
  };

  const undo = () => {
    if (aiThinking) return;
    if (path.length === 0) return;
    const next = path.slice(0, -1);
    setPath(next);
    if (next.length === 0) setMoveKind(null);
  };

  useEffect(() => {
    // Get the board, then go on with the saved game or start a new one.
    (async () => {
      const b = await fetchWithRetry(`${API}/board`).then((r) => r.json());
      setBoard(b);

      if (continueId) {
        const saved = await loadGame(continueId);
        if (saved) {
          setGameId(continueId);
          showState(saved);
          if (isAiTurn(saved)) await playAiMove(continueId, saved.version);
          return;
        }
        forgetGame(mode === "solo" ? "solo" : "local", continueId);
        alert("Your saved game no longer exists. Starting a new one.");
      }

      await startNewGame();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Remember this game after the first move, until it is over.
  useEffect(() => {
    if (!gameId || !state || mode === "online") return;
    if (state.status === "finished") {
      forgetGame(mode, gameId);
    } else if (state.version > 1) {
      rememberGame(mode, {
        gameId,
        ...(mode === "solo" ? { difficulty } : {}),
      });
    }
  }, [gameId, state, mode, difficulty]);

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
        setWaiting(true);
        const jumps = await fetchJumpLandings(cur, state.version);
        setWaiting(false);

        if (!cancelled) {
          setLegalSteps([]);
          setLegalJumpLandings(jumps);
        }
        return;
      }

      if (selected !== null) {
        const swaps = swapHoles(board, state.pieces, state.turn);
        const steps = (board.neighbors[selected] || []).filter(
          (nb) => state.pieces[nb] === null || swaps.includes(nb),
        );
        setWaiting(true);
        const jumps = await fetchJumpLandings(selected, state.version);
        setWaiting(false);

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
    if (aiThinking) return;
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

  if (!board || !state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#0f0f14] via-[#12121a] to-[#0f0f14] text-zinc-100">
        <div className="rounded-3xl border border-zinc-800 bg-[#12121a]/70 px-6 py-5 backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <div className="h-3 w-3 animate-pulse rounded-full bg-purple-500 shadow-[0_0_12px_rgba(168,85,247,0.6)]" />
            <div className="text-sm font-medium text-zinc-300">Loading…</div>
          </div>
          <div className="mt-2 text-xs text-zinc-500">
            Initializing board + session
          </div>
          <WakingNote />
        </div>
      </div>
    );
  }

  const vb = board.viewBox;

  const cx = vb.minX + vb.width / 2;
  const cy = vb.minY + vb.height / 2;

  const PAD = 40;
  const paddedViewBox = `${vb.minX - PAD} ${vb.minY - PAD} ${
    vb.width + PAD * 2
  } ${vb.height + PAD * 2}`;

  let turnAngle = BASE_ANGLE_A_POINTS_DOWN;

  if (mode === "local") {
    turnAngle =
      state.turn === "A"
        ? BASE_ANGLE_A_POINTS_DOWN
        : BASE_ANGLE_A_POINTS_DOWN + 180;
  }

  const seatColor = (seat: "A" | "B") => (seat === "A" ? "#a855f7" : "#22c55e");

  const movingSeat =
    moveStart !== null ? (state.pieces[moveStart] as "A" | "B" | null) : null;

  const activeSeat = movingSeat ?? state.turn;
  const activeColor = seatColor(activeSeat);

  return (
    <div className="relative min-h-screen w-full bg-gradient-to-br from-[#0f0f14] via-[#12121a] to-[#0f0f14] text-gray-200">
      <TopOverlay
        turn={state.turn}
        status={state.status}
        winner={state.winner}
      />

      {mode === "solo" && (
        <div className="pointer-events-none absolute right-4 top-4 z-50">
          <div className="rounded-full border border-zinc-800 bg-[#12121a]/80 px-3 py-1 text-xs text-zinc-300 backdrop-blur-xl">
            Level: <span className="font-semibold capitalize">{difficulty}</span>
          </div>
        </div>
      )}

      {/* optional subtle "AI thinking" chip */}
      {mode === "solo" && aiThinking && (
        <div className="pointer-events-none absolute left-1/2 top-4 z-50 -translate-x-1/2">
          <div className="rounded-full border border-zinc-800 bg-[#12121a]/80 px-3 py-1 text-xs text-zinc-300 backdrop-blur-xl">
            AI thinking…
          </div>
        </div>
      )}

      {(waiting || confirming) && (
        <div className="pointer-events-none absolute left-1/2 top-4 z-50 -translate-x-1/2">
          <WakingNote />
        </div>
      )}

      <div
        className="absolute left-0 top-0 w-full overflow-hidden"
        style={{
          height: `calc(100vh - ${BOTTOM_BAR_H}px)`,
        }}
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

              const selColor = occ ? seatColor(occ) : activeColor;
              const canSwap = isHi && occ !== null;

              return (
                <g
                  key={n.id}
                  onClick={() => onClickNode(n.id)}
                  className={
                    aiThinking ? "cursor-not-allowed" : "cursor-pointer"
                  }
                >
                  <circle
                    cx={n.x}
                    cy={n.y}
                    r={10}
                    stroke={isSel ? selColor : canSwap ? "#ffffff" : "#8a8a8a"}
                    strokeWidth={isSel || canSwap ? 2.5 : 1}
                    fill={isHi ? "#707070" : "#15151d"}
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
