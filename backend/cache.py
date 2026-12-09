"""Disk-backed SQLite intent cache, session state, quota tracking, feedback, and rate limiting."""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timezone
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
                """
            )
            existing_cols = {
                r[1] for r in con.execute("PRAGMA table_info(comments)").fetchall()
            }
            for col in ("gif_url", "reply_to_id", "reply_to_author", "reply_to_snippet"):
                if col not in existing_cols:
                    con.execute(f"ALTER TABLE comments ADD COLUMN {col} TEXT")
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


class RateLimiter:
    """Thread-safe sliding-window per-IP rate limiter."""

    def __init__(self, default_per_min: int = 20, env_var: str = "RATE_LIMIT_PER_MIN") -> None:
        self._default_per_min = default_per_min
        self._env_var = env_var
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def max_per_min(self) -> int:
        raw = os.environ.get(self._env_var)
        if raw is not None:
            try:
                return max(1, int(raw))
            except ValueError:
                pass
        return self._default_per_min

    def allow(self, key: str) -> bool:
        limit = self.max_per_min()
        now = time.monotonic()
        cutoff = now - 60.0
        with self._lock:
            dq = self._hits[key]
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if len(dq) >= limit:
                return False
            dq.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


state_store = StateStore()
comment_store = CommentStore(state_store)
update_store = UpdateStore(state_store)
rate_limiter = RateLimiter()
comment_rate_limiter = RateLimiter(default_per_min=5, env_var="COMMENT_RATE_LIMIT_PER_MIN")
admin_rate_limiter = RateLimiter(default_per_min=10, env_var="ADMIN_RATE_LIMIT_PER_MIN")
