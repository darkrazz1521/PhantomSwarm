"""FastAPI application entry point for PhantomSwarm."""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any, Literal

from bson import ObjectId
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response, status
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel

from app.agents.base import get_hunting_preferences, update_hunting_preferences
from app.auth import (
    create_access_token,
    verify_access_token,
    verify_admin_credentials,
)
from app.config import Settings, get_settings
from app.db import close_db, connect_db, get_db, ping_db
from app.orchestrator import (
    SQUAD_ORDER,
    VALID_AGENT_NAMES,
    SwarmLiveTracker,
    SwarmOrchestrator,
    get_disabled_agents,
    get_registered_agents,
)


def _configure_logging(level_name: str) -> None:
    level = getattr(logging, level_name.upper(), logging.INFO)
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manage MongoDB lifecycle and shared runtime locks."""
    settings = get_settings()
    _configure_logging(settings.LOG_LEVEL)

    app.state.tick_lock = asyncio.Lock()
    app.state.live_tracker = SwarmLiveTracker()
    app.state.tick_task = None
    owns_db = getattr(app.state, "db", None) is None
    if owns_db:
        app.state.db = await connect_db(settings)

    try:
        yield
    finally:
        tick_task: asyncio.Task | None = getattr(app.state, "tick_task", None)
        if tick_task is not None and not tick_task.done():
            tick_task.cancel()
            try:
                await tick_task
            except asyncio.CancelledError:
                pass
        if owns_db:
            await close_db()
            app.state.db = None


app = FastAPI(
    title="PhantomSwarm",
    description="Passive Bug Bounty OSINT, Surface Intel, Advisory & Reporting Backend",
    version="0.3.0",
    lifespan=lifespan,
)

_startup_settings = get_settings()
_cors_origins = [
    origin.strip()
    for origin in _startup_settings.CORS_ORIGINS.split(",")
    if origin.strip()
] or ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=("*" not in _cors_origins),
    allow_methods=["*"],
    allow_headers=["*"],
)


class LoginRequest(BaseModel):
    username: str
    password: str


class ReportStatusUpdate(BaseModel):
    status: Literal["draft", "reviewed", "submitted"]


class FindingStatusUpdate(BaseModel):
    status: Literal["triaged", "dismissed", "verified"]


class AgentToggleUpdate(BaseModel):
    enabled: bool


class HuntingPreferencesUpdate(BaseModel):
    bounty_only_mode: bool | None = None
    enable_low_value_header_findings: bool | None = None
    enable_deep_recon_probes: bool | None = None


def get_database(request: Request) -> Any:
    """Resolve the active database instance from app state or db module."""
    db = getattr(request.app.state, "db", None)
    if db is not None:
        return db
    return get_db()


def get_runtime_settings() -> Settings:
    """Dependency wrapper for runtime settings (easily overridable in tests)."""
    return get_settings()


def _extract_bearer_token(authorization: str | None) -> str | None:
    if not authorization or not isinstance(authorization, str):
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    return token or None


def verify_bearer_token(
    authorization: str | None = Header(default=None, alias="Authorization"),
    settings: Settings = Depends(get_runtime_settings),
) -> str:
    """Validate Authorization: Bearer <jwt> for dashboard routes."""
    if not settings.CRON_SECRET:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="CRON_SECRET is not configured",
        )

    token = _extract_bearer_token(authorization)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        payload = verify_access_token(token, settings.CRON_SECRET)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired token: {exc}",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    return str(payload["sub"])


def verify_tick_auth(
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_cron_secret: str | None = Header(default=None, alias="X-Cron-Secret"),
    settings: Settings = Depends(get_runtime_settings),
) -> str:
    """Allow POST /api/tick via either dashboard Bearer JWT or GitHub Actions X-Cron-Secret."""
    if not settings.CRON_SECRET:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="CRON_SECRET is not configured",
        )

    token = _extract_bearer_token(authorization)
    if token:
        try:
            payload = verify_access_token(token, settings.CRON_SECRET)
            return f"bearer:{payload['sub']}"
        except ValueError:
            pass

    if x_cron_secret and hmac.compare_digest(x_cron_secret, settings.CRON_SECRET):
        return "cron"

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Valid Bearer token or X-Cron-Secret header required",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _serialize_doc(doc: dict[str, Any]) -> dict[str, Any]:
    serialized = dict(doc)
    raw_id = serialized.pop("_id", None)
    if raw_id is not None:
        serialized["id"] = str(raw_id)
    return serialized


def _id_filter(raw_id: str) -> dict[str, Any]:
    if ObjectId.is_valid(raw_id):
        return {"_id": ObjectId(raw_id)}
    return {"_id": raw_id}


def _report_filter(report_id: str) -> dict[str, Any]:
    return {"$or": [_id_filter(report_id), {"finding_id": report_id}]}


async def _check_db_health(db: Any) -> tuple[bool, str | None]:
    try:
        is_up = await ping_db(db)
        return bool(is_up), None
    except Exception as exc:
        return False, str(exc)


@app.get("/api/health")
async def health_check_get(db: Any = Depends(get_database)) -> JSONResponse:
    """Report application and MongoDB connection health."""
    is_up, detail = await _check_db_health(db)
    if is_up:
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={"status": "ok", "db": "connected"},
        )

    content: dict[str, str] = {"status": "error", "db": "disconnected"}
    if detail:
        content["detail"] = detail
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content=content,
    )


@app.head("/api/health")
async def health_check_head(db: Any = Depends(get_database)) -> Response:
    """Lightweight HEAD healthcheck for UptimeRobot and external monitors."""
    is_up, _ = await _check_db_health(db)
    return Response(
        status_code=status.HTTP_200_OK if is_up else status.HTTP_503_SERVICE_UNAVAILABLE
    )


@app.post("/api/auth/login")
async def login(
    body: LoginRequest,
    settings: Settings = Depends(get_runtime_settings),
) -> dict[str, str]:
    """Authenticate single-admin user and return a signed HS256 JWT."""
    if not settings.CRON_SECRET:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="CRON_SECRET is not configured",
        )

    if not verify_admin_credentials(body.username, body.password, settings):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )

    token = create_access_token(
        username=settings.ADMIN_USERNAME,
        secret=settings.CRON_SECRET,
        expire_hours=settings.JWT_EXPIRE_HOURS,
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "username": settings.ADMIN_USERNAME,
    }


def _get_live_tracker(request: Request) -> SwarmLiveTracker:
    tracker = getattr(request.app.state, "live_tracker", None)
    if tracker is None:
        tracker = SwarmLiveTracker()
        request.app.state.live_tracker = tracker
    return tracker


def _get_tick_lock(request: Request) -> asyncio.Lock:
    tick_lock = getattr(request.app.state, "tick_lock", None)
    if tick_lock is None:
        tick_lock = asyncio.Lock()
        request.app.state.tick_lock = tick_lock
    return tick_lock


async def _run_background_tick(
    app_state: Any,
    tick_lock: asyncio.Lock,
    tracker: SwarmLiveTracker,
    db: Any,
    settings: Settings,
    http_client: Any,
    run_id: str,
) -> None:
    try:
        orchestrator = SwarmOrchestrator(
            db=db,
            settings=settings,
            http_client=http_client,
            tracker=tracker,
            run_id=run_id,
        )
        await orchestrator.run()
    except asyncio.CancelledError:
        raise
    except Exception:
        logging.getLogger(__name__).exception("Background tick run '%s' failed", run_id)
    finally:
        if tick_lock.locked():
            tick_lock.release()
        if getattr(app_state, "tick_task", None) is asyncio.current_task():
            app_state.tick_task = None


@app.post("/api/tick", dependencies=[Depends(verify_tick_auth)])
async def trigger_tick(
    request: Request,
    db: Any = Depends(get_database),
    settings: Settings = Depends(get_runtime_settings),
) -> JSONResponse:
    """Trigger one sequential Squad 1 -> 2 -> 3 -> 4 pass."""
    tick_lock = _get_tick_lock(request)
    tracker = _get_live_tracker(request)

    if tick_lock.locked():
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={"status": "busy", "detail": "A swarm tick is already in progress"},
        )

    async with tick_lock:
        http_client = getattr(request.app.state, "http_client", None)
        run_id = f"run-{uuid.uuid4().hex[:12]}"
        orchestrator = SwarmOrchestrator(
            db=db,
            settings=settings,
            http_client=http_client,
            tracker=tracker,
            run_id=run_id,
        )
        summary = await orchestrator.run()

    return JSONResponse(status_code=status.HTTP_200_OK, content=jsonable_encoder(summary))


@app.post("/api/tick/start", dependencies=[Depends(verify_bearer_token)])
async def start_tick_background(
    request: Request,
    db: Any = Depends(get_database),
    settings: Settings = Depends(get_runtime_settings),
) -> JSONResponse:
    """Launch a sequential swarm tick in a background asyncio task and return immediately."""
    tick_lock = _get_tick_lock(request)
    tracker = _get_live_tracker(request)

    if tick_lock.locked():
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={"status": "busy", "detail": "A swarm tick is already in progress"},
        )

    await tick_lock.acquire()
    run_id = f"run-{uuid.uuid4().hex[:12]}"
    try:
        await tracker.emit(
            "tick_started",
            {
                "run_id": run_id,
                "started_at": datetime.now(timezone.utc).isoformat(),
                "total_agents": len(VALID_AGENT_NAMES),
            },
            db=db,
        )
        http_client = getattr(request.app.state, "http_client", None)
        task = asyncio.create_task(
            _run_background_tick(
                app_state=request.app.state,
                tick_lock=tick_lock,
                tracker=tracker,
                db=db,
                settings=settings,
                http_client=http_client,
                run_id=run_id,
            )
        )
        request.app.state.tick_task = task
    except Exception:
        if tick_lock.locked():
            tick_lock.release()
        raise

    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content={"run_id": run_id, "status": "started"},
    )


@app.get("/api/tick/live", dependencies=[Depends(verify_bearer_token)])
async def get_live_tick_state(
    request: Request,
    db: Any = Depends(get_database),
) -> JSONResponse:
    """Return current live run telemetry and the most recent completed run trace."""
    tracker = _get_live_tracker(request)
    snapshot = await tracker.load_snapshot_with_fallback(db)
    return JSONResponse(status_code=status.HTTP_200_OK, content=jsonable_encoder(snapshot))


@app.get("/api/tick/stream", dependencies=[Depends(verify_bearer_token)])
async def stream_live_tick(
    request: Request,
    once: bool = Query(default=False),
    db: Any = Depends(get_database),
) -> StreamingResponse:
    """Stream real-time tick lifecycle and agent execution events via SSE."""
    tracker = _get_live_tracker(request)
    await tracker.load_snapshot_with_fallback(db)
    initial_snapshot, queue = tracker.subscribe()

    async def event_generator():
        try:
            yield f"event: snapshot\ndata: {json.dumps(jsonable_encoder(initial_snapshot))}\n\n"
            if once:
                return
            while True:
                if await request.is_disconnected():
                    break
                try:
                    frame = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield (
                        f"event: {frame['event']}\n"
                        f"data: {json.dumps(jsonable_encoder(frame['data']))}\n\n"
                    )
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            tracker.unsubscribe(queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/programs", dependencies=[Depends(verify_bearer_token)])
async def list_programs(
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=100),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    """Return paginated tracked bug bounty programs with domain counts."""
    skip = (page - 1) * limit
    total, raw_items = await asyncio.gather(
        db["programs"].count_documents({}),
        db["programs"]
        .find({}, {"in_scope_raw": 0, "out_of_scope_raw": 0})
        .sort([("updated_at", -1), ("program_id", 1)])
        .skip(skip)
        .limit(limit)
        .to_list(length=limit),
    )

    program_ids = [item.get("program_id") for item in raw_items if item.get("program_id")]
    scope_counts: dict[str, int] = {}
    if program_ids:
        async for scope_doc in db["scope_domains"].find(
            {"program_id": {"$in": program_ids}},
            {"_id": 0, "program_id": 1},
        ):
            pid = scope_doc.get("program_id")
            if pid:
                scope_counts[pid] = scope_counts.get(pid, 0) + 1

    items: list[dict[str, Any]] = []
    for item in raw_items:
        serialized = _serialize_doc(item)
        pid = serialized.get("program_id", "")
        in_scope_domains = serialized.get("in_scope_domains") or []
        serialized["domain_count"] = max(len(in_scope_domains), scope_counts.get(pid, 0))
        serialized["out_of_scope_count"] = len(serialized.get("out_of_scope_patterns") or [])
        items.append(serialized)

    return {
        "total": total,
        "page": page,
        "limit": limit,
        "items": items,
    }


@app.get("/api/assets", dependencies=[Depends(verify_bearer_token)])
async def list_assets(
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=100),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    """Return paginated discovered/inspected assets ordered newest-first."""
    skip = (page - 1) * limit
    total, raw_items = await asyncio.gather(
        db["assets"].count_documents({}),
        db["assets"]
        .find({}, {"body_excerpt": 0})
        .sort([("discovered_at", -1), ("updated_at", -1)])
        .skip(skip)
        .limit(limit)
        .to_list(length=limit),
    )

    return {
        "total": total,
        "page": page,
        "limit": limit,
        "items": [_serialize_doc(item) for item in raw_items],
    }


@app.get("/api/findings", dependencies=[Depends(verify_bearer_token)])
async def list_findings(
    status_filter: Literal["raw", "triaged", "dismissed", "verified"] | None = Query(
        default=None,
        alias="status",
    ),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=100),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    """Return paginated findings optionally filtered by triage status."""
    query: dict[str, Any] = {}
    if status_filter is not None:
        query["status"] = status_filter

    skip = (page - 1) * limit
    total, raw_items = await asyncio.gather(
        db["findings"].count_documents(query),
        db["findings"]
        .find(query)
        .sort([("created_at", -1)])
        .skip(skip)
        .limit(limit)
        .to_list(length=limit),
    )

    return {
        "total": total,
        "page": page,
        "limit": limit,
        "items": [_serialize_doc(item) for item in raw_items],
    }


@app.patch("/api/findings/{finding_id}", dependencies=[Depends(verify_bearer_token)])
async def update_finding_status(
    finding_id: str,
    body: FindingStatusUpdate,
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    """Update a finding's status (triaged | dismissed | verified)."""
    filt = _id_filter(finding_id)
    now = datetime.now(timezone.utc)
    res = await db["findings"].update_one(
        filt,
        {"$set": {"status": body.status, "updated_at": now}},
    )
    if getattr(res, "matched_count", 0) == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Finding not found")

    updated = await db["findings"].find(filt).limit(1).to_list(length=1)
    return _serialize_doc(updated[0])


