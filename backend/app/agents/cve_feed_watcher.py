"""Agent 9: Resilient, passive GitHub Security Advisory feed watcher."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from pymongo import UpdateOne

from app.agents.base import BaseAgent
from app.config import Settings

DEFAULT_USER_AGENT = "PhantomSwarm/1.0 (passive-osint)"
_STATE_KEY = "cve_feed_watcher"


def _ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _parse_iso_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return _ensure_utc(value)
    try:
        return _ensure_utc(datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))) if str(value).strip() else None
    except (TypeError, ValueError):
        return None


def _extract_affected_tech(raw: dict[str, Any]) -> list[str]:
    direct = raw.get("affected_tech")
    if isinstance(direct, list):
        return sorted({str(item).strip().lower() for item in direct if str(item).strip()})
    names: set[str] = set()
    for vuln in raw.get("vulnerabilities") or []:
        package = vuln.get("package") if isinstance(vuln, dict) else None
        name = package.get("name") if isinstance(package, dict) else None
        if isinstance(name, str) and name.strip():
            names.add(name.strip().lower())
    return sorted(names)


def _extract_version_ranges(raw: dict[str, Any]) -> dict[str, str]:
    ranges: dict[str, str] = {}
    for vuln in raw.get("vulnerabilities") or []:
        package = vuln.get("package") if isinstance(vuln, dict) else None
        name = package.get("name") if isinstance(package, dict) else None
        version_range = vuln.get("vulnerable_version_range") if isinstance(vuln, dict) else None
        if isinstance(name, str) and name.strip() and isinstance(version_range, str) and version_range.strip():
            ranges[name.strip().lower()] = version_range.strip()[:300]
    return ranges


def _extract_cwes(raw: dict[str, Any]) -> list[str]:
    values: set[str] = set()
    for cwe in raw.get("cwes") or []:
        cwe_id = cwe.get("cwe_id") if isinstance(cwe, dict) else cwe
        if isinstance(cwe_id, str) and cwe_id.strip():
            values.add(cwe_id.strip().upper())
    return sorted(values)


def _extract_cvss(raw: dict[str, Any]) -> tuple[float | None, str | None]:
    cvss = raw.get("cvss") or {}
    if not isinstance(cvss, dict):
        return None, None
    try:
        score = float(cvss["score"]) if cvss.get("score") is not None else None
    except (TypeError, ValueError):
        score = None
    vector = str(cvss.get("vector_string") or "").strip() or None
    return score, vector


class CveFeedWatcherAgent(BaseAgent):
    """Synchronize bounded advisory pages with ETag, retries, and rich evidence."""

    name = "cve_feed_watcher"
    squad = "squad_3"

    def __init__(self, db: Any, settings: Settings | None = None, http_client: httpx.AsyncClient | None = None) -> None:
        super().__init__(db=db, settings=settings)
        self._http_client = http_client

    async def _fetch_page(self, client: httpx.AsyncClient, url: str, headers: dict[str, str]) -> tuple[httpx.Response | None, str | None]:
        attempts = max(1, self.settings.CVE_MAX_RETRIES + 1)
        for attempt in range(attempts):
            try:
                response = await client.get(url, timeout=httpx.Timeout(self.settings.HTTP_TIMEOUT_SECONDS), headers=headers)
                if response.status_code in {429, 500, 502, 503, 504} and attempt + 1 < attempts:
                    retry_after = response.headers.get("retry-after")
                    try:
                        if retry_after:
                            delay = min(60.0, max(0.0, float(retry_after)))
                        elif response.status_code == 429 and response.headers.get("x-ratelimit-reset"):
                            delay = min(60.0, max(0.0, float(response.headers["x-ratelimit-reset"]) - datetime.now(timezone.utc).timestamp()))
                        else:
                            delay = self.settings.CVE_RETRY_BASE_SECONDS * (2 ** attempt)
                    except ValueError:
                        delay = self.settings.CVE_RETRY_BASE_SECONDS * (2 ** attempt)
                    await asyncio.sleep(delay)
                    continue
                if response.status_code == 304:
                    return response, None
                response.raise_for_status()
                if len(response.content) > self.settings.CVE_RESPONSE_MAX_BYTES:
                    return None, "response exceeds configured byte limit"
                return response, None
            except httpx.HTTPError as exc:
                if attempt + 1 >= attempts:
                    return None, f"{type(exc).__name__}: {exc}"
                await asyncio.sleep(self.settings.CVE_RETRY_BASE_SECONDS * (2 ** attempt))
        return None, "retry budget exhausted"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        now = datetime.now(timezone.utc)
        state = await self.db["swarm_state"].find({"state_key": _STATE_KEY}).limit(1).to_list(length=1)
        state_doc = state[0] if state else {}
        last_success = _parse_iso_datetime(state_doc.get("last_fetched_at") or state_doc.get("last_success_at"))
        if last_success and await self.db["cves"].count_documents({}) > 0 and now - last_success < timedelta(hours=max(1, self.settings.CVE_REFRESH_HOURS)):
            return {"skipped": True, "reason": f"Within {self.settings.CVE_REFRESH_HOURS}h refresh window", "cves_upserted": 0, "summary": "Skipped CVE feed refresh (within cooldown)"}

        client = self._http_client or ctx.get("http_client")
        owns_client = client is None
        if owns_client:
            client = httpx.AsyncClient(timeout=httpx.Timeout(self.settings.HTTP_TIMEOUT_SECONDS), follow_redirects=True, headers={"User-Agent": DEFAULT_USER_AGENT})
        headers = {"User-Agent": DEFAULT_USER_AGENT, "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
        if self.settings.GITHUB_TOKEN.strip():
            headers["Authorization"] = f"Bearer {self.settings.GITHUB_TOKEN.strip()}"
        if state_doc.get("etag"):
            headers["If-None-Match"] = str(state_doc["etag"])

        advisories: list[dict[str, Any]] = []
        current_url = self.settings.CVE_FEED_URL
        etag: str | None = None
        not_modified = False
        error: str | None = None
        try:
            for page in range(max(1, self.settings.CVE_MAX_PAGES)):
                response, error = await self._fetch_page(client, current_url, headers if page == 0 else {k: v for k, v in headers.items() if k != "If-None-Match"})
                if response is None:
                    break
                if response.status_code == 304:
                    not_modified = True
                    break
                try:
                    payload = json.loads(response.content)
                except (TypeError, ValueError, json.JSONDecodeError) as exc:
                    error = f"invalid JSON: {exc}"
                    break
                if not isinstance(payload, list):
                    error = f"Expected list from GitHub advisories API, got {type(payload).__name__}"
                    break
                advisories.extend(item for item in payload if isinstance(item, dict))
                etag = response.headers.get("etag") or etag
                next_link = response.links.get("next", {}).get("url")
                if not next_link or len(advisories) >= self.settings.CVE_MAX_ADVISORIES_PER_TICK:
                    break
                current_url = next_link
        finally:
            if owns_client:
                await client.aclose()

        if error:
            await self.db["swarm_state"].update_one({"state_key": _STATE_KEY}, {"$set": {"state_key": _STATE_KEY, "last_attempt_at": now, "last_error": error, "failure_count": int(state_doc.get("failure_count") or 0) + 1}}, upsert=True)
            raise RuntimeError(f"CVE feed refresh failed: {error}")

        if not_modified:
            await self.db["swarm_state"].update_one({"state_key": _STATE_KEY}, {"$set": {"state_key": _STATE_KEY, "last_fetched_at": now, "last_success_at": now, "last_status": 304, "last_error": None, "failure_count": 0}}, upsert=True)
            return {"skipped": True, "not_modified": True, "cves_upserted": 0, "summary": "CVE feed unchanged (ETag 304)"}

        unique: dict[str, dict[str, Any]] = {}
        for item in advisories[:max(1, self.settings.CVE_MAX_ADVISORIES_PER_TICK)]:
            advisory_id = str(item.get("cve_id") or item.get("ghsa_id") or "").strip()
            if advisory_id:
                unique[advisory_id] = item
        ops: list[UpdateOne] = []
        for cve_id, item in unique.items():
            score, vector = _extract_cvss(item)
            withdrawn_at = _parse_iso_datetime(item.get("withdrawn_at"))
            published_at = _parse_iso_datetime(item.get("published_at")) or now
            updated_at = _parse_iso_datetime(item.get("updated_at")) or now
            references = [str(ref.get("url"))[:1000] for ref in item.get("references") or [] if isinstance(ref, dict) and ref.get("url")][:20]
            ops.append(UpdateOne({"cve_id": cve_id}, {"$set": {"cve_id": cve_id, "ghsa_id": item.get("ghsa_id"), "affected_tech": _extract_affected_tech(item), "affected_version_ranges": _extract_version_ranges(item), "severity": str(item.get("severity") or "unknown").strip().lower(), "summary": str(item.get("summary") or "").strip()[:1000], "description": str(item.get("description") or "").strip()[:5000], "cwes": _extract_cwes(item), "cvss_score": score, "cvss_vector": vector, "references": references, "advisory_url": str(item.get("html_url") or "").strip()[:1000] or None, "published_at": published_at, "advisory_updated_at": updated_at, "withdrawn_at": withdrawn_at, "is_withdrawn": withdrawn_at is not None, "source": "github_advisory", "updated_at": now}, "$setOnInsert": {"created_at": now}}, upsert=True))
        result = await self.db["cves"].bulk_write(ops, ordered=False) if ops else None
        await self.db["swarm_state"].update_one({"state_key": _STATE_KEY}, {"$set": {"state_key": _STATE_KEY, "last_fetched_at": now, "last_success_at": now, "last_attempt_at": now, "last_count": len(ops), "last_status": 200, "last_error": None, "failure_count": 0, "etag": etag or state_doc.get("etag")}}, upsert=True)
        return {"skipped": False, "advisories_fetched": len(advisories), "cves_upserted": len(ops), "cves_inserted": result.upserted_count if result else 0, "cves_updated": result.modified_count if result else 0, "summary": f"Synced {len(ops)} advisories from GitHub (new={result.upserted_count if result else 0}, updated={result.modified_count if result else 0})"}
