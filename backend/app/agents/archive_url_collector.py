"""Agent 7: Passive historical URL collector querying the Wayback Machine CDX API."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlsplit

import httpx

from app.agents.base import BaseAgent
from app.config import Settings

DEFAULT_USER_AGENT = "PhantomSwarm/1.0 (passive-osint)"


def _parse_cdx_rows(payload: Any) -> tuple[int, list[str]]:
    """Extract unique archived URL count and up to 20 sample paths from CDX JSON."""
    if not isinstance(payload, list) or not payload:
        return 0, []

    unique_urls: list[str] = []
    seen_urls: set[str] = set()
    unique_paths: list[str] = []
    seen_paths: set[str] = set()

    for idx, row in enumerate(payload):
        if not isinstance(row, list) or not row:
            continue
        raw_val = row[0]
        if not isinstance(raw_val, str):
            continue
        cleaned = raw_val.strip()
        if idx == 0 and cleaned.lower() == "original":
            continue
        if not cleaned or cleaned in seen_urls:
            continue

        seen_urls.add(cleaned)
        unique_urls.append(cleaned)

        parsed = urlsplit(cleaned)
        path = parsed.path or "/"
        if parsed.query:
            path = f"{path}?{parsed.query}"
        if path not in seen_paths:
            seen_paths.add(path)
            unique_paths.append(path)

    return len(unique_urls), unique_paths[:20]


class ArchiveUrlCollectorAgent(BaseAgent):
    """Queries Wayback CDX API for up to 2 inspected assets per tick."""

    name = "archive_url_collector"
    squad = "squad_2"

    def __init__(
        self,
        db: Any,
        settings: Settings | None = None,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        super().__init__(db=db, settings=settings)
        self._http_client = http_client

    async def _query_wayback(
        self,
        client: httpx.AsyncClient,
        domain: str,
    ) -> dict[str, Any]:
        limit = max(1, self.settings.WAYBACK_LIMIT)
        url = (
            f"https://web.archive.org/cdx/search/cdx"
            f"?url={domain}/*&output=json&fl=original&collapse=urlkey&limit={limit}"
        )
        try:
            response = await client.get(
                url,
                timeout=httpx.Timeout(self.settings.WAYBACK_TIMEOUT_SECONDS),
                headers={"User-Agent": DEFAULT_USER_AGENT},
            )
            response.raise_for_status()
            if not response.content:
                return {"domain": domain, "status": "ok", "count": 0, "paths": [], "error": None}
            data = response.json()
            count, paths = _parse_cdx_rows(data)
            return {
                "domain": domain,
                "status": "ok",
                "count": count,
                "paths": paths,
                "error": None,
            }
        except httpx.TimeoutException as exc:
            self.logger.warning("Wayback timeout for '%s': %s", domain, exc)
            return {
                "domain": domain,
                "status": "timeout",
                "count": 0,
                "paths": [],
                "error": f"Timeout after {self.settings.WAYBACK_TIMEOUT_SECONDS}s: {exc}",
            }
        except Exception as exc:
            self.logger.warning("Wayback query failed for '%s': %s", domain, exc)
            return {
                "domain": domain,
                "status": "error",
                "count": 0,
                "paths": [],
                "error": f"{type(exc).__name__}: {exc}",
            }

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        limit = max(1, self.settings.ARCHIVE_ASSETS_PER_TICK)

        cursor = (
            self.db["assets"]
            .find({"status": "inspected"})
            .sort([("archive_checked_at", 1), ("inspected_at", 1)])
            .limit(limit)
        )
        assets = await cursor.to_list(length=limit)

        if not assets:
            return {
                "assets_checked": 0,
                "total_archived_urls": 0,
                "results": [],
                "summary": "No inspected assets available for Wayback collection",
            }

        client = self._http_client or ctx.get("http_client")
        owns_client = client is None
        if owns_client:
            client = httpx.AsyncClient(
                timeout=httpx.Timeout(self.settings.WAYBACK_TIMEOUT_SECONDS),
                follow_redirects=True,
                headers={"User-Agent": DEFAULT_USER_AGENT},
            )

        try:
            results = await asyncio.gather(
                *(self._query_wayback(client, asset["domain"]) for asset in assets)
            )
        finally:
            if owns_client:
                await client.aclose()

        now = datetime.now(timezone.utc)
        total_urls = 0
        for item in results:
            total_urls += item["count"]
            await self.db["assets"].update_one(
                {"domain": item["domain"]},
                {
                    "$set": {
                        "archived_urls_count": item["count"],
                        "archived_sample_paths": item["paths"],
                        "archive_status": item["status"],
                        "archive_error": item["error"],
                        "archive_checked_at": now,
                        "updated_at": now,
                    }
                },
            )

        return {
            "assets_checked": len(results),
            "total_archived_urls": total_urls,
            "results": results,
            "summary": (
                f"Checked Wayback CDX for {len(results)} assets -> "
                f"found {total_urls} archived URLs"
            ),
        }
