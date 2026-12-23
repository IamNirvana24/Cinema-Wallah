"""Small SQLite persistence layer for a local user's movie library."""
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
import os

DB_PATH = Path(
    os.environ.get(
        "CINEMA_WALLAH_DB_PATH",
        str(Path(__file__).resolve().parent / "instance" / "framefind.sqlite3")
    )
)
LOCAL_OWNER_ID = "local"
PREFERENCES = {"like", "dislike"}


@contextmanager
def connect():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("PRAGMA busy_timeout = 10000")
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def initialize(movie_ids):
    with connect() as db:
        db.execute("PRAGMA journal_mode = WAL")
        db.executescript("""
            CREATE TABLE IF NOT EXISTS owners (
                owner_id TEXT PRIMARY KEY
            );
            CREATE TABLE IF NOT EXISTS catalog_movies (
                movie_id INTEGER PRIMARY KEY
            );
            CREATE TABLE IF NOT EXISTS movie_state (
                owner_id TEXT NOT NULL,
                movie_id INTEGER NOT NULL,
                watchlist INTEGER NOT NULL DEFAULT 0 CHECK (watchlist IN (0, 1)),
                watched INTEGER NOT NULL DEFAULT 0 CHECK (watched IN (0, 1)),
                favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
                preference TEXT CHECK (preference IS NULL OR preference IN ('like', 'dislike')),
                updated_at TEXT NOT NULL,
                PRIMARY KEY (owner_id, movie_id),
                FOREIGN KEY (owner_id) REFERENCES owners(owner_id) ON DELETE CASCADE,
                FOREIGN KEY (movie_id) REFERENCES catalog_movies(movie_id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS collections (
                collection_id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner_id TEXT NOT NULL,
                name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE (owner_id, name),
                UNIQUE (collection_id, owner_id),
                FOREIGN KEY (owner_id) REFERENCES owners(owner_id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS collection_movies (
                owner_id TEXT NOT NULL,
                collection_id INTEGER NOT NULL,
                movie_id INTEGER NOT NULL,
                added_at TEXT NOT NULL,
                PRIMARY KEY (owner_id, collection_id, movie_id),
                FOREIGN KEY (owner_id) REFERENCES owners(owner_id) ON DELETE CASCADE,
                FOREIGN KEY (collection_id, owner_id)
                    REFERENCES collections(collection_id, owner_id) ON DELETE CASCADE,
                FOREIGN KEY (movie_id) REFERENCES catalog_movies(movie_id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS collection_movies_by_movie
                ON collection_movies(owner_id, movie_id);
        """)
        state_columns = {row["name"] for row in db.execute("PRAGMA table_info(movie_state)").fetchall()}
        if "preference" not in state_columns:
            db.execute("""
                ALTER TABLE movie_state ADD COLUMN preference TEXT
                CHECK (preference IS NULL OR preference IN ('like', 'dislike'))
            """)
        db.execute("INSERT OR IGNORE INTO owners(owner_id) VALUES (?)", (LOCAL_OWNER_ID,))
        db.executemany("INSERT OR IGNORE INTO catalog_movies(movie_id) VALUES (?)",
                       ((int(movie_id),) for movie_id in movie_ids))


def list_movie_states(owner_id=LOCAL_OWNER_ID):
    with connect() as db:
        rows = db.execute("""
            SELECT movie_id, watchlist, watched, favorite, preference, updated_at
            FROM movie_state
            WHERE owner_id = ? AND (watchlist = 1 OR watched = 1 OR favorite = 1 OR preference IS NOT NULL)
            ORDER BY updated_at DESC, movie_id
        """, (owner_id,)).fetchall()
    return [dict(row) | {key: bool(row[key]) for key in ("watchlist", "watched", "favorite")}
            for row in rows]


