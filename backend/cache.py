"""Disk-backed SQLite intent cache, session state, quota tracking, feedback, and rate limiting."""

from __future__ import annotations

import hashlib
import json
import math
import os
import sqlite3
import threading
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent


def default_state_db_path() -> str:
    return (
        os.environ.get("CACHE_DB_PATH")
        or os.environ.get("STATE_DB_PATH")
        or str(BASE_DIR / "state_v1.sqlite")
    )


class StateStore:
    """Thread-safe SQLite store for intent cache, sessions, Gemini daily quota, and feedback."""

    def __init__(self, db_path: str | None = None) -> None:
        self._db_path = db_path or default_state_db_path()
        self._lock = threading.RLock()
        self._initialized_paths: set[str] = set()

    @property
    def db_path(self) -> str:
        env_path = os.environ.get("CACHE_DB_PATH") or os.environ.get("STATE_DB_PATH")
        return env_path or self._db_path

    def set_db_path(self, db_path: str) -> None:
        with self._lock:
            self._db_path = db_path
            self._initialized_paths.discard(db_path)

    def _connect(self) -> sqlite3.Connection:
        path = self.db_path
        parent = os.path.dirname(os.path.abspath(path))
        if parent:
            os.makedirs(parent, exist_ok=True)
        con = sqlite3.connect(path, timeout=15.0, isolation_level=None)
        if path not in self._initialized_paths:
            con.executescript(
                """
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS intent_cache (
                    cache_key TEXT PRIMARY KEY,
                    norm_text TEXT NOT NULL,
                    prompt_version TEXT NOT NULL,
                    intent_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS intent_sessions (
                    intent_id TEXT PRIMARY KEY,
                    norm_text TEXT NOT NULL,
                    prompt_version TEXT NOT NULL,
                    base_intent_json TEXT NOT NULL,
                    seed_titles_json TEXT NOT NULL,
                    degraded INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS daily_quota (
                    day_utc TEXT PRIMARY KEY,
                    calls INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS feedback (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    intent_id TEXT NOT NULL,
                    series_id INTEGER NOT NULL,
                    vote INTEGER NOT NULL CHECK (vote IN (1, -1)),
                    note TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS comments (
                    id TEXT PRIMARY KEY,
                    author_name TEXT NOT NULL,
                    flair TEXT NOT NULL,
                    body TEXT NOT NULL,
                    gif_url TEXT,
                    reply_to_id TEXT,
                    reply_to_author TEXT,
                    reply_to_snippet TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_comments_created_at
                ON comments(created_at DESC);
                CREATE TABLE IF NOT EXISTS dev_updates (
                    id TEXT PRIMARY KEY,
                    tag TEXT NOT NULL,
                    title TEXT NOT NULL,
                    body TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_dev_updates_created_at
                ON dev_updates(created_at DESC);
                CREATE TABLE IF NOT EXISTS feature_requests (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    category TEXT NOT NULL,
                    description TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'Open',
                    upvotes_count INTEGER NOT NULL DEFAULT 1,
                    author_name TEXT NOT NULL,
                    flair TEXT NOT NULL,
                    context_prompt TEXT,
                    context_intent_id TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_feature_requests_top
                ON feature_requests(upvotes_count DESC, created_at DESC);
                CREATE TABLE IF NOT EXISTS request_votes (
                    request_id TEXT NOT NULL,
                    voter_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (request_id, voter_hash)
                );
                CREATE TABLE IF NOT EXISTS shared_snapshots (
                    id TEXT PRIMARY KEY,
                    prompt TEXT NOT NULL,
                    filters_json TEXT NOT NULL,
                    intent_json TEXT NOT NULL,
                    results_json TEXT NOT NULL,
                    total INTEGER NOT NULL,
                    degraded INTEGER NOT NULL DEFAULT 0,
                    not_found_titles_json TEXT NOT NULL,
                    skipped_titles_json TEXT NOT NULL,
                    base_intent_json TEXT,
                    seed_titles_json TEXT,
                    created_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_shared_snapshots_expires_at
                ON shared_snapshots(expires_at);
                """
            )
            existing_cols = {
                r[1] for r in con.execute("PRAGMA table_info(comments)").fetchall()
            }
            for col in ("gif_url", "reply_to_id", "reply_to_author", "reply_to_snippet"):
                if col not in existing_cols:
                    con.execute(f"ALTER TABLE comments ADD COLUMN {col} TEXT")
            snap_cols = {
                r[1] for r in con.execute("PRAGMA table_info(shared_snapshots)").fetchall()
            }
            for col in ("base_intent_json", "seed_titles_json"):
                if col not in snap_cols:
                    con.execute(f"ALTER TABLE shared_snapshots ADD COLUMN {col} TEXT")
            self._initialized_paths.add(path)
        return con

    @staticmethod
    def _now_iso() -> str:
        return datetime.now(timezone.utc).isoformat()

    @staticmethod
    def _today_utc() -> str:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")

    @staticmethod
    def make_cache_key(norm_text: str, prompt_version: str) -> str:
        return f"{prompt_version}:{norm_text}"

    @staticmethod
    def make_intent_id(norm_text: str, prompt_version: str, seed_titles: list[str]) -> str:
        payload = json.dumps(
            {
                "v": prompt_version,
                "t": norm_text,
                "s": [s.strip() for s in seed_titles if s and s.strip()],
            },
            sort_keys=True,
            ensure_ascii=False,
        )
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]

    def get_cached_intent(self, norm_text: str, prompt_version: str) -> dict[str, Any] | None:
        key = self.make_cache_key(norm_text, prompt_version)
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT intent_json FROM intent_cache WHERE cache_key = ?",
                    (key,),
                ).fetchone()
                if not row:
                    return None
                return json.loads(row[0])
            finally:
                con.close()

    def save_cached_intent(
        self,
        norm_text: str,
        prompt_version: str,
        intent: dict[str, Any],
    ) -> None:
        """Persist successful LLM intent extraction. Never call on degraded fallback."""
        key = self.make_cache_key(norm_text, prompt_version)
        encoded = json.dumps(intent, ensure_ascii=False)
        now = self._now_iso()
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                con.execute(
                    """
                    INSERT INTO intent_cache(cache_key, norm_text, prompt_version, intent_json, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(cache_key) DO UPDATE SET
                        intent_json = excluded.intent_json,
                        created_at = excluded.created_at
                    """,
                    (key, norm_text, prompt_version, encoded, now),
                )
                con.execute("COMMIT")
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()


    def save_session(
        self,
        norm_text: str,
        prompt_version: str,
        base_intent: dict[str, Any],
        seed_titles: list[str],
        degraded: bool,
    ) -> str:
        intent_id = self.make_intent_id(norm_text, prompt_version, seed_titles)
        encoded_intent = json.dumps(base_intent, ensure_ascii=False)
        encoded_seeds = json.dumps(seed_titles, ensure_ascii=False)
        now = self._now_iso()
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                con.execute(
                    """
                    INSERT INTO intent_sessions(
                        intent_id, norm_text, prompt_version, base_intent_json,
                        seed_titles_json, degraded, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(intent_id) DO UPDATE SET
                        base_intent_json = excluded.base_intent_json,
                        seed_titles_json = excluded.seed_titles_json,
                        degraded = excluded.degraded,
                        created_at = excluded.created_at
                    """,
                    (
                        intent_id,
                        norm_text,
                        prompt_version,
                        encoded_intent,
                        encoded_seeds,
                        1 if degraded else 0,
                        now,
                    ),
                )
                con.execute("COMMIT")
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()

        return intent_id

    def get_session(self, intent_id: str) -> dict[str, Any] | None:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    """
                    SELECT intent_id, norm_text, prompt_version, base_intent_json,
                           seed_titles_json, degraded
                    FROM intent_sessions WHERE intent_id = ?
                    """,
                    (intent_id,),
                ).fetchone()
                if not row:
                    return None
                return {
                    "intent_id": row[0],
                    "norm_text": row[1],
                    "prompt_version": row[2],
                    "base_intent": json.loads(row[3]),
                    "seed_titles": json.loads(row[4]),
                    "degraded": bool(row[5]),
                }
            finally:
                con.close()

    def get_cache_size(self) -> int:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute("SELECT COUNT(*) FROM intent_cache").fetchone()
                return int(row[0]) if row else 0
            finally:
                con.close()

    def try_consume_gemini_quota(self, daily_cap: int) -> bool:
        """Atomically check and increment today's UTC Gemini call counter."""
        if daily_cap <= 0:
            return False
        day = self._today_utc()
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                row = con.execute(
                    "SELECT calls FROM daily_quota WHERE day_utc = ?",
                    (day,),
                ).fetchone()
                current = int(row[0]) if row else 0
                if current >= daily_cap:
                    con.execute("ROLLBACK")
                    return False
                con.execute(
                    """
                    INSERT INTO daily_quota(day_utc, calls) VALUES (?, 1)
                    ON CONFLICT(day_utc) DO UPDATE SET calls = calls + 1
                    """,
                    (day,),
                )
                con.execute("COMMIT")
                return True
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()


    def get_daily_gemini_calls(self) -> int:
        day = self._today_utc()
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT calls FROM daily_quota WHERE day_utc = ?",
                    (day,),
                ).fetchone()
                return int(row[0]) if row else 0
            finally:
                con.close()

    def append_feedback(
        self,
        intent_id: str,
        series_id: int,
        vote: int,
        note: str | None = None,
    ) -> int:
        now = self._now_iso()
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                cur = con.execute(
                    """
                    INSERT INTO feedback(intent_id, series_id, vote, note, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (intent_id, series_id, vote, note, now),
                )
                row_id = int(cur.lastrowid)
                con.execute("COMMIT")
                return row_id
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()


    def list_feedback(self, intent_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            con = self._connect()
            try:
                if intent_id is not None:
                    rows = con.execute(
                        "SELECT id, intent_id, series_id, vote, note, created_at FROM feedback WHERE intent_id = ? ORDER BY id ASC",
                        (intent_id,),
                    ).fetchall()
                else:
                    rows = con.execute(
                        "SELECT id, intent_id, series_id, vote, note, created_at FROM feedback ORDER BY id ASC"
                    ).fetchall()
                return [
                    {
                        "id": r[0],
                        "intent_id": r[1],
                        "series_id": r[2],
                        "vote": r[3],
                        "note": r[4],
                        "created_at": r[5],
                    }
                    for r in rows
                ]
            finally:
                con.close()

    def append_comment(
        self,
        author_name: str,
        flair: str,
        body: str,
        gif_url: str | None = None,
        reply_to_id: str | None = None,
        reply_to_author: str | None = None,
        reply_to_snippet: str | None = None,
    ) -> dict[str, Any]:
        comment_id = uuid.uuid4().hex[:16]
        now = self._now_iso()
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                con.execute(
                    """
                    INSERT INTO comments(
                        id, author_name, flair, body,
                        gif_url, reply_to_id, reply_to_author, reply_to_snippet, created_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        comment_id,
                        author_name,
                        flair,
                        body,
                        gif_url,
                        reply_to_id,
                        reply_to_author,
                        reply_to_snippet,
                        now,
                    ),
                )
                con.execute("COMMIT")
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()

        return {
            "id": comment_id,
            "author_name": author_name,
            "flair": flair,
            "body": body,
            "gif_url": gif_url,
            "reply_to_id": reply_to_id,
            "reply_to_author": reply_to_author,
            "reply_to_snippet": reply_to_snippet,
            "created_at": now,
        }

    def list_comments(self, limit: int = 50) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 100))
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    """
                    SELECT id, author_name, flair, body,
                           gif_url, reply_to_id, reply_to_author, reply_to_snippet, created_at
                    FROM comments
                    ORDER BY created_at DESC
                    LIMIT ?
                    """,
                    (safe_limit,),
                ).fetchall()
                return [
                    {
                        "id": r[0],
                        "author_name": r[1],
                        "flair": r[2],
                        "body": r[3],
                        "gif_url": r[4],
                        "reply_to_id": r[5],
                        "reply_to_author": r[6],
                        "reply_to_snippet": r[7],
                        "created_at": r[8],
                    }
                    for r in rows
                ]
            finally:
                con.close()

    def append_update(self, tag: str, title: str, body: str) -> dict[str, Any]:
        update_id = uuid.uuid4().hex[:16]
        now = self._now_iso()
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                con.execute(
                    """
                    INSERT INTO dev_updates(id, tag, title, body, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (update_id, tag, title, body, now),
                )
                con.execute("COMMIT")
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()

        return {
            "id": update_id,
            "tag": tag,
            "title": title,
            "body": body,
            "created_at": now,
        }

    def list_updates(self, limit: int = 30) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 100))
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    """
                    SELECT id, tag, title, body, created_at
                    FROM dev_updates
                    ORDER BY created_at DESC
                    LIMIT ?
                    """,
                    (safe_limit,),
                ).fetchall()
                return [
                    {
                        "id": r[0],
                        "tag": r[1],
                        "title": r[2],
                        "body": r[3],
                        "created_at": r[4],
                    }
                    for r in rows
                ]
            finally:
                con.close()

    def delete_update(self, update_id: str) -> bool:
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                cur = con.execute("DELETE FROM dev_updates WHERE id = ?", (update_id,))
                deleted = cur.rowcount > 0
                con.execute("COMMIT")
                return deleted
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()

    def append_request(
        self,
        title: str,
        category: str,
        description: str,
        author_name: str,
        flair: str,
        voter_hash: str | None = None,
        context_prompt: str | None = None,
        context_intent_id: str | None = None,
    ) -> dict[str, Any]:
        request_id = uuid.uuid4().hex[:16]
        now = self._now_iso()
        initial_votes = 1 if voter_hash else 0
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                con.execute(
                    """
                    INSERT INTO feature_requests(
                        id, title, category, description, status, upvotes_count,
                        author_name, flair, context_prompt, context_intent_id, created_at
                    )
                    VALUES (?, ?, ?, ?, 'Open', ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        request_id,
                        title,
                        category,
                        description,
                        initial_votes,
                        author_name,
                        flair,
                        context_prompt,
                        context_intent_id,
                        now,
                    ),
                )
                if voter_hash:
                    con.execute(
                        "INSERT INTO request_votes(request_id, voter_hash, created_at) VALUES (?, ?, ?)",
                        (request_id, voter_hash, now),
                    )
                con.execute("COMMIT")
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()
        return {
            "id": request_id,
            "title": title,
            "category": category,
            "description": description,
            "status": "Open",
            "upvotes_count": initial_votes,
            "author_name": author_name,
            "flair": flair,
            "context_prompt": context_prompt,
            "context_intent_id": context_intent_id,
            "created_at": now,
            "voted": bool(voter_hash),
        }

    def list_requests(
        self,
        sort: str = "top",
        limit: int = 50,
        voter_hash: str | None = None,
    ) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 100))
        order_sql = (
            "created_at DESC"
            if sort == "new"
            else "upvotes_count DESC, created_at DESC"
        )
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    f"""
                    SELECT id, title, category, description, status, upvotes_count,
                           author_name, flair, context_prompt, context_intent_id, created_at
                    FROM feature_requests
                    ORDER BY {order_sql}
                    LIMIT ?
                    """,
                    (safe_limit,),
                ).fetchall()
                voted_ids: set[str] = set()
                if voter_hash and rows:
                    voted_rows = con.execute(
                        "SELECT request_id FROM request_votes WHERE voter_hash = ?",
                        (voter_hash,),
                    ).fetchall()
                    voted_ids = {str(vr[0]) for vr in voted_rows}
                return [
                    {
                        "id": r[0],
                        "title": r[1],
                        "category": r[2],
                        "description": r[3],
                        "status": r[4],
                        "upvotes_count": int(r[5]),
                        "author_name": r[6],
                        "flair": r[7],
                        "context_prompt": r[8],
                        "context_intent_id": r[9],
                        "created_at": r[10],
                        "voted": r[0] in voted_ids,
                    }
                    for r in rows
                ]
            finally:
                con.close()

    def toggle_request_vote(self, request_id: str, voter_hash: str) -> dict[str, Any] | None:
        now = self._now_iso()
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                row = con.execute(
                    "SELECT upvotes_count FROM feature_requests WHERE id = ?",
                    (request_id,),
                ).fetchone()
                if not row:
                    con.execute("ROLLBACK")
                    return None
                current = int(row[0])
                existing = con.execute(
                    "SELECT 1 FROM request_votes WHERE request_id = ? AND voter_hash = ?",
                    (request_id, voter_hash),
                ).fetchone()
                if existing:
                    con.execute(
                        "DELETE FROM request_votes WHERE request_id = ? AND voter_hash = ?",
                        (request_id, voter_hash),
                    )
                    new_count = max(0, current - 1)
                    voted = False
                else:
                    con.execute(
                        "INSERT INTO request_votes(request_id, voter_hash, created_at) VALUES (?, ?, ?)",
                        (request_id, voter_hash, now),
                    )
                    new_count = current + 1
                    voted = True
                con.execute(
                    "UPDATE feature_requests SET upvotes_count = ? WHERE id = ?",
                    (new_count, request_id),
                )
                con.execute("COMMIT")
                return {
                    "id": request_id,
                    "upvotes_count": new_count,
                    "voted": voted,
                }
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()

    def update_request_status(self, request_id: str, status: str) -> dict[str, Any] | None:
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                cur = con.execute(
                    "UPDATE feature_requests SET status = ? WHERE id = ?",
                    (status, request_id),
                )
                if cur.rowcount == 0:
                    con.execute("ROLLBACK")
                    return None
                row = con.execute(
                    """
                    SELECT id, title, category, description, status, upvotes_count,
                           author_name, flair, context_prompt, context_intent_id, created_at
                    FROM feature_requests WHERE id = ?
                    """,
                    (request_id,),
                ).fetchone()
                con.execute("COMMIT")
                return {
                    "id": row[0],
                    "title": row[1],
                    "category": row[2],
                    "description": row[3],
                    "status": row[4],
                    "upvotes_count": int(row[5]),
                    "author_name": row[6],
                    "flair": row[7],
                    "context_prompt": row[8],
                    "context_intent_id": row[9],
                    "created_at": row[10],
                    "voted": False,
                }
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()

    def delete_request(self, request_id: str) -> bool:
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                con.execute("DELETE FROM request_votes WHERE request_id = ?", (request_id,))
                cur = con.execute("DELETE FROM feature_requests WHERE id = ?", (request_id,))
                deleted = cur.rowcount > 0
                con.execute("COMMIT")
                return deleted
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()

    def save_snapshot(self, record: dict[str, Any]) -> dict[str, Any]:
        snap_id = str(record["id"])
        now_dt = datetime.now(timezone.utc)
        with self._lock:
            con = self._connect()
            try:
                con.execute("BEGIN IMMEDIATE")
                existing = con.execute(
                    """
                    SELECT id, prompt, filters_json, intent_json, results_json, total,
                           degraded, not_found_titles_json, skipped_titles_json,
                           base_intent_json, seed_titles_json,
                           created_at, expires_at
                    FROM shared_snapshots WHERE id = ?
                    """,
                    (snap_id,),
                ).fetchone()
                if existing and not SnapshotStore._is_expired(existing[12], now_dt):
                    con.execute("COMMIT")
                    return {
                        "id": existing[0],
                        "prompt": existing[1],
                        "filters": json.loads(existing[2]),
                        "intent": json.loads(existing[3]),
                        "results": json.loads(existing[4]),
                        "total": int(existing[5]),
                        "degraded": bool(existing[6]),
                        "not_found_titles": json.loads(existing[7]),
                        "skipped_titles": json.loads(existing[8]),
                        "base_intent": json.loads(existing[9]) if existing[9] else None,
                        "seed_titles": json.loads(existing[10]) if existing[10] else [],
                        "created_at": existing[11],
                        "expires_at": existing[12],
                    }
                base_intent = record.get("base_intent")
                con.execute(
                    """
                    INSERT INTO shared_snapshots(
                        id, prompt, filters_json, intent_json, results_json, total,
                        degraded, not_found_titles_json, skipped_titles_json,
                        base_intent_json, seed_titles_json,
                        created_at, expires_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        prompt = excluded.prompt,
                        filters_json = excluded.filters_json,
                        intent_json = excluded.intent_json,
                        results_json = excluded.results_json,
                        total = excluded.total,
                        degraded = excluded.degraded,
                        not_found_titles_json = excluded.not_found_titles_json,
                        skipped_titles_json = excluded.skipped_titles_json,
                        base_intent_json = excluded.base_intent_json,
                        seed_titles_json = excluded.seed_titles_json,
                        created_at = excluded.created_at,
                        expires_at = excluded.expires_at
                    """,
                    (
                        snap_id,
                        str(record["prompt"]),
                        json.dumps(record["filters"], ensure_ascii=False),
                        json.dumps(record["intent"], ensure_ascii=False),
                        json.dumps(record["results"], ensure_ascii=False),
                        int(record["total"]),
                        1 if record["degraded"] else 0,
                        json.dumps(record["not_found_titles"], ensure_ascii=False),
                        json.dumps(record["skipped_titles"], ensure_ascii=False),
                        json.dumps(base_intent, ensure_ascii=False)
                        if base_intent is not None
                        else None,
                        json.dumps(list(record.get("seed_titles") or []), ensure_ascii=False),
                        str(record["created_at"]),
                        str(record["expires_at"]),
                    ),
                )
                con.execute("COMMIT")
                return dict(record)
            except Exception:
                con.execute("ROLLBACK")
                raise
            finally:
                con.close()

    def get_snapshot(self, snapshot_id: str) -> dict[str, Any] | None:
        now_dt = datetime.now(timezone.utc)
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    """
                    SELECT id, prompt, filters_json, intent_json, results_json, total,
                           degraded, not_found_titles_json, skipped_titles_json,
                           base_intent_json, seed_titles_json,
                           created_at, expires_at
                    FROM shared_snapshots WHERE id = ?
                    """,
                    (snapshot_id,),
                ).fetchone()
                if not row:
                    return None
                if SnapshotStore._is_expired(row[12], now_dt):
                    con.execute("DELETE FROM shared_snapshots WHERE id = ?", (snapshot_id,))
                    return None
                return {
                    "id": row[0],
                    "prompt": row[1],
                    "filters": json.loads(row[2]),
                    "intent": json.loads(row[3]),
                    "results": json.loads(row[4]),
                    "total": int(row[5]),
                    "degraded": bool(row[6]),
                    "not_found_titles": json.loads(row[7]),
                    "skipped_titles": json.loads(row[8]),
                    "base_intent": json.loads(row[9]) if row[9] else None,
                    "seed_titles": json.loads(row[10]) if row[10] else [],
                    "created_at": row[11],
                    "expires_at": row[12],
                }
            finally:
                con.close()



