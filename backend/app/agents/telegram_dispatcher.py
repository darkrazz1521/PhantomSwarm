"""Agent 16: Telegram alert dispatcher for unalerted report drafts."""

from __future__ import annotations

import html
import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from app.agents.base import BaseAgent, ensure_utc
from app.config import Settings

_SEVERITY_RANK: dict[str, int] = {
    "none": 0,
    "low": 1,
    "medium": 2,
    "high": 3,
    "critical": 4,
}


def _safe_field(value: Any, limit: int) -> str:
    return html.escape(" ".join(str(value or "").replace("\r", " ").replace("\n", " ").split())[:limit])


def format_telegram_alert(report: dict[str, Any], max_chars: int = 3_500) -> str:
    """Format an HTML-safe Telegram alert message for a drafted report."""
    severity = _safe_field(str(report.get("severity") or "low").upper(), 30)
    cvss = report.get("cvss_score", "N/A")
    raw_title = " ".join(str(report.get("title") or "Untitled Finding").replace("\r", " ").replace("\n", " ").split())
    title = _safe_field(raw_title, 500)
    domain = _safe_field(report.get("asset_domain") or "unknown", 253)
    program = _safe_field(report.get("program_id") or "unspecified", 256)
    priority = _safe_field(str(report.get("priority") or "low").upper(), 30)

    message = (
        f"<b>[PhantomSwarm] {severity} Finding (CVSS {cvss})</b>\n"
        f"<b>Title:</b> {title}\n"
        f"<b>Asset:</b> <code>{domain}</code>\n"
        f"<b>Program:</b> <code>{program}</code>\n"
        f"<b>Priority:</b> {priority}"
    )
    cap = max(256, min(4_096, max_chars))
    if len(message) <= cap:
        return message
    # Rebuild rather than slicing HTML, which could leave Telegram tags open.
    compact_domain = _safe_field(report.get("asset_domain") or "unknown", 80)
    compact_title = _safe_field(raw_title, max(20, cap - 180))
    return (
        f"<b>[PhantomSwarm] {severity} Finding (CVSS {cvss})</b>\n"
        f"<b>Title:</b> {compact_title}\n"
        f"<b>Asset:</b> <code>{compact_domain}</code>\n"
        f"<b>Priority:</b> {priority}"
    )


def format_first_mover_alert(event: dict[str, Any], max_chars: int = 3_500) -> str:
    """Format an HTML-safe Telegram alert for a First-Mover Surface Change event."""
    ev_type = _safe_field(str(event.get("event_type") or "surface_change").upper(), 40)
    domain = _safe_field(event.get("asset_domain") or "unknown", 253)
    program = _safe_field(event.get("program_id") or "unspecified", 256)
    summary = _safe_field(event.get("summary") or "Surface change detected", 400)
    bounty_tag = "PAID BOUNTY" if event.get("offers_bounties") else "VDP/Target"
    message = (
        f"<b>[PhantomSwarm First-Mover] {ev_type} ({bounty_tag})</b>\n"
        f"<b>Asset:</b> <code>{domain}</code>\n"
        f"<b>Program:</b> <code>{program}</code>\n"
        f"<b>Detail:</b> {summary}"
    )
    return message[: max(256, min(4_096, max_chars))]


