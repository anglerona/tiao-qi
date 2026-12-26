"use client";

import { useState } from "react";
import Link from "next/link";
import GameScreen, { type Difficulty } from "@/app/components/GameScreen";

const LEVELS: { id: Difficulty; title: string; desc: string }[] = [
  { id: "easy", title: "Easy", desc: "The computer makes random moves." },
  {
    id: "medium",
    title: "Medium",
    desc: "The computer heads for its goal and plans one move ahead.",
  },
];

export default function SoloPage() {
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null);

  if (difficulty) {
    return (
      <GameScreen
        mode="solo"
        difficulty={difficulty}
        onNewGame={() => setDifficulty(null)}
      />
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#0f0f14] via-[#12121a] to-[#0f0f14] px-6 text-zinc-100">
      <div className="w-full max-w-lg rounded-3xl border border-zinc-800 bg-[#12121a]/70 p-8 backdrop-blur-xl">
        <h1 className="text-2xl font-semibold">Choose a level</h1>

        <div className="mt-6 grid gap-3">
          {LEVELS.map((level) => (
            <button
              key={level.id}
              onClick={() => setDifficulty(level.id)}
              className="cursor-pointer rounded-xl border border-zinc-800 bg-zinc-900 px-5 py-4 text-left transition hover:border-purple-500 hover:bg-zinc-800"
            >
              <div className="font-semibold">{level.title}</div>
              <div className="mt-1 text-sm text-zinc-400">{level.desc}</div>
            </button>
          ))}
        </div>

        <Link
          href="/"
          className="mt-6 inline-block text-sm text-zinc-400 transition hover:text-zinc-200"
        >
          ← Back to game modes
        </Link>
      </div>
    </div>
  );
}