class _FirestoreCachedStore:
    """Shared Firestore client + short-TTL read cache helper."""

    def __init__(self, cache_ttl_s: float = 30.0) -> None:
        self._cache_ttl_s = cache_ttl_s
        self._lock = threading.Lock()
        self._fs_client: Any = None
        self._cached_rows: list[dict[str, Any]] | None = None
        self._cached_limit: int = 0
        self._cache_expires_at: float = 0.0

    @staticmethod
    def _use_firestore() -> bool:
        return os.environ.get("USE_FIRESTORE", "").strip().lower() in ("1", "true", "yes")

    def _get_firestore(self) -> Any:
        if self._fs_client is not None:
            return self._fs_client
        from google.cloud import firestore  # Lazy import so local dev/tests need no GCP SDK

        project = os.environ.get("FIRESTORE_PROJECT") or None
        database = os.environ.get("FIRESTORE_DATABASE") or "(default)"
        self._fs_client = firestore.Client(project=project, database=database)
        return self._fs_client

    def reset_cache(self) -> None:
        with self._lock:
            self._cached_rows = None
            self._cached_limit = 0
            self._cache_expires_at = 0.0

    def _stream_cached(
        self,
        collection_name: str,
        limit: int,
        normalize: Any,
    ) -> list[dict[str, Any]]:
        now = time.monotonic()
        with self._lock:
            if (
                self._cached_rows is not None
                and now < self._cache_expires_at
                and self._cached_limit >= limit
            ):
                return [dict(item) for item in self._cached_rows[:limit]]

        from google.cloud import firestore

        client = self._get_firestore()
        docs = (
            client.collection(collection_name)
            .order_by("created_at", direction=firestore.Query.DESCENDING)
            .limit(limit)
            .stream()
        )
        rows = [normalize(doc.id, doc.to_dict() or {}) for doc in docs]
        with self._lock:
            self._cached_rows = rows
            self._cached_limit = limit
            self._cache_expires_at = time.monotonic() + self._cache_ttl_s
        return [dict(item) for item in rows]


