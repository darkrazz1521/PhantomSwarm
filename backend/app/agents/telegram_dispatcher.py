"""Agent 16: Telegram alert dispatcher for unalerted report drafts."""

from __future__ import annotations

import html
from datetime import datetime, timezone
from typing import Any

import httpx

from app.agents.base import BaseAgent
from app.config import Settings

_SEVERITY_RANK: dict[str, int] = {
    "none": 0,
    "low": 1,
    "medium": 2,
    "high": 3,
    "critical": 4,
}


def format_telegram_alert(report: dict[str, Any]) -> str:
    """Format an HTML-safe Telegram alert message for a drafted report."""
    severity = html.escape(str(report.get("severity") or "low").upper())
    cvss = report.get("cvss_score", "N/A")
    title = html.escape(str(report.get("title") or "Untitled Finding"))
    domain = html.escape(str(report.get("asset_domain") or "unknown"))
    program = html.escape(str(report.get("program_id") or "unspecified"))
    priority = html.escape(str(report.get("priority") or "low").upper())

    return (
        f"<b>[PhantomSwarm] {severity} Finding (CVSS {cvss})</b>\n"
        f"<b>Title:</b> {title}\n"
        f"<b>Asset:</b> <code>{domain}</code>\n"
        f"<b>Program:</b> <code>{program}</code>\n"
        f"<b>Priority:</b> {priority}"
    )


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
        limit = max(1, self.settings.MAX_REPORTS_PER_TICK)

        pending = await (
            self.db["reports"]
            .find({"alerted_at": None})
            .sort([("created_at", 1)])
            .limit(25)
            .to_list(length=25)
        )

        eligible = [
            rep
            for rep in pending
            if _SEVERITY_RANK.get(str(rep.get("severity") or "low").lower(), 0) >= min_rank
        ][:limit]

        if not eligible:
            return {
                "skipped": False,
                "alerts_sent": 0,
                "alerts_failed": 0,
                "summary": f"No unalerted reports meeting min severity '{min_sev}'",
            }

        client = self._http_client or ctx.get("http_client")
        owns_client = client is None
        if owns_client:
            client = httpx.AsyncClient(timeout=httpx.Timeout(5.0))

        endpoint = f"https://api.telegram.org/bot{token}/sendMessage"
        sent_count = 0
        failed_count = 0
        now = datetime.now(timezone.utc)

        try:
            for report in eligible:
                message = format_telegram_alert(report)
                try:
                    response = await client.post(
                        endpoint,
                        timeout=httpx.Timeout(5.0),
                        json={
                            "chat_id": chat_id,
                            "text": message,
                            "parse_mode": "HTML",
                            "disable_web_page_preview": True,
                        },
                    )
                    response.raise_for_status()
                    body = response.json()
                    if isinstance(body, dict) and body.get("ok") is False:
                        raise RuntimeError(f"Telegram API rejected message: {body}")

                    filt = (
                        {"_id": report["_id"]}
                        if "_id" in report
                        else {"finding_id": report["finding_id"]}
                    )
                    await self.db["reports"].update_one(
                        filt,
                        {"$set": {"alerted_at": now, "updated_at": now}},
                    )
                    sent_count += 1
                except Exception as exc:
                    failed_count += 1
                    self.logger.warning(
                        "Telegram alert failed for report '%s': %s",
                        report.get("finding_id"),
                        exc,
                    )
        finally:
            if owns_client:
                await client.aclose()

        return {
            "skipped": False,
            "alerts_sent": sent_count,
            "alerts_failed": failed_count,
            "summary": f"Dispatched {sent_count} Telegram alerts (failed={failed_count})",
        }
