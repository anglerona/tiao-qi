"use client";

import Link from "next/link";

type Choice = { title: string; desc: string; onClick: () => void };

export default function StartScreen({
  title,
  choices,
}: {
  title: string;
  choices: Choice[];
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#0f0f14] via-[#12121a] to-[#0f0f14] px-6 text-zinc-100">
      <div className="w-full max-w-lg rounded-3xl border border-zinc-800 bg-[#12121a]/70 p-8 backdrop-blur-xl">
        <h1 className="text-2xl font-semibold">{title}</h1>

        <div className="mt-6 grid gap-3">
          {choices.map((choice) => (
            <button
              key={choice.title}
              onClick={choice.onClick}
              className="cursor-pointer rounded-xl border border-zinc-800 bg-zinc-900 px-5 py-4 text-left transition hover:border-purple-500 hover:bg-zinc-800"
            >
              <div className="font-semibold">{choice.title}</div>
              <div className="mt-1 text-sm text-zinc-400">{choice.desc}</div>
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
