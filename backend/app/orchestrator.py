"""Sequential Squad 1 -> Squad 2 -> Squad 3 -> Squad 4 orchestrator + live tracker."""

from __future__ import annotations

import asyncio
import gc
import logging
import time
import uuid
from datetime import datetime, timezone
from typing import Any

import httpx

from app.agents.archive_url_collector import ArchiveUrlCollectorAgent
from app.agents.asset_deduplicator import AssetDeduplicatorAgent
from app.agents.base import BaseAgent
from app.agents.change_detector import ChangeDetectorAgent
from app.agents.cve_feed_watcher import CveFeedWatcherAgent
from app.agents.false_positive_killer import FalsePositiveKillerAgent
from app.agents.http_metadata_reader import HttpMetadataReaderAgent
from app.agents.program_watcher import ProgramWatcherAgent
from app.agents.remediation_advisor import RemediationAdvisorAgent
from app.agents.report_formatter import ReportFormatterAgent
from app.agents.scope_parser import ScopeParserAgent
from app.agents.security_posture_auditor import SecurityPostureAuditorAgent
from app.agents.severity_estimator import SeverityEstimatorAgent
from app.agents.subdomain_collector import SubdomainCollectorAgent
from app.agents.tech_cve_matcher import TechCveMatcherAgent
from app.agents.tech_fingerprinter import TechFingerprinterAgent
from app.agents.telegram_dispatcher import TelegramDispatcherAgent
from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

SWARM_CONFIG_ID = "swarm_config"
LIVE_RUN_DOC_ID = "live_run"
SQUAD_ORDER: tuple[str, ...] = ("squad_1", "squad_2", "squad_3", "squad_4")

AGENT_REGISTRY: tuple[tuple[type[BaseAgent], bool], ...] = (
    # Squad 1: Passive OSINT
    (ProgramWatcherAgent, True),
    (ScopeParserAgent, False),
    (SubdomainCollectorAgent, True),
    (AssetDeduplicatorAgent, False),
    # Squad 2: Surface Intel
    (HttpMetadataReaderAgent, True),
    (TechFingerprinterAgent, False),
    (ArchiveUrlCollectorAgent, True),
    (ChangeDetectorAgent, False),
    # Squad 3: Advisory & Triage
    (CveFeedWatcherAgent, True),
    (TechCveMatcherAgent, False),
    (SecurityPostureAuditorAgent, False),
    (FalsePositiveKillerAgent, True),
    # Squad 4: Reporting & Alerts
    (SeverityEstimatorAgent, False),
    (RemediationAdvisorAgent, True),
    (ReportFormatterAgent, False),
    (TelegramDispatcherAgent, True),
)

VALID_AGENT_NAMES: frozenset[str] = frozenset(cls.name for cls, _ in AGENT_REGISTRY)


def get_registered_agents() -> list[dict[str, str]]:
    """Return ordered metadata for all 16 registered agents."""
    return [{"name": cls.name, "squad": cls.squad} for cls, _ in AGENT_REGISTRY]


