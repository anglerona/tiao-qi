"use client";

import { useEffect, useState } from "react";

const SHOW_AFTER_MS = 3000;

// Put this on screen while waiting for the server. It stays empty at first, so
// nobody sees it when the server answers quickly.
export default function WakingNote() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShow(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div role="status" className="mt-2 text-xs text-zinc-400">
      {show && "Waking up the server… This can take about a minute."}
    </div>
  );
}
