"""Agent 7: Passive historical URL collector querying the Wayback Machine CDX API."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx

from app.agents.base import BaseAgent, ensure_utc, get_hunting_preferences
from app.config import Settings
from app.utils.js_intel import is_html_content
from app.utils.wayback_miner import classify_wayback_urls

DEFAULT_USER_AGENT = "PhantomSwarm/1.0 (passive-osint)"
_SENSITIVE_QUERY_KEYS = frozenset({"access_token", "apikey", "api_key", "auth", "authorization", "key", "password", "secret", "token"})
_MAX_SENSITIVE_RECHECKS = 3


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


def _parse_cdx_rows(payload: Any, domain: str, sample_limit: int = 20) -> tuple[int, list[str], list[str]]:
    """Extract unique archived URL count, sample paths, and scoped full URLs from CDX JSON."""
    if not isinstance(payload, list) or not payload:
        return 0, [], []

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

    return len(unique_urls), unique_paths[:max(1, sample_limit)], unique_urls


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

    async def _recheck_sensitive_urls(
        self,
        client: httpx.AsyncClient,
        urls: list[str],
    ) -> list[dict[str, Any]]:
        """Read-only re-check of up to 3 archived sensitive file URLs, rejecting HTML soft-404s."""
        live_hits: list[dict[str, Any]] = []
        timeout = httpx.Timeout(max(1.0, self.settings.ARTIFACT_PROBE_TIMEOUT_SECONDS))
        for raw_url in urls[:_MAX_SENSITIVE_RECHECKS]:
            try:
                async with client.stream(
                    "GET",
                    raw_url,
                    timeout=timeout,
                    headers={"User-Agent": DEFAULT_USER_AGENT},
                    follow_redirects=False,
                ) as resp:
                    if resp.status_code != 200:
                        continue
                    chunks = bytearray()
                    async for chunk in resp.aiter_bytes(chunk_size=16384):
                        if len(chunks) >= 32768:
                            break
                        chunks.extend(chunk[: 32768 - len(chunks)])
                    text = bytes(chunks).decode(resp.encoding or "utf-8", errors="replace")
                    ct = resp.headers.get("content-type", "")
                    if is_html_content(ct, text) or not text.strip():
                        continue
                    live_hits.append(
                        {
                            "url": raw_url,
                            "status_code": 200,
                            "content_type": ct[:80],
                            "repro_cmd": f"curl -iL '{raw_url}'",
                        }
                    )
            except Exception:
                continue
        return live_hits

    async def _query_wayback(
        self,
        client: httpx.AsyncClient,
        domain: str,
        *,
        enable_deep_recon: bool = True,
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
                    return {"domain": domain, "status": "ok", "count": 0, "paths": [], "wayback_intel": classify_wayback_urls([], domain), "error": None, "attempts": attempt + 1}
                data = json.loads(content)
                count, paths, full_urls = _parse_cdx_rows(data, domain, self.settings.WAYBACK_SAMPLE_PATHS_LIMIT)
                wayback_intel = classify_wayback_urls(full_urls, domain)
                if enable_deep_recon and wayback_intel["sensitive_file_urls"]:
                    wayback_intel["live_sensitive_files"] = await self._recheck_sensitive_urls(
                        client, wayback_intel["sensitive_file_urls"]
                    )
                return {"domain": domain, "status": "ok", "count": count, "paths": paths, "wayback_intel": wayback_intel, "error": None, "attempts": attempt + 1}
            except (httpx.TimeoutException, httpx.HTTPError, ValueError, json.JSONDecodeError) as exc:
                last_error = exc
                if attempt + 1 < attempts:
                    await asyncio.sleep(self.settings.WAYBACK_RETRY_BASE_SECONDS * (2 ** attempt))

        status = "timeout" if isinstance(last_error, httpx.TimeoutException) else "error"
        self.logger.warning("Wayback query failed for '%s' after %d attempts: %s", domain, attempts, last_error)
        return {"domain": domain, "status": status, "count": 0, "paths": [], "wayback_intel": None, "error": f"{type(last_error).__name__}: {last_error}" if last_error else "unknown error", "attempts": attempts}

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

        prefs = await get_hunting_preferences(self.db, self.settings)
        enable_deep_recon = prefs["enable_deep_recon_probes"]
        try:
            semaphore = asyncio.Semaphore(max(1, self.settings.WAYBACK_MAX_CONCURRENT_REQUESTS))

            async def bounded_query(asset: dict[str, Any]) -> dict[str, Any]:
                async with semaphore:
                    return await self._query_wayback(
                        client,
                        asset["domain"],
                        enable_deep_recon=enable_deep_recon,
                    )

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
            set_fields: dict[str, Any] = {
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
            if item.get("wayback_intel") is not None:
                set_fields["wayback_intel"] = item["wayback_intel"]
            await self.db["assets"].update_one(
                {"domain": item["domain"]},
                {"$set": set_fields},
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