def extract_metric_label(
    agent_name: str,
    status: str | None,
    details: dict[str, Any] | None,
) -> str:
    """Derive a compact human-readable telemetry label from real agent result details."""
    if status == "skipped":
        return "skipped"
    if status == "error":
        return "error"

    d = details if isinstance(details, dict) else {}

    if agent_name == "program_watcher":
        inserted = int(d.get("programs_inserted") or 0)
        selected = int(d.get("programs_selected") or 0)
        return f"+{inserted} programs" if inserted > 0 else f"{selected} synced"

    if agent_name == "scope_parser":
        return f"+{int(d.get('domains_extracted') or 0)} domains"

    if agent_name == "subdomain_collector":
        return f"+{int(d.get('subdomains_discovered') or 0)} subdomains"

    if agent_name == "asset_deduplicator":
        return f"+{int(d.get('new_assets_inserted') or 0)} new assets"

    if agent_name == "http_metadata_reader":
        return f"{int(d.get('assets_probed') or 0)} probed"

    if agent_name == "tech_fingerprinter":
        matched = int(d.get("assets_with_tech") or 0)
        total = int(d.get("assets_fingerprinted") or 0)
        return f"{matched}/{total} fingerprinted"

    if agent_name == "archive_url_collector":
        return f"+{int(d.get('total_archived_urls') or 0)} URLs"

    if agent_name == "change_detector":
        changed = int(d.get("assets_changed") or 0)
        checked = int(d.get("assets_checked") or 0)
        return f"{changed} drift" if changed > 0 else f"{checked} checked"

    if agent_name == "cve_feed_watcher":
        if d.get("skipped"):
            return "cooldown"
        return f"+{int(d.get('cves_upserted') or 0)} CVEs"

    if agent_name in {"tech_cve_matcher", "security_posture_auditor"}:
        return f"{int(d.get('findings_created') or 0)} findings"

    if agent_name == "false_positive_killer":
        return f"{int(d.get('triaged') or 0)} triaged"

    if agent_name == "severity_estimator":
        return f"{int(d.get('findings_scored') or 0)} scored"

    if agent_name == "remediation_advisor":
        return f"{int(d.get('findings_remediated') or 0)} fixed"

    if agent_name == "report_formatter":
        return f"{int(d.get('reports_upserted') or 0)} reports"

    if agent_name == "telegram_dispatcher":
        if d.get("skipped"):
            return "unconfigured"
        return f"{int(d.get('alerts_sent') or 0)} alerts"

    return "ok"


