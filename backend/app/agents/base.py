"""Abstract base class for all PhantomSwarm agents."""

from __future__ import annotations

import logging
import time
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from typing import Any

from app.config import Settings, get_settings


class BaseAgent(ABC):
    """Wraps agent execution with timing, safe error handling, and MongoDB logging."""

    name: str = "base_agent"
    squad: str = "squad_1"

    def __init__(self, db: Any, settings: Settings | None = None) -> None:
        self.db = db
        self.settings = settings or get_settings()
        self.logger = logging.getLogger(f"phantomswarm.agents.{self.name}")

    @abstractmethod
    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        """Execute the agent's task and return structured metrics."""

    async def execute(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        """Run the agent safely, measure duration, and persist an agent_logs record."""
        ctx = context if context is not None else {}
        started_at = datetime.now(timezone.utc)
        start_perf = time.perf_counter()

        status = "success"
        details: dict[str, Any] = {}
        error_msg: str | None = None
        summary = ""

        try:
            result = await self.run(ctx)
            if isinstance(result, dict):
                details = result
                summary = str(result.get("summary", ""))
            else:
                details = {"result": result}
        except Exception as exc:
            status = "error"
            error_msg = f"{type(exc).__name__}: {exc}"
            summary = f"{self.name} failed: {error_msg}"
            self.logger.exception("Agent '%s' raised an exception", self.name)

        duration_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
        finished_at = datetime.now(timezone.utc)
        if not summary:
            summary = f"{self.name} completed in {duration_ms}ms"

        log_doc = {
            "agent": self.name,
            "squad": self.squad,
            "status": status,
            "duration_ms": duration_ms,
            "started_at": started_at,
            "timestamp": finished_at,
            "summary": summary,
            "details": details,
            "error": error_msg,
        }

        try:
            await self.db["agent_logs"].insert_one(dict(log_doc))
        except Exception:
            self.logger.exception("Failed to write agent_logs record for '%s'", self.name)

        return {
            "agent": self.name,
            "squad": self.squad,
            "status": status,
            "duration_ms": duration_ms,
            "summary": summary,
            "details": details,
            "error": error_msg,
        }
