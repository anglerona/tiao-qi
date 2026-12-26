"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import BottomBar, { type GameState } from "./BottomBar";
import TopOverlay from "./TopOverlay";
import WakingNote from "./WakingNote";
import { swapHoles } from "./swapHoles";
import { API, WS_BASE, fetchWithRetry } from "../api";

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

// A free server sleeps after 15 quiet minutes. This keeps it awake while
// someone is thinking about a move.
const PING_MS = 60_000;

const BASE_ANGLE_A_POINTS_DOWN = 90;
const BOTTOM_BAR_H = 84;

const getSid = () =>
  typeof window === "undefined" ? null : localStorage.getItem("sid");

const setSid = (sid: string) => {
  if (typeof window !== "undefined") localStorage.setItem("sid", sid);
};

export default function OnlineGameScreen({ code }: { code: string }) {
  const roomCode = (code ?? "").trim().toUpperCase();

  const [board, setBoard] = useState<BoardData | null>(null);
  const [state, setState] = useState<GameState | null>(null);

  const [mySeat, setMySeat] = useState<"A" | "B" | null>(null);

  const [connected, setConnected] = useState(false);
  const [roomStatus, setRoomStatus] = useState<
    "waiting" | "playing" | "finished"
  >("waiting");

  const [selected, setSelected] = useState<number | null>(null);
  const [moveStart, setMoveStart] = useState<number | null>(null);
  const [path, setPath] = useState<number[]>([]);
  const [moveKind, setMoveKind] = useState<"step" | "jump" | null>(null);

  const [legalSteps, setLegalSteps] = useState<number[]>([]);
  const [legalJumpLandings, setLegalJumpLandings] = useState<number[]>([]);

  const jumpCacheRef = useRef<Map<string, number[]>>(new Map());
  const wsRef = useRef<WebSocket | null>(null);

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
    const cacheKey = `${version}:${fromId}`;
    const cached = jumpCacheRef.current.get(cacheKey);
    if (cached) return cached;

    const res = await fetchWithRetry(
      `${API}/room/${roomCode}/jump_landings/${fromId}`,
      {
        credentials: "include",
        headers: {
          ...(getSid() ? { "X-Session-Id": getSid() as string } : {}),
        },
      },
    );
    const data = await res.json();
    const landings: number[] = Array.isArray(data.jumpLandings)
      ? data.jumpLandings
      : [];
    jumpCacheRef.current.set(cacheKey, landings);
    return landings;
  };

  // Used by the buttons. A closed tab is handled by the server: it sees the
  // connection drop, waits a little (it may be a reload), then ends the game.
  const leaveRoom = async () => {
    if (!roomCode) return;
    try {
      await fetch(`${API}/room/${roomCode}/leave`, {
        method: "POST",
        credentials: "include",
        headers: {
          ...(getSid() ? { "X-Session-Id": getSid() as string } : {}),
        },
      });
    } catch {
      // best-effort
    }
  };

  useEffect(() => {
    (async () => {
      const b = await fetchWithRetry(`${API}/board`).then((r) => r.json());
      setBoard(b);
    })();
  }, []);

  useEffect(() => {
    if (!roomCode) return;

    let cancelled = false;

    const joinThenConnect = async () => {
      try {
        const res = await fetchWithRetry(`${API}/room/join`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(getSid() ? { "X-Session-Id": getSid() as string } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ code: roomCode }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Failed to join room");

        if (data.sid) setSid(data.sid);
        if (cancelled) return;

        setState(data.state);
        setMySeat((data.seat as "A" | "B") ?? null);
        setRoomStatus("waiting"); // ws will update

        const sid = getSid();
        const wsUrl = `${WS_BASE}/ws/room/${roomCode}${
          sid ? `?sid=${encodeURIComponent(sid)}` : ""
        }`;

        const connect = () => {
          if (cancelled) return;
          let refused = false;
          let pingTimer: ReturnType<typeof setInterval> | undefined;

          const ws = new WebSocket(wsUrl);
          wsRef.current = ws;

          ws.onopen = () => {
            setConnected(true);
            pingTimer = setInterval(
              () => ws.send(JSON.stringify({ type: "ping" })),
              PING_MS,
            );
          };
          ws.onerror = () => setConnected(false);
          ws.onclose = () => {
            clearInterval(pingTimer);
            setConnected(false);
            // Lost connection: the server waits a little, so try to come back.
            if (!cancelled && !refused) setTimeout(connect, 2000);
          };

          ws.onmessage = (evt) => {
            try {
              const msg = JSON.parse(evt.data);
              if (msg.type === "state") {
                setState(msg.state);
                setRoomStatus(msg.room?.status || "playing");
                jumpCacheRef.current.clear();
                resetSelection();
              } else if (msg.type === "error") {
                refused = true;
                console.error("WS error:", msg.detail);
              }
            } catch {}
          };
        };

        connect();
      } catch (e: any) {
        console.error(e);
        if (!cancelled) {
          alert(e.message || "Could not join room");
          window.location.href = "/play/online";
        }
      }
    };

    joinThenConnect();

    return () => {
      cancelled = true;
      wsRef.current?.close();
    };
  }, [roomCode]);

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
        const swaps = swapHoles(board, state.pieces, state.turn);
        const steps = (board.neighbors[selected] || []).filter(
          (nb) => state.pieces[nb] === null || swaps.includes(nb),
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
  }, [board, state, selected, moveStart, path, moveKind]);

  const highlighted = useMemo(() => {
    const s = new Set<number>();
    legalSteps.forEach((x) => s.add(x));
    legalJumpLandings.forEach((x) => s.add(x));
    return s;
  }, [legalSteps, legalJumpLandings]);

  const onClickNode = (nodeId: number) => {
    if (!state || state.status !== "playing") return;
    if (roomStatus !== "playing") return;
    if (!mySeat) return;
    if (state.turn !== mySeat) return;

    if (moveStart !== null && path.length > 0 && nodeId === moveStart) {
      setPath([]);
      setMoveKind(null);
      setSelected(moveStart);
      return;
    }

    if (moveStart !== null && path.length > 0 && moveKind === "jump") {
      if (highlighted.has(nodeId)) setPath((p) => [...p, nodeId]);
      return;
    }

    const occ = state.pieces[nodeId];

    if (occ === mySeat) {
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

  const confirmMove = async () => {
    if (!state) return;
    if (!mySeat) return;
    if (roomStatus !== "playing") return;
    if (state.turn !== mySeat) return;
    if (moveStart === null || path.length === 0) return;

    const res = await fetch(`${API}/room/${roomCode}/move`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(getSid() ? { "X-Session-Id": getSid() as string } : {}),
      },
      credentials: "include",
      body: JSON.stringify({
        from: moveStart,
        path,
        clientVersion: state.version,
      }),
    }).catch(() => null);

    if (!res) {
      alert("Could not reach the server. Please try again in a moment.");
      return;
    }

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

  if (!roomCode) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#0f0f14] via-[#12121a] to-[#0f0f14] text-zinc-100">
        <div className="rounded-3xl border border-zinc-800 bg-[#12121a]/70 px-6 py-5 backdrop-blur-xl">
          <div className="text-sm font-medium text-zinc-300">
            Invalid room code
          </div>
          <a
            href="/play/online"
            className="mt-4 inline-block rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            Back to Online Lobby
          </a>
        </div>
      </div>
    );
  }

  if (!board || !state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#0f0f14] via-[#12121a] to-[#0f0f14] text-zinc-100">
        <div className="rounded-3xl border border-zinc-800 bg-[#12121a]/70 px-6 py-5 backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <div className="h-3 w-3 animate-pulse rounded-full bg-purple-500 shadow-[0_0_12px_rgba(168,85,247,0.6)]" />
            <div className="text-sm font-medium text-zinc-300">
              {board ? "Joining room…" : "Loading…"}
            </div>
          </div>
          <div className="mt-2 text-xs text-zinc-500">
            Room <span className="font-mono">{roomCode}</span> •{" "}
            {connected ? "connected" : "connecting"}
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

  const seatColor = (seat: "A" | "B") => (seat === "A" ? "#a855f7" : "#22c55e");
  const movingSeat =
    moveStart !== null ? (state.pieces[moveStart] as "A" | "B" | null) : null;

  const activeSeat = movingSeat ?? mySeat ?? state.turn;
  const activeColor = seatColor(activeSeat);

  const turnAngle = BASE_ANGLE_A_POINTS_DOWN + (mySeat === "B" ? 180 : 0);

  const forfeitDetail =
    (state as any)?.lastMove?.kind === "forfeit"
      ? ((state as any)?.lastMove?.detail ?? "Opponent disconnected")
      : null;

  return (
    <div className="relative min-h-screen w-full bg-gradient-to-br from-[#0f0f14] via-[#12121a] to-[#0f0f14] text-gray-200">
      <TopOverlay turn={state.turn} status={state.status} winner={state.winner} />

      <div className="pointer-events-none absolute right-4 top-4 z-50">
        <div className="rounded-full border border-zinc-800 bg-[#12121a]/80 px-3 py-1 text-xs text-zinc-300 backdrop-blur-xl">
          Code: <span className="font-mono">{roomCode}</span> • You:{" "}
          <span
            className={`font-mono ${
              mySeat === "A" ? "text-purple-400" : "text-green-400"
            }`}
          >
            {mySeat ?? "—"}
          </span>{" "}
          • {connected ? "online" : "offline"} • {roomStatus}
        </div>
      </div>

      {roomStatus === "waiting" && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-50 -translate-x-1/2">
          <div className="rounded-full border border-zinc-800 bg-[#12121a]/80 px-3 py-1 text-xs text-zinc-300 backdrop-blur-xl">
            Waiting for opponent to join…
          </div>
        </div>
      )}

      {state.status === "finished" && forfeitDetail && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-50 -translate-x-1/2">
          <div className="rounded-full border border-zinc-800 bg-[#12121a]/80 px-3 py-1 text-xs text-zinc-300 backdrop-blur-xl">
            Opponent left • Winner:{" "}
            <span
              className={`font-mono ${
                state.winner === "A" ? "text-purple-400" : "text-green-400"
              }`}
            >
              {state.winner}
            </span>{" "}
            <span className="opacity-70">• {forfeitDetail}</span>
          </div>
        </div>
      )}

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

              const selColor = occ ? seatColor(occ) : activeColor;
              const canSwap = isHi && occ !== null;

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
        onNewGame={async () => {
          // Leaving = explicit forfeit, so opponent gets message immediately
          await leaveRoom();
          wsRef.current?.close();
          window.location.href = "/play/online";
        }}
        onExit={leaveRoom}
      />
    </div>
  );
}