class TelegramDispatcherAgent(BaseAgent):
    """Sends Telegram alerts for unalerted reports meeting TELEGRAM_MIN_SEVERITY."""

    name = "telegram_dispatcher"
    squad = "squad_4"

    def __init__(
        self,
        db: Any,
        settings: Settings | None = None,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        super().__init__(db=db, settings=settings)
        self._http_client = http_client

    async def _send_alert(self, client: httpx.AsyncClient, endpoint: str, chat_id: str, message: str) -> tuple[bool, str | None, int | None]:
        last_error: str | None = None
        for attempt in range(max(1, self.settings.TELEGRAM_MAX_RETRIES + 1)):
            try:
                response = await client.post(endpoint, timeout=httpx.Timeout(self.settings.TELEGRAM_TIMEOUT_SECONDS), json={"chat_id": chat_id, "text": message, "parse_mode": "HTML", "disable_web_page_preview": True})
                if response.status_code in {429, 500, 502, 503, 504} and attempt < self.settings.TELEGRAM_MAX_RETRIES:
                    retry_after = None
                    try:
                        retry_after = response.json().get("parameters", {}).get("retry_after")
                    except Exception:
                        pass
                    await asyncio.sleep(min(60.0, float(retry_after)) if retry_after else self.settings.TELEGRAM_RETRY_BASE_SECONDS * (2 ** attempt))
                    continue
                response.raise_for_status()
                body = response.json()
                if not isinstance(body, dict) or body.get("ok") is not True:
                    raise RuntimeError("Telegram API returned unsuccessful response")
                result = body.get("result") if isinstance(body.get("result"), dict) else {}
                return True, None, result.get("message_id")
            except Exception as exc:
                last_error = f"{type(exc).__name__}: {exc}"
                if attempt < self.settings.TELEGRAM_MAX_RETRIES:
                    await asyncio.sleep(self.settings.TELEGRAM_RETRY_BASE_SECONDS * (2 ** attempt))
        return False, last_error or "unknown delivery failure", None

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        token = self.settings.TELEGRAM_BOT_TOKEN.strip()
        chat_id = self.settings.TELEGRAM_CHAT_ID.strip()

        if not token or not chat_id:
            return {
                "skipped": True,
                "alerts_sent": 0,
                "alerts_failed": 0,
                "reason": "TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured",
                "summary": "Skipped Telegram dispatch (credentials not configured)",
            }

        min_sev = self.settings.TELEGRAM_MIN_SEVERITY.strip().lower()
        min_rank = _SEVERITY_RANK.get(min_sev, 1)
        limit = max(1, self.settings.MAX_TELEGRAM_ALERTS_PER_TICK)
        now = datetime.now(timezone.utc)

        pending = await (
            self.db["reports"]
            .find({"status": "draft", "alerted_at": None})
            .sort([("created_at", 1)])
            .limit(limit * 10)
            .to_list(length=limit * 10)
        )

        eligible: list[dict[str, Any]] = []
        lease_until = now + timedelta(seconds=max(10, self.settings.TELEGRAM_LEASE_SECONDS))
        for report in pending:
            if _SEVERITY_RANK.get(str(report.get("severity") or "low").lower(), 0) < min_rank:
                continue
            if not self.settings.TELEGRAM_ALERT_UNCONFIRMED_CVES and report.get("score_confidence") == "unconfirmed_version":
                continue
            retry_at = ensure_utc(report.get("alert_next_retry_at"))
            lease = ensure_utc(report.get("alert_lease_until"))
            if (retry_at is not None and retry_at > now) or (lease is not None and lease >= now):
                continue
            filt = {"_id": report["_id"]} if "_id" in report else {"finding_id": report["finding_id"]}
            claim = await self.db["reports"].update_one({**filt, "status": "draft", "alerted_at": None, "$or": [{"alert_lease_until": None}, {"alert_lease_until": {"$lt": now}}]}, {"$set": {"alert_lease_until": lease_until, "alert_lease_acquired_at": now}})
            if claim.matched_count:
                eligible.append(report)
            if len(eligible) >= limit:
                break

        pending_events = (
            await self.db["surface_events"]
            .find({"notified": False})
            .sort([("created_at", 1)])
            .limit(limit)
            .to_list(length=limit)
        )

        if not eligible and not pending_events:
            return {
                "skipped": False,
                "alerts_sent": 0,
                "alerts_failed": 0,
                "first_mover_alerts_sent": 0,
                "summary": f"No unalerted reports meeting min severity '{min_sev}'",
            }

        client = self._http_client or ctx.get("http_client")
        owns_client = client is None
        if owns_client:
            client = httpx.AsyncClient(timeout=httpx.Timeout(self.settings.TELEGRAM_TIMEOUT_SECONDS))

        endpoint = f"https://api.telegram.org/bot{token}/sendMessage"
        sent_count = 0
        failed_count = 0
        first_mover_sent = 0

        try:
            for report in eligible:
                message = format_telegram_alert(report, self.settings.TELEGRAM_MAX_MESSAGE_CHARS)
                filt = {"_id": report["_id"]} if "_id" in report else {"finding_id": report["finding_id"]}
                success, error, message_id = await self._send_alert(client, endpoint, chat_id, message)
                if success:
                    await self.db["reports"].update_one(filt, {"$set": {"alerted_at": now, "telegram_message_id": message_id, "alert_attempts": int(report.get("alert_attempts") or 0) + 1, "alert_error": None, "alert_next_retry_at": None, "alert_lease_until": None, "updated_at": now}})
                    sent_count += 1
                else:
                    failed_count += 1
                    attempts = int(report.get("alert_attempts") or 0) + 1
                    retry_at = now + timedelta(seconds=min(3600, self.settings.TELEGRAM_RETRY_BASE_SECONDS * (2 ** min(attempts, 10))))
                    await self.db["reports"].update_one(filt, {"$set": {"alert_attempts": attempts, "alert_error": error, "alert_next_retry_at": retry_at, "alert_lease_until": None, "updated_at": now}})
                    self.logger.warning(
                        "Telegram alert failed for report '%s': %s",
                        report.get("finding_id"),
                        error,
                    )

            for ev in pending_events:
                ev_msg = format_first_mover_alert(ev, self.settings.TELEGRAM_MAX_MESSAGE_CHARS)
                ok, ev_err, ev_msg_id = await self._send_alert(client, endpoint, chat_id, ev_msg)
                if ok:
                    ev_filt = {"_id": ev["_id"]} if "_id" in ev else {"dedup_key": ev["dedup_key"]}
                    await self.db["surface_events"].update_one(
                        ev_filt,
                        {"$set": {"notified": True, "notified_at": now, "telegram_message_id": ev_msg_id}},
                    )
                    first_mover_sent += 1
                else:
                    self.logger.warning(
                        "Telegram first-mover alert failed for '%s': %s",
                        ev.get("asset_domain"),
                        ev_err,
                    )
        finally:
            if owns_client:
                await client.aclose()

        return {
            "skipped": False,
            "alerts_sent": sent_count,
            "alerts_failed": failed_count,
            "first_mover_alerts_sent": first_mover_sent,
            "summary": f"Dispatched {sent_count} Telegram alerts + {first_mover_sent} first-mover alerts (failed={failed_count})",
        }
