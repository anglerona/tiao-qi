"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import WakingNote from "@/app/components/WakingNote";
import { API, waitForServer } from "@/app/api";

const getSid = () =>
  typeof window === "undefined" ? null : localStorage.getItem("sid");

const setSid = (sid: string) => {
  if (typeof window !== "undefined") localStorage.setItem("sid", sid);
};

export default function OnlineLobbyPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const createRoom = async () => {
    setBusy(true);
    setErr(null);
    try {
      await waitForServer();
      const res = await fetch(`${API}/room/new`, {
        method: "POST",
        credentials: "include",
        headers: {
          ...(getSid() ? { "X-Session-Id": getSid() as string } : {}),
        },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to create room");

      if (data.sid) setSid(data.sid);
      router.push(`/play/online/${data.code}`);
    } catch (e: any) {
      setErr(e.message || "Failed");
    } finally {
      setBusy(false);
    }
  };

  const joinRoom = async () => {
    const c = code.trim().toUpperCase();
    if (!c) return;

    setBusy(true);
    setErr(null);
    try {
      await waitForServer();
      const res = await fetch(`${API}/room/join`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(getSid() ? { "X-Session-Id": getSid() as string } : {}),
        },
        credentials: "include",
        body: JSON.stringify({ code: c }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to join room");

      if (data.sid) setSid(data.sid);
      router.push(`/play/online/${data.code}`);
    } catch (e: any) {
      setErr(e.message || "Failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#0f0f14] via-[#12121a] to-[#0f0f14] text-zinc-100 px-6">
      <div className="w-full max-w-lg rounded-3xl border border-zinc-800 bg-[#12121a]/70 p-8 backdrop-blur-xl">
        <div className="text-2xl font-semibold">Two Player (Online)</div>
        <div className="mt-2 text-sm text-zinc-400">
          Create a room code or join one.
        </div>

        <div className="mt-6">
          <button
            disabled={busy}
            onClick={createRoom}
            className="w-full rounded-xl bg-purple-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-purple-500 disabled:opacity-40"
          >
            Create Room
          </button>
        </div>

        <div className="mt-6 flex gap-3">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Enter code (e.g. K7Q4P9)"
            className="flex-1 rounded-xl border border-zinc-800 bg-[#0f0f14]/60 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none"
          />
          <button
            disabled={busy}
            onClick={joinRoom}
            className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm font-semibold text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-40"
          >
            Join
          </button>
        </div>

        {busy && <WakingNote />}
        {err && <div className="mt-4 text-sm text-red-400">{err}</div>}
      </div>
    </div>
  );
}