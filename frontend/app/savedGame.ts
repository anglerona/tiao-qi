import { type Difficulty } from "./components/GameScreen";

// Remembers which game this browser was playing, so it can be continued after
// a reload. The game itself is kept by the backend.
export type SavedGame = { gameId: string; difficulty?: Difficulty };
export type SavedMode = "solo" | "local";

const key = (mode: SavedMode) => `savedGame:${mode}`;

export function loadSavedGame(mode: SavedMode): SavedGame | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key(mode)) ?? "null");
    return typeof saved?.gameId === "string" ? saved : null;
  } catch {
    return null;
  }
}

export function rememberGame(mode: SavedMode, game: SavedGame) {
  try {
    localStorage.setItem(key(mode), JSON.stringify(game));
  } catch {
    // storage is off or full: the game still works, but cannot be continued
  }
}

export function forgetGame(mode: SavedMode, gameId: string) {
  if (loadSavedGame(mode)?.gameId === gameId) {
    localStorage.removeItem(key(mode));
  }
}