@app.get("/api/reports", dependencies=[Depends(verify_bearer_token)])
async def list_reports(
    status_filter: Literal["draft", "reviewed", "submitted"] | None = Query(
        default=None,
        alias="status",
    ),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=100),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    """Return paginated Markdown vulnerability report drafts."""
    query: dict[str, Any] = {}
    if status_filter is not None:
        query["status"] = status_filter

    skip = (page - 1) * limit
    total, raw_items = await asyncio.gather(
        db["reports"].count_documents(query),
        db["reports"]
        .find(query)
        .sort([("created_at", -1)])
        .skip(skip)
        .limit(limit)
        .to_list(length=limit),
    )

    return {
        "total": total,
        "page": page,
        "limit": limit,
        "items": [_serialize_doc(item) for item in raw_items],
    }


@app.get("/api/reports/{report_id}", dependencies=[Depends(verify_bearer_token)])
async def get_report(
    report_id: str,
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    """Return a single report draft including its full Markdown content."""
    docs = await db["reports"].find(_report_filter(report_id)).limit(1).to_list(length=1)
    if not docs:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found")
    return _serialize_doc(docs[0])


@app.patch("/api/reports/{report_id}", dependencies=[Depends(verify_bearer_token)])
async def update_report_status(
    report_id: str,
    body: ReportStatusUpdate,
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    """Update a report's review status (draft | reviewed | submitted)."""
    filt = _report_filter(report_id)
    now = datetime.now(timezone.utc)
    res = await db["reports"].update_one(
        filt,
        {"$set": {"status": body.status, "updated_at": now}},
    )
    if getattr(res, "matched_count", 0) == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found")

    updated = await db["reports"].find(filt).limit(1).to_list(length=1)
    return _serialize_doc(updated[0])


@app.get("/api/agents", dependencies=[Depends(verify_bearer_token)])
async def list_agents(db: Any = Depends(get_database)) -> dict[str, Any]:
    """Return all 16 agents grouped by squad with enabled state and latest run metadata."""
    disabled_list, recent_logs = await asyncio.gather(
        get_disabled_agents(db),
        db["agent_logs"].find({}).sort([("timestamp", -1)]).limit(100).to_list(length=100),
    )
    disabled_set = set(disabled_list)

    latest_by_agent: dict[str, dict[str, Any]] = {}
    for entry in recent_logs:
        agent_name = entry.get("agent")
        if agent_name and agent_name not in latest_by_agent:
            latest_by_agent[agent_name] = entry

    squads: dict[str, list[dict[str, Any]]] = {squad: [] for squad in SQUAD_ORDER}
    registered = get_registered_agents()

    for spec in registered:
        name = spec["name"]
        squad = spec["squad"]
        last_log = latest_by_agent.get(name)
        squads[squad].append(
            {
                "name": name,
                "squad": squad,
                "enabled": name not in disabled_set,
                "last_status": last_log.get("status") if last_log else None,
                "last_summary": last_log.get("summary") if last_log else None,
                "last_duration_ms": last_log.get("duration_ms") if last_log else None,
                "last_run_at": last_log.get("timestamp") if last_log else None,
            }
        )

    total_agents = len(registered)
    return {
        "total_agents": total_agents,
        "active_agents": total_agents - len(disabled_set),
        "disabled_agents": sorted(disabled_set),
        "squads": squads,
    }


@app.patch("/api/agents/{agent_name}", dependencies=[Depends(verify_bearer_token)])
async def toggle_agent(
    agent_name: str,
    body: AgentToggleUpdate,
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    """Enable or disable a specific agent in swarm_state (_id='swarm_config')."""
    if agent_name not in VALID_AGENT_NAMES:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown agent")

    now = datetime.now(timezone.utc)
    if body.enabled:
        update_doc: dict[str, Any] = {
            "$pull": {"disabled_agents": agent_name},
            "$set": {"updated_at": now},
        }
    else:
        update_doc = {
            "$addToSet": {"disabled_agents": agent_name},
            "$set": {"updated_at": now},
        }

    await db["swarm_state"].update_one(
        {"_id": "swarm_config"},
        update_doc,
        upsert=True,
    )
    disabled_agents = await get_disabled_agents(db)

    return {
        "agent": agent_name,
        "enabled": body.enabled,
        "disabled_agents": disabled_agents,
    }


@app.get("/api/hunting-preferences", dependencies=[Depends(verify_bearer_token)])
async def read_hunting_preferences(
    db: Any = Depends(get_database),
    settings: Settings = Depends(get_runtime_settings),
) -> dict[str, bool]:
    """Return active runtime bug bounty prioritization and noise-control flags."""
    return await get_hunting_preferences(db, settings)


@app.patch("/api/hunting-preferences", dependencies=[Depends(verify_bearer_token)])
async def patch_hunting_preferences(
    body: HuntingPreferencesUpdate,
    db: Any = Depends(get_database),
    settings: Settings = Depends(get_runtime_settings),
) -> dict[str, bool]:
    """Update runtime hunting preferences in swarm_config (_id='hunting_preferences')."""
    if (
        body.bounty_only_mode is None
        and body.enable_low_value_header_findings is None
        and body.enable_deep_recon_probes is None
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide at least one hunting preference boolean",
        )
    return await update_hunting_preferences(
        db,
        settings,
        bounty_only_mode=body.bounty_only_mode,
        enable_low_value_header_findings=body.enable_low_value_header_findings,
        enable_deep_recon_probes=body.enable_deep_recon_probes,
    )


@app.get("/api/overview", dependencies=[Depends(verify_bearer_token)])
async def get_overview(db: Any = Depends(get_database)) -> dict[str, Any]:
    """Return high-level counts and the last 20 agent execution logs."""
    (
        programs_count,
        total_assets,
        new_assets,
        in_scope_domains_count,
        cves_count,
        raw_findings_count,
        triaged_findings_count,
        reports_count,
        disabled_agents,
        raw_logs,
        raw_surface_events,
    ) = await asyncio.gather(
        db["programs"].count_documents({}),
        db["assets"].count_documents({}),
        db["assets"].count_documents({"is_new": True}),
        db["scope_domains"].count_documents({}),
        db["cves"].count_documents({}),
        db["findings"].count_documents({"status": "raw"}),
        db["findings"].count_documents({"status": "triaged"}),
        db["reports"].count_documents({}),
        get_disabled_agents(db),
        db["agent_logs"].find({}).sort("timestamp", -1).limit(20).to_list(length=20),
        db["surface_events"].find({}).sort("created_at", -1).limit(10).to_list(length=10),
    )

    total_agents_count = len(VALID_AGENT_NAMES)
    active_agents_count = total_agents_count - len(set(disabled_agents))

    return {
        "programs_count": programs_count,
        "total_assets": total_assets,
        "new_assets": new_assets,
        "in_scope_domains_count": in_scope_domains_count,
        "cves_count": cves_count,
        "raw_findings_count": raw_findings_count,
        "triaged_findings_count": triaged_findings_count,
        "reports_count": reports_count,
        "active_agents_count": active_agents_count,
        "total_agents_count": total_agents_count,
        "agent_logs": [_serialize_doc(log) for log in raw_logs],
        "first_mover_events": [_serialize_doc(ev) for ev in raw_surface_events],
    }
