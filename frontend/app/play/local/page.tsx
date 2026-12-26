"use client";

import dynamic from "next/dynamic";

// The saved game is only known in the browser, so skip drawing on the server.
const LocalStart = dynamic(() => import("@/app/components/LocalStart"), {
  ssr: false,
});

export default function LocalPlayPage() {
  return <LocalStart />;
}
