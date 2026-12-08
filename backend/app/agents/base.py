"""Abstract base class for all PhantomSwarm agents."""

from __future__ import annotations

import logging
import re
import time
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from typing import Any

from app.config import Settings, get_settings

_THINK_TAG_RE = re.compile(r"<think>.*?</think>", flags=re.IGNORECASE | re.DOTALL)
HUNTING_PREFERENCES_COLLECTION = "swarm_config"
HUNTING_PREFERENCES_DOC_ID = "hunting_preferences"


async def get_hunting_preferences(
    db: Any,
    settings: Settings | None = None,
) -> dict[str, bool]:
    """Read runtime hunting preferences from MongoDB swarm_config with Settings fallback."""
    cfg = settings or get_settings()
    prefs = {
        "bounty_only_mode": bool(cfg.BOUNTY_ONLY_MODE),
        "enable_low_value_header_findings": bool(cfg.ENABLE_LOW_VALUE_HEADER_FINDINGS),
        "enable_deep_recon_probes": bool(cfg.ENABLE_DEEP_RECON_PROBES),
    }
    if db is None:
        return prefs
    docs = (
        await db[HUNTING_PREFERENCES_COLLECTION]
        .find({"_id": HUNTING_PREFERENCES_DOC_ID})
        .limit(1)
        .to_list(length=1)
    )
    if docs:
        doc = docs[0]
        if isinstance(doc.get("bounty_only_mode"), bool):
            prefs["bounty_only_mode"] = doc["bounty_only_mode"]
        if isinstance(doc.get("enable_low_value_header_findings"), bool):
            prefs["enable_low_value_header_findings"] = doc["enable_low_value_header_findings"]
        if isinstance(doc.get("enable_deep_recon_probes"), bool):
            prefs["enable_deep_recon_probes"] = doc["enable_deep_recon_probes"]
    return prefs


async def update_hunting_preferences(
    db: Any,
    settings: Settings | None = None,
    *,
    bounty_only_mode: bool | None = None,
    enable_low_value_header_findings: bool | None = None,
    enable_deep_recon_probes: bool | None = None,
) -> dict[str, bool]:
    """Persist runtime hunting preferences in swarm_config and return updated values."""
    current = await get_hunting_preferences(db, settings)
    merged = {
        "bounty_only_mode": bounty_only_mode if isinstance(bounty_only_mode, bool) else current["bounty_only_mode"],
        "enable_low_value_header_findings": (
            enable_low_value_header_findings
            if isinstance(enable_low_value_header_findings, bool)
            else current["enable_low_value_header_findings"]
        ),
        "enable_deep_recon_probes": (
            enable_deep_recon_probes
            if isinstance(enable_deep_recon_probes, bool)
            else current["enable_deep_recon_probes"]
        ),
    }
    if db is not None and (
        isinstance(bounty_only_mode, bool)
        or isinstance(enable_low_value_header_findings, bool)
        or isinstance(enable_deep_recon_probes, bool)
    ):
        await db[HUNTING_PREFERENCES_COLLECTION].update_one(
            {"_id": HUNTING_PREFERENCES_DOC_ID},
            {"$set": {**merged, "updated_at": datetime.now(timezone.utc)}},
            upsert=True,
        )
    return merged


def ensure_utc(value: Any) -> datetime | None:
    """Normalize a datetime or ISO-8601 string to an offset-aware UTC datetime."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return (
            value.replace(tzinfo=timezone.utc)
            if value.tzinfo is None
            else value.astimezone(timezone.utc)
        )
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        if text.endswith(("Z", "z")):
            text = f"{text[:-1]}+00:00"
        try:
            parsed = datetime.fromisoformat(text)
        except ValueError:
            return None
        return (
            parsed.replace(tzinfo=timezone.utc)
            if parsed.tzinfo is None
            else parsed.astimezone(timezone.utc)
        )
    return None


def strip_think_blocks(raw_text: str) -> str:
    """Remove inline reasoning `<think>...</think>` blocks if returned by a model."""
    return _THINK_TAG_RE.sub("", str(raw_text or "")).strip()


def build_groq_chat_payload(
    *,
    model: str,
    messages: list[dict[str, str]],
    max_tokens: int,
    json_mode: bool = False,
) -> dict[str, Any]:
    """Construct a Groq OpenAI-compatible payload tuned for active reasoning & standard models."""
    body: dict[str, Any] = {
        "model": model,
        "temperature": 0.0,
        "max_tokens": max_tokens,
        "messages": messages,
    }
    lowered = model.lower()
    if "gpt-oss" in lowered:
        # Keep reasoning effort low so output JSON/markdown text is never starved by chain-of-thought
        body["reasoning_effort"] = "low"
        if not json_mode:
            body["reasoning_format"] = "hidden"
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    return body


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
