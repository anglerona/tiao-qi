# tiao-qi (Chinese checkers)

A Chinese checkers game for the browser. Play alone, with a friend on the same computer, or online with a room code.

**Play it at [tiao-qi.vercel.app](https://tiao-qi.vercel.app)**

The first load can take about a minute, because the free server sleeps when nobody is playing. If the game cannot reach the server, turn off your ad blocker for the site and reload.

![A solo game in progress, with a jump ready to confirm](docs/images/solo.png)

## Game modes

![The start page with three game modes](docs/images/home.png)

- **Solo:** play against the computer. Before the game, choose **Easy** (random moves) or **Medium** (heads for the goal and plans one move ahead).
- **Two Player (Local):** share one device. The board turns to face the player whose turn it is.
- **Two Player (Online):** create a room and send the code to a friend. Moves show up on both screens right away.

Each online player sees their own pieces at the bottom:

| Player A | Player B |
| --- | --- |
| ![Online game seen by player A](docs/images/online-player-a.png) | ![The same game seen by player B](docs/images/online-player-b.png) |

If a player leaves an online game, the other player wins. After a reload or a lost connection, a player has 15 seconds to come back. If the server itself restarted, they have 2 minutes.

In Solo and Local, choose **Continue game** to go back to your last unfinished game.

## How to play

Move all 10 of your pieces to the opposite point of the star. The first player to do this wins.

1. Click one of your pieces. The holes it can move to light up.
2. Click a lit hole. After a jump, you can keep jumping.
3. Press **Confirm** to finish your turn, or **Undo** to take back the last part.

There are two kinds of moves, and you cannot mix them in one turn:

- **Step:** move to an empty hole next to your piece.
- **Jump:** hop over one piece, yours or your opponent's, and land the same distance on the other side. The piece can be far away, as long as every other hole on the way is empty.

Pieces are never captured.

**Swap rule:** a player cannot block you forever by leaving a piece in your goal. When your goal has no empty holes, you can step or jump onto an opponent's piece there. The two pieces trade places, and your turn ends. You still need all 10 of your pieces in the goal to win.

## Run it on your computer

You need [Python](https://www.python.org/) 3.10 or newer (tested with 3.11) and [Node.js](https://nodejs.org/) 20.9 or newer. The game is two programs, so use two terminals. Both start in the main project folder.

**Terminal 1: backend**

Windows (PowerShell):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000
```

macOS or Linux:

```bash
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn main:app --reload --port 8000
```

**Terminal 2: frontend**

```bash
cd frontend
npm install
npm run dev
```

Open [localhost:3000](http://localhost:3000). If the game stays on "Loading…" or "Waking up the server…", check that the backend is running.

To test online mode by yourself, use one normal window and one private window. Two normal tabs count as the same player.

### Saving games (optional)

Without a database, games are kept in memory and are lost when the backend restarts. To keep them, set `DATABASE_URL` to the address of a Postgres database before you start the backend. The tables are made for you.

The address has a password in it, so never put it in this repo.

## How it works

The **frontend** (Next.js, React, TypeScript, Tailwind CSS) draws the board and handles clicks. The **backend** (Python, FastAPI) keeps each game and checks every move. They talk over HTTP. Online games also use a WebSocket, so the server can send new moves to both players.

The live game runs the frontend on [Vercel](https://vercel.com/) and the backend on [Render](https://render.com/), and saves games in a [Neon](https://neon.com/) Postgres database.

```text
backend/
  board.py     The 121 holes of the star, and which ones touch
  rules.py     Legal moves, move checks, and winning
  ai.py        The computer player
  storage.py   Keeps games and rooms, and saves them in the database
  main.py      The API and online rooms
frontend/app/
  page.tsx     The start page
  play/        One page for each game mode
  api.ts       The backend address, and waiting for it to wake up
  savedGame.ts Remembers which game to continue
  components/
    SoloStart.tsx          Choose a level, or continue a solo game
    LocalStart.tsx         Start or continue a local game
    StartScreen.tsx        The look of those two screens
    GameScreen.tsx         Solo and local games
    OnlineGameScreen.tsx   Online games
    TopOverlay.tsx         Whose turn it is, and who won
    BottomBar.tsx          The buttons under the board
    swapHoles.ts           Which pieces you can swap with
    WakingNote.tsx         The "Waking up the server…" message
```

While the backend is running, you can see the full list of API routes at [localhost:8000/docs](http://localhost:8000/docs).

## Current limits

- Without a database, games are lost when the backend restarts or sleeps.
- With a database, a game is deleted 7 days after its last move.
- An online room closes one day after the last join or move.
- **Continue game** only works in the same browser, and only for your last game in each mode.

## To do

**Fix**

- [ ] Stop a piece from jumping over its own starting hole during a chain of jumps (`rules.py`)
- [ ] Change the browser tab title from "Create Next App" (`layout.tsx`)
- [ ] Make **New Game** in online mode start a rematch. Right now it leaves the room.

**Add**

- [ ] Support 3, 4, 5 players in a game
- [ ] Add a hard level for the computer player, which also thinks about your moves
- [ ] Add a button to copy the room link
- [ ] Show the last move on the board, so you can see what your opponent did

**Clean up**

- [ ] Add tests for the rules and for online rooms
- [ ] Move the code that `GameScreen.tsx` and `OnlineGameScreen.tsx` share into one place
