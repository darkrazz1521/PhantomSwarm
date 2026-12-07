"""Sequential Squad 1 -> Squad 2 -> Squad 3 -> Squad 4 orchestrator for PhantomSwarm."""

from __future__ import annotations

import gc
import logging
import time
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
    """Runs Squads 1 -> 2 -> 3 -> 4 sequentially in one lightweight async pass."""

    def __init__(
        self,
        db: Any,
        settings: Settings | None = None,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self.db = db
        self.settings = settings or get_settings()
        self._http_client = http_client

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

        try:
            for agent in agents:
                if agent.name in disabled_set:
                    result = await self._log_skipped_agent(agent)
                else:
                    result = await agent.execute(context)

                agent_summaries[agent.name] = result
                if result.get("status") in {"success", "skipped"}:
                    non_error_count += 1
        finally:
            if owns_client:
                await client.aclose()
            gc.collect()

        finished_at = datetime.now(timezone.utc)
        duration_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)

        if non_error_count == len(agents):
            overall_status = "ok"
        elif non_error_count > 0:
            overall_status = "partial"
        else:
            overall_status = "error"

        return {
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
) -> dict[str, Any]:
    """Execute one sequential Squad 1 -> 2 -> 3 -> 4 orchestrator tick."""
    orchestrator = SwarmOrchestrator(db=db, settings=settings, http_client=http_client)
    return await orchestrator.run()


run_squad_1_tick = run_swarm_tick
