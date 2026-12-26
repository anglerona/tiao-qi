"use client";

import { useState } from "react";
import GameScreen, { type Difficulty } from "./GameScreen";
import StartScreen from "./StartScreen";
import { loadSavedGame } from "../savedGame";

const LEVELS: { id: Difficulty; title: string; desc: string }[] = [
  { id: "easy", title: "Easy", desc: "The computer makes random moves." },
  {
    id: "medium",
    title: "Medium",
    desc: "The computer heads for its goal and plans one move ahead.",
  },
];

export default function SoloStart() {
  const [saved, setSaved] = useState(() => loadSavedGame("solo"));
  const [game, setGame] = useState<{
    difficulty: Difficulty;
    continueId?: string;
  } | null>(null);

  if (game) {
    return (
      <GameScreen
        mode="solo"
        difficulty={game.difficulty}
        continueId={game.continueId}
        onNewGame={() => {
          setSaved(loadSavedGame("solo"));
          setGame(null);
        }}
      />
    );
  }

  const choices = LEVELS.map((level) => ({
    title: level.title,
    desc: level.desc,
    onClick: () => setGame({ difficulty: level.id }),
  }));

  if (saved) {
    const level = LEVELS.find((l) => l.id === saved.difficulty) ?? LEVELS[0];
    choices.unshift({
      title: "Continue game",
      desc: `Go back to your last game. Level: ${level.title}.`,
      onClick: () =>
        setGame({ difficulty: level.id, continueId: saved.gameId }),
    });
  }

  return <StartScreen title="Choose a level" choices={choices} />;
}