class CommentStore(_FirestoreCachedStore):
    """Community comment store backed by Cloud Firestore in production or local SQLite."""

    def __init__(self, fallback_store: StateStore, cache_ttl_s: float = 30.0) -> None:
        super().__init__(cache_ttl_s=cache_ttl_s)
        self._fallback = fallback_store

    @staticmethod
    def _collection_name() -> str:
        return os.environ.get("FIRESTORE_COMMENTS_COLLECTION", "community_comments").strip() or "community_comments"

    @staticmethod
    def _normalize_doc(doc_id: str, data: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(data.get("id") or doc_id),
            "author_name": str(data.get("author_name") or "Anonymous"),
            "flair": str(data.get("flair") or "Reader"),
            "body": str(data.get("body") or ""),
            "gif_url": str(data["gif_url"]) if data.get("gif_url") else None,
            "reply_to_id": str(data["reply_to_id"]) if data.get("reply_to_id") else None,
            "reply_to_author": str(data["reply_to_author"]) if data.get("reply_to_author") else None,
            "reply_to_snippet": str(data["reply_to_snippet"]) if data.get("reply_to_snippet") else None,
            "created_at": str(data.get("created_at") or ""),
        }

    def list_comments(self, limit: int = 50) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 100))
        if not self._use_firestore():
            return self._fallback.list_comments(limit=safe_limit)
        return self._stream_cached(self._collection_name(), safe_limit, self._normalize_doc)

    def create_comment(
        self,
        author_name: str,
        flair: str,
        body: str,
        gif_url: str | None = None,
        reply_to_id: str | None = None,
        reply_to_author: str | None = None,
        reply_to_snippet: str | None = None,
    ) -> dict[str, Any]:
        if not self._use_firestore():
            return self._fallback.append_comment(
                author_name=author_name,
                flair=flair,
                body=body,
                gif_url=gif_url,
                reply_to_id=reply_to_id,
                reply_to_author=reply_to_author,
                reply_to_snippet=reply_to_snippet,
            )

        comment_id = uuid.uuid4().hex[:16]
        created_at = StateStore._now_iso()
        record = {
            "id": comment_id,
            "author_name": author_name,
            "flair": flair,
            "body": body,
            "gif_url": gif_url,
            "reply_to_id": reply_to_id,
            "reply_to_author": reply_to_author,
            "reply_to_snippet": reply_to_snippet,
            "created_at": created_at,
        }
        client = self._get_firestore()
        client.collection(self._collection_name()).document(comment_id).set(record)
        self.reset_cache()
        return dict(record)


