"""Agent 7: Passive historical URL collector querying the Wayback Machine CDX API."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx

from app.agents.base import BaseAgent, ensure_utc
from app.config import Settings

DEFAULT_USER_AGENT = "PhantomSwarm/1.0 (passive-osint)"
_SENSITIVE_QUERY_KEYS = frozenset({"access_token", "apikey", "api_key", "auth", "authorization", "key", "password", "secret", "token"})


def _is_valid_domain(domain: Any) -> bool:
    value = str(domain or "").strip().lower().rstrip(".")
    return bool(value) and len(value) <= 253 and "." in value and all(
        label and len(label) <= 63 and all(char.isalnum() or char == "-" for char in label)
        for label in value.split(".")
    )


def _safe_path(raw_url: str, expected_domain: str) -> str | None:
    """Keep only archived web URLs for the requested host and redact secret params."""
    parsed = urlsplit(raw_url)
    host = (parsed.hostname or "").lower().rstrip(".")
    domain = expected_domain.lower().rstrip(".")
    if parsed.scheme.lower() not in {"http", "https"} or not (host == domain or host.endswith(f".{domain}")):
        return None
    pairs = parse_qsl(parsed.query, keep_blank_values=True)
    safe_query = urlencode([(key, "[redacted]" if key.lower() in _SENSITIVE_QUERY_KEYS else value) for key, value in pairs])
    path = parsed.path or "/"
    return f"{path}?{safe_query}" if safe_query else path


def _parse_cdx_rows(payload: Any, domain: str, sample_limit: int = 20) -> tuple[int, list[str]]:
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

        path = _safe_path(cleaned, domain)
        if path is None:
            continue
        seen_urls.add(cleaned)
        unique_urls.append(cleaned)
        if path not in seen_paths:
            seen_paths.add(path)
            unique_paths.append(path)

    return len(unique_urls), unique_paths[:max(1, sample_limit)]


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
        params = {"url": f"{domain}/*", "output": "json", "fl": "original", "collapse": "urlkey", "limit": str(limit)}
        attempts = max(1, self.settings.WAYBACK_MAX_RETRIES + 1)
        last_error: Exception | None = None
        for attempt in range(attempts):
            try:
                response = await client.get(
                    "https://web.archive.org/cdx/search/cdx",
                    params=params,
                    timeout=httpx.Timeout(self.settings.WAYBACK_TIMEOUT_SECONDS),
                    headers={"User-Agent": DEFAULT_USER_AGENT},
                )
                response.raise_for_status()
                content = response.content
                if len(content) > self.settings.WAYBACK_RESPONSE_MAX_BYTES:
                    raise ValueError("Wayback response exceeds configured byte limit")
                if not content:
                    return {"domain": domain, "status": "ok", "count": 0, "paths": [], "error": None, "attempts": attempt + 1}
                data = json.loads(content)
                count, paths = _parse_cdx_rows(data, domain, self.settings.WAYBACK_SAMPLE_PATHS_LIMIT)
                return {"domain": domain, "status": "ok", "count": count, "paths": paths, "error": None, "attempts": attempt + 1}
            except (httpx.TimeoutException, httpx.HTTPError, ValueError, json.JSONDecodeError) as exc:
                last_error = exc
                if attempt + 1 < attempts:
                    await asyncio.sleep(self.settings.WAYBACK_RETRY_BASE_SECONDS * (2 ** attempt))

        status = "timeout" if isinstance(last_error, httpx.TimeoutException) else "error"
        self.logger.warning("Wayback query failed for '%s' after %d attempts: %s", domain, attempts, last_error)
        return {"domain": domain, "status": status, "count": 0, "paths": [], "error": f"{type(last_error).__name__}: {last_error}" if last_error else "unknown error", "attempts": attempts}

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        limit = max(1, self.settings.ARCHIVE_ASSETS_PER_TICK)

        cursor = (
            self.db["assets"]
            .find({"status": "inspected"})
            .sort([("archive_checked_at", 1), ("inspected_at", 1)])
            .limit(limit * 10)
        )
        candidates = await cursor.to_list(length=limit * 10)
        now = datetime.now(timezone.utc)
        refresh_cutoff = now - timedelta(hours=max(1, self.settings.WAYBACK_SUCCESS_REFRESH_HOURS))
        selected: list[dict[str, Any]] = []
        lease_until = now + timedelta(seconds=max(10, self.settings.WAYBACK_LEASE_SECONDS))
        for asset in candidates:
            if not _is_valid_domain(asset.get("domain")):
                continue
            checked_at = ensure_utc(asset.get("archive_checked_at"))
            if asset.get("archive_status") == "ok" and checked_at is not None and checked_at > refresh_cutoff:
                continue
            retry_at = ensure_utc(asset.get("archive_next_retry_at"))
            if retry_at is not None and retry_at > now:
                continue
            claim = await self.db["assets"].update_one(
                {"domain": asset["domain"], "$or": [{"archive_lease_until": None}, {"archive_lease_until": {"$lt": now}}]},
                {"$set": {"archive_lease_until": lease_until, "archive_lease_acquired_at": now}},
            )
            if claim.matched_count:
                selected.append(asset)
            if len(selected) >= limit:
                break
        assets = selected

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
            semaphore = asyncio.Semaphore(max(1, self.settings.WAYBACK_MAX_CONCURRENT_REQUESTS))

            async def bounded_query(asset: dict[str, Any]) -> dict[str, Any]:
                async with semaphore:
                    return await self._query_wayback(client, asset["domain"])

            results = await asyncio.gather(*(bounded_query(asset) for asset in assets))
        finally:
            if owns_client:
                await client.aclose()

        now = datetime.now(timezone.utc)
        total_urls = 0
        for item in results:
            total_urls += item["count"]
            is_success = item["status"] == "ok"
            previous = next(asset for asset in assets if asset["domain"] == item["domain"])
            previous_attempts = int(previous.get("archive_attempts") or 0)
            attempt_total = 0 if is_success else previous_attempts + int(item.get("attempts") or 1)
            retry_at = None if is_success else now + timedelta(
                seconds=min(3600, self.settings.WAYBACK_RETRY_BASE_SECONDS * (2 ** min(attempt_total, 10)))
            )
            await self.db["assets"].update_one(
                {"domain": item["domain"]},
                {
                    "$set": {
                        "archived_urls_count": item["count"],
                        "archived_sample_paths": item["paths"],
                        "archive_status": item["status"],
                        "archive_error": item["error"],
                        "archive_checked_at": now,
                        "archive_attempts": attempt_total,
                        "archive_next_retry_at": retry_at,
                        "archive_lease_until": None,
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
