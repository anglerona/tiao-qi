"""
Keeps games and online rooms.

They always live in memory, which is fast. When DATABASE_URL is set, they are
also saved in a Postgres database, so a restart does not lose them. Without it,
everything still works, but a restart deletes all games.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from typing import Dict, Optional

log = logging.getLogger("uvicorn.error")

GAMES: Dict[str, dict] = {}  # game id -> state
ROOMS: Dict[str, dict] = {}  # code -> room dict

KEEP_GAMES_DAYS = 7  # after the last move
CLEANUP_EVERY_SECONDS = 60 * 60

_pool = None  # stays None when there is no database
_save_lock = threading.Lock()  # so an old save never lands after a newer one
_last_cleanup = 0.0

TABLES = [
    """
    CREATE TABLE IF NOT EXISTS games (
        id text PRIMARY KEY,
        version integer NOT NULL,
        state jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS rooms (
        code text PRIMARY KEY,
        data jsonb NOT NULL,
        expires_at timestamptz NOT NULL
    )
    """,
]


class StorageError(Exception):
    """The database did not answer, so we cannot tell if something is saved."""


def start():
    """Connects to the database, if there is one."""
    global _pool
    url = os.getenv("DATABASE_URL")
    if not url:
        log.warning("DATABASE_URL is not set. A restart will delete all games.")
        return

    from psycopg_pool import ConnectionPool

    _pool = ConnectionPool(
        url,
        min_size=0,  # keep no idle connections, so a free database can sleep
        max_size=4,
        timeout=5,  # how long a player may have to wait if it is down
        check=ConnectionPool.check_connection,
        kwargs={"connect_timeout": 5, "prepare_threshold": None},
        open=True,
    )
    with _pool.connection(timeout=30) as conn:  # it may be waking up
        for table in TABLES:
            conn.execute(table)
    log.info("Games are saved in the database.")


def stop():
    global _pool
    if _pool:
        _pool.close()
        _pool = None


def _save(query: str, make_values):
    """A failed save must not stop the game, because memory still has it."""
    if not _pool:
        return
    try:
        with _save_lock, _pool.connection() as conn:
            conn.execute(query, make_values())
    except Exception:
        log.exception("Could not save to the database.")


def _load(query: str, value: str):
    if not _pool:
        return None
    try:
        with _pool.connection() as conn:
            row = conn.execute(query, (value,)).fetchone()
    except Exception as e:
        log.exception("Could not load from the database.")
        raise StorageError from e
    return row[0] if row else None


def save_game(game_id: str):
    from_memory = GAMES.get(game_id)
    if not _pool or not from_memory:
        return

    from psycopg.types.json import Jsonb

    def values():
        state = GAMES.get(game_id, from_memory)  # the newest one
        return (game_id, state["version"], Jsonb(state))

    _save(
        """
        INSERT INTO games (id, version, state) VALUES (%s, %s, %s)
        ON CONFLICT (id) DO UPDATE
        SET version = excluded.version, state = excluded.state, updated_at = now()
        WHERE games.version < excluded.version
        """,
        values,
    )


def get_game(game_id: str) -> Optional[dict]:
    if game_id in GAMES:
        return GAMES[game_id]

    state = _load("SELECT state FROM games WHERE id = %s", game_id)
    if not state:
        return None
    # JSON turns number keys into text, so turn them back.
    state["pieces"] = {int(node): seat for node, seat in state["pieces"].items()}
    # Someone else may have loaded it first. Everyone must share one copy.
    return GAMES.setdefault(game_id, state)


def save_room(room: dict):
    if not _pool:
        return

    from psycopg.types.json import Jsonb

    _save(
        """
        INSERT INTO rooms (code, data, expires_at)
        VALUES (%s, %s, to_timestamp(%s))
        ON CONFLICT (code) DO UPDATE
        SET data = excluded.data, expires_at = excluded.expires_at
        """,
        lambda: (room["code"], Jsonb(room), room["expiresAt"]),
    )


def get_room(code: str) -> Optional[dict]:
    if code in ROOMS:
        return ROOMS[code]

    room = _load(
        "SELECT data FROM rooms WHERE code = %s AND expires_at > now()", code
    )
    return ROOMS.setdefault(code, room) if room else None


def delete_old():
    """Deletes old games and closed rooms from the database, once an hour."""
    global _last_cleanup
    if not _pool or time.time() - _last_cleanup < CLEANUP_EVERY_SECONDS:
        return
    _last_cleanup = time.time()

    _save("DELETE FROM rooms WHERE expires_at < now()", tuple)
    _save(
        "DELETE FROM games WHERE updated_at < now() - make_interval(days => %s)",
        lambda: (KEEP_GAMES_DAYS,),
    )