class UpdateStore(_FirestoreCachedStore):
    """Creator changelog/update messages backed by Firestore or local SQLite."""

    def __init__(self, fallback_store: StateStore, cache_ttl_s: float = 60.0) -> None:
        super().__init__(cache_ttl_s=cache_ttl_s)
        self._fallback = fallback_store

    @staticmethod
    def _collection_name() -> str:
        return os.environ.get("FIRESTORE_UPDATES_COLLECTION", "dev_updates").strip() or "dev_updates"

    @staticmethod
    def _normalize_doc(doc_id: str, data: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(data.get("id") or doc_id),
            "tag": str(data.get("tag") or "Update"),
            "title": str(data.get("title") or ""),
            "body": str(data.get("body") or ""),
            "created_at": str(data.get("created_at") or ""),
        }

    def list_updates(self, limit: int = 30) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 100))
        if not self._use_firestore():
            return self._fallback.list_updates(limit=safe_limit)
        return self._stream_cached(self._collection_name(), safe_limit, self._normalize_doc)

    def create_update(self, tag: str, title: str, body: str) -> dict[str, Any]:
        if not self._use_firestore():
            return self._fallback.append_update(tag=tag, title=title, body=body)

        update_id = uuid.uuid4().hex[:16]
        created_at = StateStore._now_iso()
        record = {
            "id": update_id,
            "tag": tag,
            "title": title,
            "body": body,
            "created_at": created_at,
        }
        client = self._get_firestore()
        client.collection(self._collection_name()).document(update_id).set(record)
        self.reset_cache()
        return dict(record)

    def delete_update(self, update_id: str) -> bool:
        if not self._use_firestore():
            return self._fallback.delete_update(update_id)
        client = self._get_firestore()
        doc_ref = client.collection(self._collection_name()).document(update_id)
        snap = doc_ref.get()
        if not snap.exists:
            return False
        doc_ref.delete()
        self.reset_cache()
        return True