class SwarmLiveTracker:
    """In-memory live broadcaster + lightweight Mongo mirror for real tick telemetry."""

    def __init__(self) -> None:
        self.is_running: bool = False
        self.run_id: str | None = None
        self.active_agent: str | None = None
        self.active_squad: str | None = None
        self.started_at: str | None = None
        self.finished_at: str | None = None
        self.events: list[dict[str, Any]] = []
        self.last_completed_trace: list[dict[str, Any]] = []
        self._subscribers: set[asyncio.Queue[dict[str, Any]]] = set()

    def snapshot(self) -> dict[str, Any]:
        return {
            "is_running": self.is_running,
            "run_id": self.run_id,
            "active_agent": self.active_agent,
            "active_squad": self.active_squad,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "events": list(self.events),
            "last_completed_trace": list(self.last_completed_trace),
        }

    def subscribe(self) -> tuple[dict[str, Any], asyncio.Queue[dict[str, Any]]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=128)
        self._subscribers.add(queue)
        return self.snapshot(), queue

    def unsubscribe(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        self._subscribers.discard(queue)

    def _broadcast(self, frame: dict[str, Any]) -> None:
        for queue in tuple(self._subscribers):
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(frame)
            except asyncio.QueueFull:
                pass

    async def emit(
        self,
        event_type: str,
        data: dict[str, Any],
        db: Any | None = None,
    ) -> None:
        frame = {"event": event_type, "data": dict(data)}

        if event_type == "tick_started":
            self.is_running = True
            self.run_id = str(data.get("run_id") or "")
            self.started_at = data.get("started_at")
            self.finished_at = None
            self.active_agent = None
            self.active_squad = None
            self.events = [frame]
        elif event_type == "agent_started":
            self.is_running = True
            self.active_agent = data.get("agent")
            self.active_squad = data.get("squad")
            self.events.append(frame)
        elif event_type == "agent_completed":
            self.events.append(frame)
        elif event_type == "tick_finished":
            self.is_running = False
            self.active_agent = None
            self.active_squad = None
            self.finished_at = data.get("finished_at")
            self.events.append(frame)
            self.last_completed_trace = list(self.events)
        else:
            self.events.append(frame)

        if len(self.events) > 64:
            self.events = self.events[-64:]

        self._broadcast(frame)

        if db is not None:
            await self._mirror_to_db(db)

    async def _mirror_to_db(self, db: Any) -> None:
        try:
            doc = {
                "is_running": self.is_running,
                "run_id": self.run_id,
                "active_agent": self.active_agent,
                "active_squad": self.active_squad,
                "started_at": self.started_at,
                "finished_at": self.finished_at,
                "events": list(self.events),
                "last_completed_trace": list(self.last_completed_trace),
                "updated_at": datetime.now(timezone.utc),
            }
            await db["swarm_state"].update_one(
                {"_id": LIVE_RUN_DOC_ID},
                {"$set": doc},
                upsert=True,
            )
        except Exception:
            logger.warning("Failed to mirror live_run state to swarm_state", exc_info=True)

    async def load_snapshot_with_fallback(self, db: Any | None) -> dict[str, Any]:
        """Return live state, hydrating last_completed_trace from Mongo on cold starts."""
        snap = self.snapshot()
        if snap["last_completed_trace"] or snap["is_running"] or db is None:
            return snap

        try:
            docs = (
                await db["swarm_state"]
                .find({"_id": LIVE_RUN_DOC_ID})
                .limit(1)
                .to_list(length=1)
            )
            if docs:
                doc = docs[0]
                trace = doc.get("last_completed_trace") or []
                if isinstance(trace, list) and trace:
                    self.last_completed_trace = trace
                    snap["last_completed_trace"] = trace
                    snap["run_id"] = snap["run_id"] or doc.get("run_id")
                    snap["started_at"] = snap["started_at"] or doc.get("started_at")
                    snap["finished_at"] = snap["finished_at"] or doc.get("finished_at")
        except Exception:
            logger.warning("Failed to hydrate live_run snapshot from MongoDB", exc_info=True)

        return snap


async def get_disabled_agents(db: Any) -> list[str]:
    """Fetch disabled agent names from swarm_state (_id='swarm_config')."""
    docs = (
        await db["swarm_state"]
        .find({"_id": SWARM_CONFIG_ID})
        .limit(1)
        .to_list(length=1)
    )
    if not docs:
        return []
    raw_disabled = docs[0].get("disabled_agents") or []
    return [
        str(name).strip()
        for name in raw_disabled
        if isinstance(name, str) and name.strip() in VALID_AGENT_NAMES
    ]


class SwarmOrchestrator:
    """Runs Squads 1 -> 2 -> 3 -> 4 sequentially and emits real execution events."""

    def __init__(
        self,
        db: Any,
        settings: Settings | None = None,
        http_client: httpx.AsyncClient | None = None,
        tracker: SwarmLiveTracker | None = None,
        run_id: str | None = None,
    ) -> None:
        self.db = db
        self.settings = settings or get_settings()
        self._http_client = http_client
        self._tracker = tracker
        self._run_id = run_id

    async def _log_skipped_agent(self, agent: BaseAgent) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        summary = f"{agent.name} skipped (disabled in swarm_config)"
        log_doc = {
            "agent": agent.name,
            "squad": agent.squad,
            "status": "skipped",
            "duration_ms": 0.0,
            "started_at": now,
            "timestamp": now,
            "summary": summary,
            "details": {"disabled": True},
            "error": None,
        }
        try:
            await self.db["agent_logs"].insert_one(dict(log_doc))
        except Exception:
            logger.exception("Failed to write skipped agent_logs entry for '%s'", agent.name)

        return {
            "agent": agent.name,
            "squad": agent.squad,
            "status": "skipped",
            "duration_ms": 0.0,
            "summary": summary,
            "details": {"disabled": True},
            "error": None,
        }

    async def run(self) -> dict[str, Any]:
        """Execute all enabled agents sequentially and return a structured tick summary."""
        started_at = datetime.now(timezone.utc)
        start_perf = time.perf_counter()
        run_id = self._run_id or f"run-{uuid.uuid4().hex[:12]}"

        disabled_list = await get_disabled_agents(self.db)
        disabled_set = set(disabled_list)

        client = self._http_client
        owns_client = client is None
        if owns_client:
            client = httpx.AsyncClient(
                timeout=httpx.Timeout(self.settings.HTTP_TIMEOUT_SECONDS),
                follow_redirects=True,
                headers={"User-Agent": "PhantomSwarm/1.0 (passive-osint)"},
            )

        context: dict[str, Any] = {"http_client": client}
        agents: list[BaseAgent] = [
            cls(db=self.db, settings=self.settings, http_client=client)
            if uses_http
            else cls(db=self.db, settings=self.settings)
            for cls, uses_http in AGENT_REGISTRY
        ]

        agent_summaries: dict[str, Any] = {}
        non_error_count = 0
        finished_emitted = False

        if self._tracker is not None and (
            not self._tracker.is_running or self._tracker.run_id != run_id
        ):
            await self._tracker.emit(
                "tick_started",
                {
                    "run_id": run_id,
                    "started_at": started_at.isoformat(),
                    "total_agents": len(agents),
                },
                db=self.db,
            )

        try:
            for idx, agent in enumerate(agents):
                step_index = idx + 1
                prev_agent = agents[idx - 1].name if idx > 0 else None
                next_agent = agents[idx + 1].name if idx + 1 < len(agents) else None

                if self._tracker is not None:
                    await self._tracker.emit(
                        "agent_started",
                        {
                            "run_id": run_id,
                            "step_index": step_index,
                            "agent": agent.name,
                            "squad": agent.squad,
                            "prev_agent": prev_agent,
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        },
                        db=self.db,
                    )

                if agent.name in disabled_set:
                    result = await self._log_skipped_agent(agent)
                else:
                    result = await agent.execute(context)

                agent_summaries[agent.name] = result
                agent_status = str(result.get("status") or "success")
                if agent_status in {"success", "skipped"}:
                    non_error_count += 1

                if self._tracker is not None:
                    metric_label = extract_metric_label(
                        agent.name,
                        agent_status,
                        result.get("details"),
                    )
                    await self._tracker.emit(
                        "agent_completed",
                        {
                            "run_id": run_id,
                            "step_index": step_index,
                            "agent": agent.name,
                            "squad": agent.squad,
                            "status": agent_status,
                            "duration_ms": result.get("duration_ms"),
                            "metric_label": metric_label,
                            "summary": result.get("summary") or "",
                            "next_agent": next_agent,
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        },
                        db=self.db,
                    )
        finally:
            if owns_client:
                await client.aclose()
            gc.collect()
            if self._tracker is not None and not finished_emitted and self._tracker.is_running:
                # Guarantee tracker never remains stuck in running state if an unexpected error occurs
                if non_error_count == 0 and len(agent_summaries) == 0:
                    await self._tracker.emit(
                        "tick_finished",
                        {
                            "run_id": run_id,
                            "status": "error",
                            "duration_ms": round((time.perf_counter() - start_perf) * 1000.0, 2),
                            "finished_at": datetime.now(timezone.utc).isoformat(),
                        },
                        db=self.db,
                    )

        finished_at = datetime.now(timezone.utc)
        duration_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)

        if non_error_count == len(agents):
            overall_status = "ok"
        elif non_error_count > 0:
            overall_status = "partial"
        else:
            overall_status = "error"

        if self._tracker is not None:
            finished_emitted = True
            await self._tracker.emit(
                "tick_finished",
                {
                    "run_id": run_id,
                    "status": overall_status,
                    "duration_ms": duration_ms,
                    "finished_at": finished_at.isoformat(),
                },
                db=self.db,
            )

        return {
            "run_id": run_id,
            "status": overall_status,
            "squads": list(SQUAD_ORDER),
            "total_agents": len(agents),
            "disabled_agents": sorted(disabled_set),
            "started_at": started_at.isoformat(),
            "finished_at": finished_at.isoformat(),
            "duration_ms": duration_ms,
            "agents": agent_summaries,
        }


async def run_swarm_tick(
    db: Any,
    settings: Settings | None = None,
    http_client: httpx.AsyncClient | None = None,
    tracker: SwarmLiveTracker | None = None,
    run_id: str | None = None,
) -> dict[str, Any]:
    """Execute one sequential Squad 1 -> 2 -> 3 -> 4 orchestrator tick."""
    orchestrator = SwarmOrchestrator(
        db=db,
        settings=settings,
        http_client=http_client,
        tracker=tracker,
        run_id=run_id,
    )
    return await orchestrator.run()
