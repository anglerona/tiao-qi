"use client";

import { useState } from "react";
import GameScreen from "./GameScreen";
import StartScreen from "./StartScreen";
import { loadSavedGame } from "../savedGame";

export default function LocalStart() {
  const [saved] = useState(() => loadSavedGame("local"));
  // With no saved game there is nothing to choose, so start right away.
  const [game, setGame] = useState<{ continueId?: string } | null>(
    saved ? null : {},
  );

  if (game) return <GameScreen mode="local" continueId={game.continueId} />;

  return (
    <StartScreen
      title="Two Player (Local)"
      choices={[
        {
          title: "Continue game",
          desc: "Go back to your last game.",
          onClick: () => setGame({ continueId: saved?.gameId }),
        },
        {
          title: "New game",
          desc: "Start again from the beginning.",
          onClick: () => setGame({}),
        },
      ]}
    />
  );
}