class RequestStore(_FirestoreCachedStore):
    """Upvotable feedback/feature request board backed by Firestore or local SQLite."""

    def __init__(self, fallback_store: StateStore, cache_ttl_s: float = 30.0) -> None:
        super().__init__(cache_ttl_s=cache_ttl_s)
        self._fallback = fallback_store
        self._sort_cache: dict[str, tuple[float, int, list[dict[str, Any]]]] = {}

    @staticmethod
    def _collection_name() -> str:
        return os.environ.get("FIRESTORE_REQUESTS_COLLECTION", "feature_requests").strip() or "feature_requests"

    def reset_cache(self) -> None:
        super().reset_cache()
        with self._lock:
            self._sort_cache.clear()

    @staticmethod
    def _normalize_doc(doc_id: str, data: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(data.get("id") or doc_id),
            "title": str(data.get("title") or ""),
            "category": str(data.get("category") or "Feature"),
            "description": str(data.get("description") or ""),
            "status": str(data.get("status") or "Open"),
            "upvotes_count": int(data.get("upvotes_count") or 0),
            "author_name": str(data.get("author_name") or "Anonymous"),
            "flair": str(data.get("flair") or "Reader"),
            "context_prompt": str(data["context_prompt"]) if data.get("context_prompt") else None,
            "context_intent_id": str(data["context_intent_id"]) if data.get("context_intent_id") else None,
            "created_at": str(data.get("created_at") or ""),
            "voted": False,
        }

    def list_requests(
        self,
        sort: str = "top",
        limit: int = 50,
        voter_hash: str | None = None,
    ) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 100))
        norm_sort = "new" if sort == "new" else "top"
        if not self._use_firestore():
            return self._fallback.list_requests(
                sort=norm_sort, limit=safe_limit, voter_hash=voter_hash
            )

        now = time.monotonic()
        with self._lock:
            cached = self._sort_cache.get(norm_sort)
            if cached and now < cached[0] and cached[1] >= safe_limit:
                return [dict(item) for item in cached[2][:safe_limit]]

        from google.cloud import firestore

        client = self._get_firestore()
        order_field = "created_at" if norm_sort == "new" else "upvotes_count"
        docs = (
            client.collection(self._collection_name())
            .order_by(order_field, direction=firestore.Query.DESCENDING)
            .limit(safe_limit)
            .stream()
        )
        rows = [self._normalize_doc(doc.id, doc.to_dict() or {}) for doc in docs]
        if norm_sort == "top":
            rows.sort(key=lambda r: (r["upvotes_count"], r["created_at"]), reverse=True)

        with self._lock:
            self._sort_cache[norm_sort] = (
                time.monotonic() + self._cache_ttl_s,
                safe_limit,
                rows,
            )
        return [dict(item) for item in rows]

    def create_request(
        self,
        title: str,
        category: str,
        description: str,
        author_name: str,
        flair: str,
        voter_hash: str | None = None,
        context_prompt: str | None = None,
        context_intent_id: str | None = None,
    ) -> dict[str, Any]:
        if not self._use_firestore():
            return self._fallback.append_request(
                title=title,
                category=category,
                description=description,
                author_name=author_name,
                flair=flair,
                voter_hash=voter_hash,
                context_prompt=context_prompt,
                context_intent_id=context_intent_id,
            )

        request_id = uuid.uuid4().hex[:16]
        created_at = StateStore._now_iso()
        initial_votes = 1 if voter_hash else 0
        record = {
            "id": request_id,
            "title": title,
            "category": category,
            "description": description,
            "status": "Open",
            "upvotes_count": initial_votes,
            "author_name": author_name,
            "flair": flair,
            "context_prompt": context_prompt,
            "context_intent_id": context_intent_id,
            "created_at": created_at,
        }
        client = self._get_firestore()
        doc_ref = client.collection(self._collection_name()).document(request_id)
        doc_ref.set(record)
        if voter_hash:
            doc_ref.collection("votes").document(voter_hash).set({"created_at": created_at})
        self.reset_cache()
        out = dict(record)
        out["voted"] = bool(voter_hash)
        return out

    def toggle_vote(self, request_id: str, voter_hash: str) -> dict[str, Any] | None:
        if not self._use_firestore():
            return self._fallback.toggle_request_vote(request_id=request_id, voter_hash=voter_hash)

        from google.cloud import firestore

        client = self._get_firestore()
        doc_ref = client.collection(self._collection_name()).document(request_id)
        vote_ref = doc_ref.collection("votes").document(voter_hash)

        @firestore.transactional
        def _txn(transaction: Any) -> dict[str, Any] | None:
            snap = doc_ref.get(transaction=transaction)
            if not snap.exists:
                return None
            current = int((snap.to_dict() or {}).get("upvotes_count") or 0)
            vote_snap = vote_ref.get(transaction=transaction)
            if vote_snap.exists:
                new_count = max(0, current - 1)
                transaction.delete(vote_ref)
                voted = False
            else:
                new_count = current + 1
                transaction.set(vote_ref, {"created_at": StateStore._now_iso()})
                voted = True
            transaction.update(doc_ref, {"upvotes_count": new_count})
            return {"id": request_id, "upvotes_count": new_count, "voted": voted}

        result = _txn(client.transaction())
        if result is not None:
            self.reset_cache()
        return result

    def update_status(self, request_id: str, status: str) -> dict[str, Any] | None:
        if not self._use_firestore():
            return self._fallback.update_request_status(request_id=request_id, status=status)

        client = self._get_firestore()
        doc_ref = client.collection(self._collection_name()).document(request_id)
        snap = doc_ref.get()
        if not snap.exists:
            return None
        doc_ref.update({"status": status})
        data = snap.to_dict() or {}
        data["status"] = status
        self.reset_cache()
        return self._normalize_doc(doc_ref.id, data)

    def delete_request(self, request_id: str) -> bool:
        if not self._use_firestore():
            return self._fallback.delete_request(request_id)

        client = self._get_firestore()
        doc_ref = client.collection(self._collection_name()).document(request_id)
        snap = doc_ref.get()
        if not snap.exists:
            return False
        for vdoc in doc_ref.collection("votes").stream():
            vdoc.reference.delete()
        doc_ref.delete()
        self.reset_cache()
        return True


