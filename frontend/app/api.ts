// The backend's address. Set NEXT_PUBLIC_API_URL when the game is online.
export const API = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

// http -> ws, and https -> wss
export const WS_BASE = API.replace(/^http/, "ws");

const RETRY_MS = 2000;

// A free server sleeps when nobody plays, and needs about a minute to wake up.
// Requests can fail during that time, so keep trying until it answers.
export async function waitForServer(): Promise<void> {
  while (true) {
    try {
      const res = await fetch(`${API}/health`, { cache: "no-store" });
      if (res.ok) return;
    } catch {
      // not awake yet
    }
    await new Promise((r) => setTimeout(r, RETRY_MS));
  }
}

// Like fetch, but tries again when the server is asleep or has a problem. Only
// use this for requests that are safe to send twice.
export async function fetchWithRetry(
  url: string,
  init?: RequestInit,
): Promise<Response> {
  while (true) {
    try {
      const res = await fetch(url, init);
      if (res.status < 500) return res;
    } catch {
      // the server did not answer
    }
    await new Promise((r) => setTimeout(r, RETRY_MS));
    await waitForServer();
  }
}
