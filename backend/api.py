"""FastAPI HTTP service around the manga/manhwa recommender."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Literal, Optional

from fastapi import Depends, FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator, model_validator
from starlette.exceptions import HTTPException as StarletteHTTPException

try:
    from . import router
    from .cache import (
        admin_rate_limiter,
        comment_rate_limiter,
        comment_store,
        rate_limiter,
        request_store,
        share_rate_limiter,
        snapshot_store,
        state_store,
        update_store,
    )
    from .db import DatabaseBusyError, DatabaseTimeoutError, catalog_db
except ImportError:
    import router
    from cache import (
        admin_rate_limiter,
        comment_rate_limiter,
        comment_store,
        rate_limiter,
        request_store,
        share_rate_limiter,
        snapshot_store,
        state_store,
        update_store,
    )
    from db import DatabaseBusyError, DatabaseTimeoutError, catalog_db

ALLOWED_GIF_HOSTS = {
    "media.tenor.com",
    "c.tenor.com",
    "media1.tenor.com",
    "media.giphy.com",
    "media0.giphy.com",
    "media1.giphy.com",
    "media2.giphy.com",
    "media3.giphy.com",
    "media4.giphy.com",
    "i.giphy.com",
}


def _validate_gif_url(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 300:
        raise ValueError("GIF URL is too long")
    parsed = urllib.parse.urlparse(cleaned)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or parsed.username or parsed.password or parsed.port is not None:
        raise ValueError("GIF URL must be a plain https:// Tenor or GIPHY media link")
    if host not in ALLOWED_GIF_HOSTS:
        raise ValueError("Only Tenor or GIPHY GIF media links are allowed")
    if not parsed.path.lower().endswith((".gif", ".webp")):
        raise ValueError("GIF link must point directly to a .gif or .webp file")
    return cleaned


def _search_gifs_provider(query: str, limit: int) -> dict[str, Any]:
    """Query GIPHY or Tenor server-side using secret env keys without exposing keys to clients."""
    q = query.strip()
    giphy_key = os.environ.get("GIPHY_API_KEY", "").strip()
    tenor_key = os.environ.get("TENOR_API_KEY", "").strip()
    if not giphy_key and not tenor_key:
        return {"enabled": False, "provider": None, "results": []}

    if giphy_key:
        params = urllib.parse.urlencode(
            {"api_key": giphy_key, "q": q or "anime reaction", "limit": limit, "rating": "pg-13"}
        )
        endpoint = f"https://api.giphy.com/v1/gifs/search?{params}"
        provider = "giphy"
    else:
        params = urllib.parse.urlencode(
            {"key": tenor_key, "q": q or "anime reaction", "limit": limit, "contentfilter": "medium", "media_filter": "gif,tinygif"}
        )
        endpoint = f"https://tenor.googleapis.com/v2/search?{params}"
        provider = "tenor"

    req = urllib.request.Request(endpoint, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=6.0) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise APIError(
            status_code=502,
            code="GIF_PROVIDER_ERROR",
            message="GIF search provider is temporarily unavailable.",
        ) from exc

    results: list[dict[str, str]] = []
    if provider == "giphy":
        for item in payload.get("data") or []:
            images = item.get("images") or {}
            full_url = (images.get("fixed_height") or images.get("original") or {}).get("url")
            preview_url = (images.get("fixed_height_small") or images.get("fixed_height") or {}).get("url")
            if not full_url:
                continue
            try:
                safe_full = _validate_gif_url(full_url.split("?")[0])
                safe_preview = _validate_gif_url((preview_url or full_url).split("?")[0])
            except ValueError:
                continue
            if safe_full:
                results.append(
                    {
                        "id": str(item.get("id") or len(results)),
                        "url": safe_full,
                        "preview_url": safe_preview or safe_full,
                        "title": str(item.get("title") or "GIF")[:80],
                    }
                )
    else:
        for item in payload.get("results") or []:
            formats = item.get("media_formats") or {}
            full_url = (formats.get("gif") or {}).get("url")
            preview_url = (formats.get("tinygif") or formats.get("gif") or {}).get("url")
            if not full_url:
                continue
            try:
                safe_full = _validate_gif_url(full_url.split("?")[0])
                safe_preview = _validate_gif_url((preview_url or full_url).split("?")[0])
            except ValueError:
                continue
            if safe_full:
                results.append(
                    {
                        "id": str(item.get("id") or len(results)),
                        "url": safe_full,
                        "preview_url": safe_preview or safe_full,
                        "title": str(item.get("content_description") or "GIF")[:80],
                    }
                )
    return {"enabled": True, "provider": provider, "results": results}


class APIError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        headers: Optional[dict[str, str]] = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.headers = headers


# ---------- Pydantic Request & Response Models ----------
class FiltersIn(BaseModel):
    type: Literal["all", "manga", "manhwa", "manhua"] = "all"
    include_suggestive: bool = False
    include_mature: bool = False
    readable_only: bool = False
    completed_only: bool = False
    format: Literal["any", "oneshot", "short_series", "series"] = "any"


class RecommendRequest(BaseModel):
    text: str = Field(default="", max_length=2000)
    filters: FiltersIn = Field(default_factory=FiltersIn)
    seed_titles: Optional[list[str]] = Field(default=None, max_length=15)
    limit: int = Field(default=13, ge=1, le=50)
    offset: int = Field(default=0, ge=0, le=1000)

    @field_validator("text")
    @classmethod
    def strip_text(cls, v: str) -> str:
        return v.strip()

    @model_validator(mode="after")
    def require_text_or_seeds(self) -> "RecommendRequest":
        has_seeds = bool([s for s in (self.seed_titles or []) if s and s.strip()])
        if not self.text and not has_seeds:
            raise ValueError("Provide either non-empty text or at least one seed title")
        return self


class RefilterRequest(BaseModel):
    intent_id: str = Field(..., min_length=1, max_length=64)
    filters: FiltersIn = Field(default_factory=FiltersIn)
    limit: int = Field(default=13, ge=1, le=50)
    offset: int = Field(default=0, ge=0, le=1000)


class FeedbackRequest(BaseModel):
    intent_id: str = Field(..., min_length=1, max_length=64)
    series_id: int = Field(..., ge=1)
    vote: Literal[1, -1]
    note: Optional[str] = Field(default=None, max_length=200)

    @field_validator("note")
    @classmethod
    def normalize_note(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        stripped = v.strip()
        return stripped if stripped else None


class IntentOut(BaseModel):
    must: list[str]
    boosts: list[str]
    excluded: list[str] = Field(default_factory=list)
    keywords: list[str]
    similar_to: list[str]
    format: Optional[str] = None
    readable_only: bool


class SeriesResultOut(BaseModel):
    id: int
    title: str
    type: Literal["manga", "manhwa", "manhua"]
    year: Optional[int] = None
    status: Optional[str] = None
    rating: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    cover: Optional[str] = None
    synopsis: str = Field(..., max_length=300)
    tags: list[str] = Field(..., max_length=6)
    matched_tags: list[str]
    content_rating: Literal["safe", "suggestive", "erotica"]
    readable: bool
    format: Literal["oneshot", "short_series", "series", "unknown"]


class LatencyMsOut(BaseModel):
    llm: int
    db: int


class RecommendResponse(BaseModel):
    intent_id: str
    intent: IntentOut
    results: list[SeriesResultOut]
    total: int
    latency_ms: LatencyMsOut
    degraded: bool
    not_found_titles: list[str]
    skipped_titles: list[str]


class FeedbackResponse(BaseModel):
    ok: bool
    id: int


class ShareCreateRequest(BaseModel):
    intent_id: str = Field(..., min_length=1, max_length=64)
    filters: FiltersIn = Field(default_factory=FiltersIn)
    limit: int = Field(default=13, ge=1, le=50)
    offset: int = Field(default=0, ge=0, le=1000)


class ShareCreateResponse(BaseModel):
    id: str
    created_at: str
    expires_at: str


class ShareSnapshotOut(BaseModel):
    id: str
    prompt: str
    filters: FiltersIn
    intent: IntentOut
    results: list[SeriesResultOut]
    total: int
    degraded: bool
    not_found_titles: list[str]
    skipped_titles: list[str]
    can_explore: bool = False
    created_at: str
    expires_at: str


class ShareExploreRequest(BaseModel):
    filters: FiltersIn = Field(default_factory=FiltersIn)
    limit: int = Field(default=13, ge=1, le=50)
    offset: int = Field(default=0, ge=0, le=1000)


class ShareExploreResponse(BaseModel):
    intent: IntentOut
    results: list[SeriesResultOut]
    total: int
    latency_ms: LatencyMsOut
    degraded: bool
    not_found_titles: list[str]
    skipped_titles: list[str]


class CommentCreateRequest(BaseModel):
    author_name: str = Field(..., min_length=1, max_length=40)
    flair: str = Field(..., min_length=1, max_length=40)
    body: str = Field(default="", max_length=400)
    gif_url: Optional[str] = Field(default=None, max_length=300)
    reply_to_id: Optional[str] = Field(default=None, max_length=32)
    reply_to_author: Optional[str] = Field(default=None, max_length=40)
    reply_to_snippet: Optional[str] = Field(default=None, max_length=90)

    @field_validator("author_name", "flair")
    @classmethod
    def clean_label(cls, v: str) -> str:
        cleaned = re.sub(r"\s+", " ", v).strip()
        if not cleaned:
            raise ValueError("Value must not be empty")
        return cleaned

    @field_validator("body")
    @classmethod
    def clean_body(cls, v: str) -> str:
        return re.sub(r"\n{3,}", "\n\n", (v or "").strip())

    @field_validator("gif_url")
    @classmethod
    def check_gif_url(cls, v: Optional[str]) -> Optional[str]:
        return _validate_gif_url(v)

    @field_validator("reply_to_id", "reply_to_author", "reply_to_snippet")
    @classmethod
    def clean_optional_reply(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = re.sub(r"\s+", " ", v).strip()
        return cleaned or None

    @model_validator(mode="after")
    def require_body_or_gif(self) -> "CommentCreateRequest":
        if not self.gif_url and len(self.body) < 2:
            raise ValueError("Comment must be at least 2 characters or include a GIF")
        return self


class CommentOut(BaseModel):
    id: str
    author_name: str
    flair: str
    body: str
    gif_url: Optional[str] = None
    reply_to_id: Optional[str] = None
    reply_to_author: Optional[str] = None
    reply_to_snippet: Optional[str] = None
    created_at: str


class CommentsListResponse(BaseModel):
    comments: list[CommentOut]
    total: int


class UpdateCreateRequest(BaseModel):
    tag: Literal["Added", "Improved", "Fixed", "Catalog", "Note"] = "Added"
    title: str = Field(..., min_length=2, max_length=90)
    body: str = Field(..., min_length=4, max_length=600)

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: str) -> str:
        cleaned = re.sub(r"\s+", " ", v).strip()
        if len(cleaned) < 2:
            raise ValueError("Title must be at least 2 characters")
        return cleaned

    @field_validator("body")
    @classmethod
    def clean_update_body(cls, v: str) -> str:
        cleaned = re.sub(r"\n{3,}", "\n\n", v.strip())
        if len(cleaned) < 4:
            raise ValueError("Body must be at least 4 characters")
        return cleaned


class UpdateOut(BaseModel):
    id: str
    tag: str
    title: str
    body: str
    created_at: str


class UpdatesListResponse(BaseModel):
    updates: list[UpdateOut]
    total: int


class GifItemOut(BaseModel):
    id: str
    url: str
    preview_url: str
    title: str


class GifSearchResponse(BaseModel):
    enabled: bool
    provider: Optional[str] = None
    results: list[GifItemOut]


_LINK_SPAM_RE = re.compile(r"(?:https?://|www\.)", re.IGNORECASE)


def _hash_voter_id(voter_id: Optional[str]) -> Optional[str]:
    cleaned = (voter_id or "").strip()
    if not cleaned:
        return None
    return hashlib.sha256(cleaned.encode("utf-8")).hexdigest()[:32]


class RequestCreateRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=90)
    category: Literal["Bug", "Feature", "Rec Quality"] = "Feature"
    description: str = Field(default="", max_length=500)
    author_name: str = Field(..., min_length=1, max_length=40)
    flair: str = Field(..., min_length=1, max_length=40)
    voter_id: Optional[str] = Field(default=None, min_length=8, max_length=64)
    context_prompt: Optional[str] = Field(default=None, max_length=200)
    context_intent_id: Optional[str] = Field(default=None, max_length=64)

    @field_validator("title")
    @classmethod
    def clean_req_title(cls, v: str) -> str:
        cleaned = re.sub(r"\s+", " ", v).strip()
        if len(cleaned) < 3:
            raise ValueError("Title must be at least 3 characters")
        if _LINK_SPAM_RE.search(cleaned):
            raise ValueError("Links are not allowed in request titles")
        return cleaned

    @field_validator("description")
    @classmethod
    def clean_req_desc(cls, v: str) -> str:
        cleaned = re.sub(r"\n{3,}", "\n\n", (v or "").strip())
        if _LINK_SPAM_RE.search(cleaned):
            raise ValueError("Links are not allowed in request descriptions")
        return cleaned

    @field_validator("author_name", "flair")
    @classmethod
    def clean_req_author(cls, v: str) -> str:
        cleaned = re.sub(r"\s+", " ", v).strip()
        if not cleaned:
            raise ValueError("Value must not be empty")
        return cleaned

    @field_validator("context_prompt", "context_intent_id")
    @classmethod
    def clean_req_context(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = re.sub(r"\s+", " ", v).strip()
        return cleaned or None


class RequestOut(BaseModel):
    id: str
    title: str
    category: str
    description: str
    status: str
    upvotes_count: int
    author_name: str
    flair: str
    context_prompt: Optional[str] = None
    context_intent_id: Optional[str] = None
    created_at: str
    voted: bool = False


class RequestsListResponse(BaseModel):
    requests: list[RequestOut]
    total: int


class RequestVoteIn(BaseModel):
    voter_id: str = Field(..., min_length=8, max_length=64)


class RequestVoteOut(BaseModel):
    id: str
    upvotes_count: int
    voted: bool


class RequestStatusIn(BaseModel):
    status: Literal["Open", "Planned", "In Progress", "Shipped"]


class HealthResponse(BaseModel):
    ok: bool
    db_records: int
    taxonomy_tags: int
    cache_size: int


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorDetail


# ---------- App & Middleware Setup ----------
def _parse_cors_origins() -> list[str]:
    raw = os.environ.get("CORS_ORIGINS", "*")
    origins = [o.strip() for o in raw.split(",") if o.strip()]
    return origins or ["*"]


def create_app() -> FastAPI:
    application = FastAPI(
        title="Serious Recommender API",
        version="0.5.0",
        responses={
            400: {"model": ErrorResponse},
            404: {"model": ErrorResponse},
            422: {"model": ErrorResponse},
            429: {"model": ErrorResponse},
            500: {"model": ErrorResponse},
        },
    )

    origins = _parse_cors_origins()
    application.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=("*" not in origins),
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Retry-After"],
    )

    @application.exception_handler(APIError)
    async def api_error_handler(_request: Request, exc: APIError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": exc.code, "message": exc.message}},
            headers=exc.headers,
        )

    @application.exception_handler(DatabaseBusyError)
    async def db_busy_handler(_request: Request, exc: DatabaseBusyError) -> JSONResponse:
        return JSONResponse(
            status_code=503,
            content={"error": {"code": "SERVICE_BUSY", "message": str(exc)}},
            headers={"Retry-After": "2"},
        )

    @application.exception_handler(DatabaseTimeoutError)
    async def db_timeout_handler(_request: Request, exc: DatabaseTimeoutError) -> JSONResponse:
        return JSONResponse(
            status_code=503,
            content={"error": {"code": "QUERY_TIMEOUT", "message": str(exc)}},
            headers={"Retry-After": "3"},
        )

    @application.exception_handler(RequestValidationError)
    async def validation_error_handler(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        parts = []
        for err in exc.errors():
            loc = ".".join(str(x) for x in err.get("loc", []))
            msg = err.get("msg", "Invalid input")
            parts.append(f"{loc}: {msg}" if loc else msg)
        return JSONResponse(
            status_code=422,
            content={"error": {"code": "VALIDATION_ERROR", "message": "; ".join(parts)}},
        )

    @application.exception_handler(StarletteHTTPException)
    async def http_error_handler(
        _request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": f"HTTP_{exc.status_code}", "message": str(exc.detail)}},
        )

    @application.exception_handler(Exception)
    async def unhandled_error_handler(_request: Request, _exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=500,
            content={"error": {"code": "INTERNAL_ERROR", "message": "Internal server error"}},
        )

    def _client_ip(request: Request) -> str:
        if os.environ.get("TRUST_PROXY", "").lower() in ("1", "true", "yes"):
            xff = request.headers.get("x-forwarded-for")
            if xff:
                return xff.split(",")[0].strip()
        return request.client.host if request.client else "unknown"

    def enforce_rate_limit(request: Request) -> None:
        ip = _client_ip(request)
        allowed, retry_after = rate_limiter.check(ip)
        if not allowed:
            raise APIError(
                status_code=429,
                code="RATE_LIMITED",
                message=f"Per-IP request limit exceeded. Please try again in {retry_after}s.",
                headers={"Retry-After": str(retry_after)},
            )

    def enforce_comment_rate_limit(request: Request) -> None:
        ip = _client_ip(request)
        allowed, retry_after = comment_rate_limiter.check(ip)
        if not allowed:
            raise APIError(
                status_code=429,
                code="RATE_LIMITED",
                message=f"Too many comments posted too quickly. Please wait {retry_after}s and try again.",
                headers={"Retry-After": str(retry_after)},
            )

    def enforce_share_rate_limit(request: Request) -> None:
        ip = _client_ip(request)
        allowed, retry_after = share_rate_limiter.check(ip)
        if not allowed:
            raise APIError(
                status_code=429,
                code="RATE_LIMITED",
                message=f"Too many share links created too quickly. Please wait {retry_after}s and try again.",
                headers={"Retry-After": str(retry_after)},
            )

    def require_admin_key(request: Request) -> None:
        ip = _client_ip(request)
        allowed, retry_after = admin_rate_limiter.check(ip)
        if not allowed:
            raise APIError(
                status_code=429,
                code="RATE_LIMITED",
                message=f"Too many admin attempts. Please wait {retry_after}s.",
                headers={"Retry-After": str(retry_after)},
            )
        expected = os.environ.get("ADMIN_KEY", "").strip()
        if not expected:
            raise APIError(
                status_code=503,
                code="ADMIN_DISABLED",
                message="Creator updates posting is not configured on this server.",
            )
        provided = request.headers.get("x-admin-key", "").strip()
        if not provided or not hmac.compare_digest(provided, expected):
            raise APIError(
                status_code=403,
                code="FORBIDDEN",
                message="Invalid creator key.",
            )

    @application.post(
        "/recommend",
        response_model=RecommendResponse,
        dependencies=[Depends(enforce_rate_limit)],
    )
    def post_recommend(body: RecommendRequest) -> RecommendResponse:
        payload = router.recommend(
            text=body.text,
            filters=body.filters.model_dump(),
            seed_titles=body.seed_titles,
            limit=body.limit,
            offset=body.offset,
            store=state_store,
            db=catalog_db,
        )
        return RecommendResponse(**payload)

    @application.post(
        "/refilter",
        response_model=RecommendResponse,
        dependencies=[Depends(enforce_rate_limit)],
    )
    def post_refilter(body: RefilterRequest) -> RecommendResponse:
        payload = router.refilter(
            intent_id=body.intent_id,
            filters=body.filters.model_dump(),
            limit=body.limit,
            offset=body.offset,
            store=state_store,
            db=catalog_db,
        )
        if payload is None:
            raise APIError(
                status_code=404,
                code="INTENT_NOT_FOUND",
                message=f"Unknown intent_id: {body.intent_id}",
            )
        return RecommendResponse(**payload)

    @application.post(
        "/share",
        response_model=ShareCreateResponse,
        status_code=201,
        dependencies=[Depends(enforce_share_rate_limit)],
    )
    def post_share(body: ShareCreateRequest) -> ShareCreateResponse:
        session = state_store.get_session(body.intent_id)
        if session is None:
            raise APIError(
                status_code=404,
                code="INTENT_NOT_FOUND",
                message=f"Unknown intent_id: {body.intent_id}",
            )
        clean_filters = body.filters.model_dump()
        payload = router.refilter(
            intent_id=body.intent_id,
            filters=clean_filters,
            limit=body.limit,
            offset=body.offset,
            store=state_store,
            db=catalog_db,
        )
        if payload is None:
            raise APIError(
                status_code=404,
                code="INTENT_NOT_FOUND",
                message=f"Unknown intent_id: {body.intent_id}",
            )
        saved = snapshot_store.create_snapshot(
            intent_id=body.intent_id,
            prompt=session["norm_text"],
            filters=clean_filters,
            payload=payload,
            limit=body.limit,
            offset=body.offset,
            base_intent=session["base_intent"],
            seed_titles=session["seed_titles"],
        )
        return ShareCreateResponse(
            id=saved["id"],
            created_at=saved["created_at"],
            expires_at=saved["expires_at"],
        )

    @application.get(
        "/share/{snapshot_id}",
        response_model=ShareSnapshotOut,
        dependencies=[Depends(enforce_rate_limit)],
    )
    def get_share_snapshot(snapshot_id: str) -> ShareSnapshotOut:
        if not re.fullmatch(r"[a-f0-9]{12,32}", snapshot_id):
            raise APIError(
                status_code=404,
                code="SNAPSHOT_NOT_FOUND",
                message="Snapshot not found or expired.",
            )
        snap = snapshot_store.get_snapshot(snapshot_id)
        if snap is None:
            raise APIError(
                status_code=404,
                code="SNAPSHOT_NOT_FOUND",
                message="Snapshot not found or expired.",
            )
        return ShareSnapshotOut(
            id=snap["id"],
            prompt=snap["prompt"],
            filters=snap["filters"],
            intent=snap["intent"],
            results=snap["results"],
            total=snap["total"],
            degraded=snap["degraded"],
            not_found_titles=snap["not_found_titles"],
            skipped_titles=snap["skipped_titles"],
            can_explore=bool(snap.get("base_intent")),
            created_at=snap["created_at"],
            expires_at=snap["expires_at"],
        )

    @application.post(
        "/share/{snapshot_id}/explore",
        response_model=ShareExploreResponse,
        dependencies=[Depends(enforce_rate_limit)],
    )
    def post_share_explore(
        snapshot_id: str,
        body: ShareExploreRequest,
    ) -> ShareExploreResponse:
        if not re.fullmatch(r"[a-f0-9]{12,32}", snapshot_id):
            raise APIError(
                status_code=404,
                code="SNAPSHOT_NOT_FOUND",
                message="Snapshot not found or expired.",
            )
        snap = snapshot_store.get_snapshot(snapshot_id)
        if snap is None:
            raise APIError(
                status_code=404,
                code="SNAPSHOT_NOT_FOUND",
                message="Snapshot not found or expired.",
            )
        base_intent = snap.get("base_intent")
        if not isinstance(base_intent, dict) or not base_intent:
            raise APIError(
                status_code=409,
                code="SNAPSHOT_EXPLORE_UNAVAILABLE",
                message="Live filter switching is not available for this snapshot.",
            )
        payload = router.run_from_intent(
            intent_id=f"snap-{snapshot_id}",
            base_intent=base_intent,
            user_text=snap["prompt"],
            filters=body.filters.model_dump(),
            seed_titles=snap.get("seed_titles") or [],
            degraded=bool(snap.get("degraded", False)),
            limit=body.limit,
            offset=body.offset,
            db=catalog_db,
        )
        return ShareExploreResponse(
            intent=payload["intent"],
            results=payload["results"],
            total=payload["total"],
            latency_ms=payload["latency_ms"],
            degraded=payload["degraded"],
            not_found_titles=payload["not_found_titles"],
            skipped_titles=payload["skipped_titles"],
        )

    @application.post(
        "/feedback",
        response_model=FeedbackResponse,
        dependencies=[Depends(enforce_rate_limit)],
    )
    def post_feedback(body: FeedbackRequest) -> FeedbackResponse:
        row_id = state_store.append_feedback(
            intent_id=body.intent_id,
            series_id=body.series_id,
            vote=body.vote,
            note=body.note,
        )
        return FeedbackResponse(ok=True, id=row_id)

    @application.get(
        "/comments",
        response_model=CommentsListResponse,
        dependencies=[Depends(enforce_rate_limit)],
    )
    def get_comments(limit: int = Query(default=50, ge=1, le=100)) -> CommentsListResponse:
        rows = comment_store.list_comments(limit=limit)
        items = [CommentOut(**row) for row in rows]
        return CommentsListResponse(comments=items, total=len(items))

    @application.post(
        "/comments",
        response_model=CommentOut,
        status_code=201,
        dependencies=[Depends(enforce_comment_rate_limit)],
    )
    def post_comment(body: CommentCreateRequest) -> CommentOut:
        created = comment_store.create_comment(
            author_name=body.author_name,
            flair=body.flair,
            body=body.body,
            gif_url=body.gif_url,
            reply_to_id=body.reply_to_id,
            reply_to_author=body.reply_to_author,
            reply_to_snippet=body.reply_to_snippet,
        )
        return CommentOut(**created)

    @application.get(
        "/updates",
        response_model=UpdatesListResponse,
        dependencies=[Depends(enforce_rate_limit)],
    )
    def get_updates(limit: int = Query(default=30, ge=1, le=100)) -> UpdatesListResponse:
        rows = update_store.list_updates(limit=limit)
        items = [UpdateOut(**row) for row in rows]
        return UpdatesListResponse(updates=items, total=len(items))

    @application.post(
        "/updates",
        response_model=UpdateOut,
        status_code=201,
        dependencies=[Depends(require_admin_key)],
    )
    def post_update(body: UpdateCreateRequest) -> UpdateOut:
        created = update_store.create_update(
            tag=body.tag,
            title=body.title,
            body=body.body,
        )
        return UpdateOut(**created)

    @application.delete(
        "/updates/{update_id}",
        dependencies=[Depends(require_admin_key)],
    )
    def delete_update(update_id: str) -> dict[str, bool]:
        ok = update_store.delete_update(update_id)
        if not ok:
            raise APIError(
                status_code=404,
                code="UPDATE_NOT_FOUND",
                message="Update entry not found.",
            )
        return {"ok": True}

    @application.get(
        "/gifs/search",
        response_model=GifSearchResponse,
        dependencies=[Depends(enforce_rate_limit)],
    )
    def search_gifs(
        q: str = Query(default="", max_length=60),
        limit: int = Query(default=12, ge=1, le=20),
    ) -> GifSearchResponse:
        payload = _search_gifs_provider(q, limit)
        return GifSearchResponse(**payload)

    @application.get(
        "/requests",
        response_model=RequestsListResponse,
        dependencies=[Depends(enforce_rate_limit)],
    )
    def get_requests(
        sort: Literal["top", "new"] = "top",
        limit: int = Query(default=50, ge=1, le=100),
        voter_id: Optional[str] = Query(default=None, max_length=64),
    ) -> RequestsListResponse:
        rows = request_store.list_requests(
            sort=sort,
            limit=limit,
            voter_hash=_hash_voter_id(voter_id),
        )
        items = [RequestOut(**row) for row in rows]
        return RequestsListResponse(requests=items, total=len(items))

    @application.post(
        "/requests",
        response_model=RequestOut,
        status_code=201,
        dependencies=[Depends(enforce_comment_rate_limit)],
    )
    def post_request(body: RequestCreateRequest) -> RequestOut:
        created = request_store.create_request(
            title=body.title,
            category=body.category,
            description=body.description,
            author_name=body.author_name,
            flair=body.flair,
            voter_hash=_hash_voter_id(body.voter_id),
            context_prompt=body.context_prompt,
            context_intent_id=body.context_intent_id,
        )
        return RequestOut(**created)

    @application.post(
        "/requests/{request_id}/vote",
        response_model=RequestVoteOut,
        dependencies=[Depends(enforce_rate_limit)],
    )
    def toggle_request_vote(request_id: str, body: RequestVoteIn) -> RequestVoteOut:
        voter_hash = _hash_voter_id(body.voter_id)
        assert voter_hash is not None
        res = request_store.toggle_vote(request_id=request_id, voter_hash=voter_hash)
        if res is None:
            raise APIError(
                status_code=404,
                code="REQUEST_NOT_FOUND",
                message="Request entry not found.",
            )
        return RequestVoteOut(**res)

    @application.patch(
        "/requests/{request_id}/status",
        response_model=RequestOut,
        dependencies=[Depends(require_admin_key)],
    )
    def patch_request_status(request_id: str, body: RequestStatusIn) -> RequestOut:
        updated = request_store.update_status(request_id=request_id, status=body.status)
        if updated is None:
            raise APIError(
                status_code=404,
                code="REQUEST_NOT_FOUND",
                message="Request entry not found.",
            )
        return RequestOut(**updated)

    @application.delete(
        "/requests/{request_id}",
        dependencies=[Depends(require_admin_key)],
    )
    def delete_request(request_id: str) -> dict[str, bool]:
        ok = request_store.delete_request(request_id)
        if not ok:
            raise APIError(
                status_code=404,
                code="REQUEST_NOT_FOUND",
                message="Request entry not found.",
            )
        return {"ok": True}

    @application.get("/health", response_model=HealthResponse)
    def get_health() -> JSONResponse:
        try:
            db_records = catalog_db.get_record_count()
            cache_size = state_store.get_cache_size()
            ok = True
            status_code = 200
        except Exception:
            db_records = 0
            cache_size = 0
            ok = False
            status_code = 503
        return JSONResponse(
            status_code=status_code,
            content={
                "ok": ok,
                "db_records": db_records,
                "taxonomy_tags": len(router.SLUGS),
                "cache_size": cache_size,
            },
        )

    return application


app = create_app()