class SnapshotStore(_FirestoreCachedStore):
    """Immutable shareable recommendation snapshots backed by Firestore or local SQLite."""

    _MAX_CACHE_ITEMS = 200

    def __init__(self, fallback_store: StateStore, cache_ttl_s: float = 300.0) -> None:
        super().__init__(cache_ttl_s=cache_ttl_s)
        self._fallback = fallback_store
        self._item_cache: dict[str, tuple[float, dict[str, Any]]] = {}

    @staticmethod
    def _collection_name() -> str:
        return (
            os.environ.get("FIRESTORE_SNAPSHOTS_COLLECTION", "shared_snapshots").strip()
            or "shared_snapshots"
        )

    @staticmethod
    def ttl_days() -> int:
        raw = os.environ.get("SNAPSHOT_TTL_DAYS")
        if raw is not None:
            try:
                return max(1, min(int(raw), 365))
            except ValueError:
                pass
        return 30

    @staticmethod
    def make_snapshot_id(
        intent_id: str,
        filters: dict[str, Any],
        limit: int,
        offset: int,
    ) -> str:
        payload = json.dumps(
            {
                "intent_id": intent_id,
                "filters": filters,
                "limit": int(limit),
                "offset": int(offset),
            },
            sort_keys=True,
            ensure_ascii=False,
        )
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:12]

    @staticmethod
    def _is_expired(expires_at: Any, now_dt: datetime | None = None) -> bool:
        if not expires_at:
            return False
        ref = now_dt or datetime.now(timezone.utc)
        try:
            exp_dt = datetime.fromisoformat(str(expires_at).replace("Z", "+00:00"))
            if exp_dt.tzinfo is None:
                exp_dt = exp_dt.replace(tzinfo=timezone.utc)
            return exp_dt <= ref
        except ValueError:
            return True

    @staticmethod
    def _normalize_doc(doc_id: str, data: dict[str, Any]) -> dict[str, Any]:
        raw_base = data.get("base_intent")
        return {
            "id": str(data.get("id") or doc_id),
            "prompt": str(data.get("prompt") or ""),
            "filters": dict(data.get("filters") or {}),
            "intent": dict(data.get("intent") or {}),
            "results": list(data.get("results") or []),
            "total": int(data.get("total") or 0),
            "degraded": bool(data.get("degraded", False)),
            "not_found_titles": list(data.get("not_found_titles") or []),
            "skipped_titles": list(data.get("skipped_titles") or []),
            "base_intent": dict(raw_base) if isinstance(raw_base, dict) else None,
            "seed_titles": list(data.get("seed_titles") or []),
            "created_at": str(data.get("created_at") or ""),
            "expires_at": str(data.get("expires_at") or ""),
        }

    def reset_cache(self) -> None:
        super().reset_cache()
        with self._lock:
            self._item_cache.clear()

    def _put_cache(self, snap: dict[str, Any]) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._item_cache) >= self._MAX_CACHE_ITEMS:
                oldest_key = min(self._item_cache, key=lambda k: self._item_cache[k][0])
                self._item_cache.pop(oldest_key, None)
            self._item_cache[snap["id"]] = (now + self._cache_ttl_s, dict(snap))

    def _get_cache(self, snapshot_id: str) -> dict[str, Any] | None:
        now = time.monotonic()
        now_dt = datetime.now(timezone.utc)
        with self._lock:
            entry = self._item_cache.get(snapshot_id)
            if not entry:
                return None
            exp_mono, snap = entry
            if now >= exp_mono or self._is_expired(snap.get("expires_at"), now_dt):
                self._item_cache.pop(snapshot_id, None)
                return None
            return dict(snap)

    def create_snapshot(
        self,
        intent_id: str,
        prompt: str,
        filters: dict[str, Any],
        payload: dict[str, Any],
        limit: int = 13,
        offset: int = 0,
        base_intent: dict[str, Any] | None = None,
        seed_titles: list[str] | None = None,
    ) -> dict[str, Any]:
        snap_id = self.make_snapshot_id(intent_id, filters, limit, offset)
        cached = self._get_cache(snap_id)
        if cached is not None:
            return cached

        now_dt = datetime.now(timezone.utc)
        exp_dt = now_dt + timedelta(days=self.ttl_days())
        record: dict[str, Any] = {
            "id": snap_id,
            "prompt": prompt[:2000],
            "filters": dict(filters),
            "intent": dict(payload["intent"]),
            "results": list(payload["results"]),
            "total": int(payload["total"]),
            "degraded": bool(payload.get("degraded", False)),
            "not_found_titles": list(payload.get("not_found_titles") or []),
            "skipped_titles": list(payload.get("skipped_titles") or []),
            "base_intent": dict(base_intent) if isinstance(base_intent, dict) else None,
            "seed_titles": list(seed_titles or []),
            "created_at": now_dt.isoformat(),
            "expires_at": exp_dt.isoformat(),
        }

        if not self._use_firestore():
            saved = self._fallback.save_snapshot(record)
            self._put_cache(saved)
            return saved

        client = self._get_firestore()
        doc_ref = client.collection(self._collection_name()).document(snap_id)
        existing = doc_ref.get()
        if existing.exists:
            norm_existing = self._normalize_doc(existing.id, existing.to_dict() or {})
            if not self._is_expired(norm_existing.get("expires_at"), now_dt):
                self._put_cache(norm_existing)
                return norm_existing

        fs_record = dict(record)
        fs_record["expires_at_ts"] = exp_dt
        doc_ref.set(fs_record)
        self._put_cache(record)
        return record

    def get_snapshot(self, snapshot_id: str) -> dict[str, Any] | None:
        cached = self._get_cache(snapshot_id)
        if cached is not None:
            return cached

        if not self._use_firestore():
            snap = self._fallback.get_snapshot(snapshot_id)
            if snap is not None:
                self._put_cache(snap)
            return snap

        client = self._get_firestore()
        snap_doc = client.collection(self._collection_name()).document(snapshot_id).get()
        if not snap_doc.exists:
            return None
        norm = self._normalize_doc(snap_doc.id, snap_doc.to_dict() or {})
        if self._is_expired(norm.get("expires_at")):
            return None
        self._put_cache(norm)
        return norm


