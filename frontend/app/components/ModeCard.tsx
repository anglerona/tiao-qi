"use client";

import Link from "next/link";

type Props = {
  title: string;
  desc: string;
  href: string;
  enabled?: boolean;
  tag?: string;
};

export default function ModeCard({
  title,
  desc,
  href,
  enabled = true,
  tag,
}: Props) {
  const base =
    "group relative flex flex-col justify-between rounded-3xl border border-zinc-800 bg-[#12121a]/70 p-8 backdrop-blur-xl transition";
  const enabledStyles =
    "hover:border-zinc-700 hover:bg-[#151520]/80 hover:scale-[1.02]";
  const disabledStyles = "opacity-50 pointer-events-none";

  return (
    <Link
      href={href}
      className={`${base} ${enabled ? enabledStyles : disabledStyles}`}
    >
      <div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xl font-semibold text-zinc-100">
              {title}
            </div>
            <div className="mt-2 text-sm text-zinc-400">
              {desc}
            </div>
          </div>

          {tag && (
            <div className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-300">
              {tag}
            </div>
          )}
        </div>
      </div>

      <div className="mt-8 text-sm font-medium text-zinc-300">
        {enabled ? (
          <span className="inline-flex items-center gap-2">
            Launch <span className="opacity-70">→</span>
          </span>
        ) : (
          <span className="text-zinc-500">Coming soon</span>
        )}
      </div>
      
      <div
        className="pointer-events-none absolute inset-0 rounded-3xl opacity-0 transition group-hover:opacity-100"
        style={{
          boxShadow: "0 0 40px rgba(168,85,247,0.15)",
        }}
      />
    </Link>
  );
}