def set_movie_state(movie_id, changes, owner_id=LOCAL_OWNER_ID):
    allowed = {"watchlist", "watched", "favorite", "preference"}
    if not changes or set(changes) - allowed:
        raise ValueError("Unsupported or empty movie state update.")
    for key, value in changes.items():
        if key == "preference":
            if value is not None and value not in PREFERENCES:
                raise ValueError("Preference must be like, dislike, or null.")
        elif not isinstance(value, bool):
            raise ValueError(f"{key} must be boolean.")
    now = utc_now()
    with connect() as db:
        db.execute("""
            INSERT OR IGNORE INTO movie_state(owner_id, movie_id, updated_at)
            VALUES (?, ?, ?)
        """, (owner_id, movie_id, now))
        assignments = ", ".join(f"{key} = ?" for key in changes)
        values = [value if key == "preference" else int(value) for key, value in changes.items()]
        db.execute(f"UPDATE movie_state SET {assignments}, updated_at = ? WHERE owner_id = ? AND movie_id = ?",
                   (*values, now, owner_id, movie_id))
        row = db.execute("""
            SELECT movie_id, watchlist, watched, favorite, preference, updated_at
            FROM movie_state WHERE owner_id = ? AND movie_id = ?
        """, (owner_id, movie_id)).fetchone()
    return dict(row) | {key: bool(row[key]) for key in ("watchlist", "watched", "favorite")}


def list_collections(owner_id=LOCAL_OWNER_ID):
    with connect() as db:
        rows = db.execute("""
            SELECT c.collection_id, c.name, c.created_at, c.updated_at,
                   COUNT(cm.movie_id) AS movie_count
            FROM collections c
            LEFT JOIN collection_movies cm
              ON cm.collection_id = c.collection_id AND cm.owner_id = c.owner_id
            WHERE c.owner_id = ?
            GROUP BY c.collection_id
            ORDER BY c.created_at, c.collection_id
        """, (owner_id,)).fetchall()
    return [dict(row) for row in rows]


def get_collection(collection_id, owner_id=LOCAL_OWNER_ID):
    with connect() as db:
        row = db.execute("""
            SELECT collection_id, name, created_at, updated_at
            FROM collections WHERE collection_id = ? AND owner_id = ?
        """, (collection_id, owner_id)).fetchone()
        if row is None:
            return None
        movie_ids = db.execute("""
            SELECT movie_id FROM collection_movies
            WHERE collection_id = ? AND owner_id = ?
            ORDER BY added_at, movie_id
        """, (collection_id, owner_id)).fetchall()
    return dict(row) | {"movie_ids": [item["movie_id"] for item in movie_ids]}


def create_collection(name, owner_id=LOCAL_OWNER_ID):
    now = utc_now()
    with connect() as db:
        cursor = db.execute("""
            INSERT INTO collections(owner_id, name, created_at, updated_at)
            VALUES (?, ?, ?, ?)
        """, (owner_id, name, now, now))
        collection_id = cursor.lastrowid
    return get_collection(collection_id, owner_id)


def rename_collection(collection_id, name, owner_id=LOCAL_OWNER_ID):
    with connect() as db:
        cursor = db.execute("""
            UPDATE collections SET name = ?, updated_at = ?
            WHERE collection_id = ? AND owner_id = ?
        """, (name, utc_now(), collection_id, owner_id))
        if cursor.rowcount == 0:
            return None
    return get_collection(collection_id, owner_id)


def delete_collection(collection_id, owner_id=LOCAL_OWNER_ID):
    with connect() as db:
        cursor = db.execute("DELETE FROM collections WHERE collection_id = ? AND owner_id = ?",
                            (collection_id, owner_id))
    return cursor.rowcount > 0


def add_collection_movie(collection_id, movie_id, owner_id=LOCAL_OWNER_ID):
    with connect() as db:
        exists = db.execute("SELECT 1 FROM collections WHERE collection_id = ? AND owner_id = ?",
                            (collection_id, owner_id)).fetchone()
        if exists is None:
            return None
        cursor = db.execute("""
            INSERT OR IGNORE INTO collection_movies(owner_id, collection_id, movie_id, added_at)
            VALUES (?, ?, ?, ?)
        """, (owner_id, collection_id, movie_id, utc_now()))
    return cursor.rowcount > 0


def remove_collection_movie(collection_id, movie_id, owner_id=LOCAL_OWNER_ID):
    with connect() as db:
        exists = db.execute("SELECT 1 FROM collections WHERE collection_id = ? AND owner_id = ?",
                            (collection_id, owner_id)).fetchone()
        if exists is None:
            return None
        cursor = db.execute("""
            DELETE FROM collection_movies
            WHERE owner_id = ? AND collection_id = ? AND movie_id = ?
        """, (owner_id, collection_id, movie_id))
    return cursor.rowcount > 0