class RateLimiter:
    """Thread-safe, memory-bounded sliding-window per-IP rate limiter."""

    def __init__(
        self,
        default_per_min: int = 20,
        env_var: str = "RATE_LIMIT_PER_MIN",
        max_keys: int = 5000,
    ) -> None:
        self._default_per_min = default_per_min
        self._env_var = env_var
        self._default_max_keys = max_keys
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = {}
        self._calls_since_prune = 0

    def max_per_min(self) -> int:
        raw = os.environ.get(self._env_var)
        if raw is not None:
            try:
                return max(1, int(raw))
            except ValueError:
                pass
        return self._default_per_min

    def max_keys(self) -> int:
        raw = os.environ.get("RATE_LIMIT_MAX_KEYS")
        if raw is not None:
            try:
                return max(1, int(raw))
            except ValueError:
                pass
        return self._default_max_keys

    def _prune_stale_locked(self, cutoff: float) -> None:
        stale_keys = []
        for ip, dq in self._hits.items():
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if not dq:
                stale_keys.append(ip)
        for ip in stale_keys:
            self._hits.pop(ip, None)

    def check(self, key: str) -> tuple[bool, int]:
        """Return (allowed, retry_after_seconds)."""
        limit = self.max_per_min()
        cap = self.max_keys()
        now = time.monotonic()
        cutoff = now - 60.0
        with self._lock:
            self._calls_since_prune += 1
            if self._calls_since_prune >= 256 or (
                key not in self._hits and len(self._hits) >= cap
            ):
                self._prune_stale_locked(cutoff)
                self._calls_since_prune = 0

            dq = self._hits.get(key)
            if dq is None:
                if len(self._hits) >= cap:
                    # Evict the IP with the oldest most-recent hit to bound memory strictly.
                    oldest_key = min(
                        self._hits,
                        key=lambda k: self._hits[k][-1] if self._hits[k] else 0.0,
                    )
                    self._hits.pop(oldest_key, None)
                dq = deque()
                self._hits[key] = dq
            else:
                while dq and dq[0] <= cutoff:
                    dq.popleft()

            if len(dq) >= limit:
                retry_after = max(1, int(math.ceil(dq[0] + 60.0 - now)))
                return False, retry_after
            dq.append(now)
            return True, 0

    def allow(self, key: str) -> bool:
        allowed, _retry_after = self.check(key)
        return allowed

    def tracked_keys(self) -> int:
        with self._lock:
            return len(self._hits)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
            self._calls_since_prune = 0


state_store = StateStore()
comment_store = CommentStore(state_store)
update_store = UpdateStore(state_store)
request_store = RequestStore(state_store)
snapshot_store = SnapshotStore(state_store)
rate_limiter = RateLimiter()
comment_rate_limiter = RateLimiter(default_per_min=5, env_var="COMMENT_RATE_LIMIT_PER_MIN")
share_rate_limiter = RateLimiter(default_per_min=10, env_var="SHARE_RATE_LIMIT_PER_MIN")
admin_rate_limiter = RateLimiter(default_per_min=10, env_var="ADMIN_RATE_LIMIT_PER_MIN")
