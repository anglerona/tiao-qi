"use client";

import { useEffect, useState } from "react";

const WAKING_AFTER_MS = 3_000;
// Waking up takes about a minute, so after this something else is wrong. Some
// ad blockers block the server's address, and the page cannot tell.
const STUCK_AFTER_MS = 90_000;

const MESSAGES = {
  quiet: "",
  waking: "Waking up the server… This can take about a minute.",
  stuck:
    "Still can’t reach the server. If you use an ad blocker, turn it off for this site and reload.",
};

// Put this on screen while waiting for the server. It stays empty at first, so
// nobody sees it when the server answers quickly.
export default function WakingNote() {
  const [stage, setStage] = useState<keyof typeof MESSAGES>("quiet");

  useEffect(() => {
    const waking = setTimeout(() => setStage("waking"), WAKING_AFTER_MS);
    const stuck = setTimeout(() => setStage("stuck"), STUCK_AFTER_MS);
    return () => {
      clearTimeout(waking);
      clearTimeout(stuck);
    };
  }, []);

  return (
    <div role="status" className="mt-2 text-xs text-zinc-400">
      {MESSAGES[stage]}
    </div>
  );
}
