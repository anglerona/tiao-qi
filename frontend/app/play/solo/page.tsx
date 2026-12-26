"use client";

import dynamic from "next/dynamic";

// The saved game is only known in the browser, so skip drawing on the server.
const SoloStart = dynamic(() => import("@/app/components/SoloStart"), {
  ssr: false,
});

export default function SoloPage() {
  return <SoloStart />;
}
