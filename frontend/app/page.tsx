"use client";

import ModeCard from "@/app/components/ModeCard";

export default function ModeSelectPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#0f0f14] via-[#12121a] to-[#0f0f14] text-zinc-100 px-6">
      <div className="w-full max-w-5xl">
        <div className="mb-16 text-center">
          <div className="text-4xl font-semibold tracking-tight">
            Choose Game Mode
          </div>
        </div>

        <div className="grid gap-6 sm:grid-cols-3">
          <ModeCard
            title="Solo"
            desc="Play against an AI opponent."
            href="/play/solo"
            enabled={true}
            tag="New"
          />
          <ModeCard
            title="Two Player (Local)"
            desc="Pass & play on one device."
            href="/play/local"
            enabled={true}
            tag="Ready"
          />
          <ModeCard
            title="Two Player (Online)"
            desc="Invite a friend and play remotely."
            href="/play/online"
            enabled={true}
            tag="Ready"
          />
        </div>
      </div>
    </div>
  );
}