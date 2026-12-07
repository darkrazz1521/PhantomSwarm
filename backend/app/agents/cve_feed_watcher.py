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


def _parse_kev_date(value: Any, fallback: datetime) -> datetime:
    text = str(value or "").strip()
    if not text:
        return fallback
    try:
        dt = datetime.fromisoformat(text)
        return _ensure_utc(dt)
    except ValueError:
        return fallback


def _kev_affected_tech(item: dict[str, Any]) -> list[str]:
    names: set[str] = set()
    for key in ("product", "vendorProject"):
        val = str(item.get(key) or "").strip().lower()
        if val and val not in {"multiple", "unknown", "n/a"}:
            names.add(val)
    return sorted(names)


class CveFeedWatcherAgent(BaseAgent):
    """Synchronize bounded advisory pages with ETag, retries, rich evidence, and CISA KEV fallback."""

    name = "cve_feed_watcher"
    squad = "squad_3"

    def __init__(self, db: Any, settings: Settings | None = None, http_client: httpx.AsyncClient | None = None) -> None:
        super().__init__(db=db, settings=settings)
        self._http_client = http_client

    async def _fetch_page(
        self,
        client: httpx.AsyncClient,
        url: str,
        headers: dict[str, str],
    ) -> tuple[httpx.Response | None, str | None, int | None]:
        attempts = max(1, self.settings.CVE_MAX_RETRIES + 1)
        last_status: int | None = None
        for attempt in range(attempts):
            try:
                response = await client.get(url, timeout=httpx.Timeout(self.settings.HTTP_TIMEOUT_SECONDS), headers=headers)
                last_status = response.status_code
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
                    return response, None, 304
                response.raise_for_status()
                if len(response.content) > self.settings.CVE_RESPONSE_MAX_BYTES:
                    return None, "response exceeds configured byte limit", response.status_code
                return response, None, response.status_code
            except httpx.HTTPError as exc:
                status_code = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else last_status
                if attempt + 1 >= attempts:
                    return None, f"{type(exc).__name__}: {exc}", status_code
                await asyncio.sleep(self.settings.CVE_RETRY_BASE_SECONDS * (2 ** attempt))
        return None, "retry budget exhausted", last_status

    async def _fetch_cisa_kev_fallback(
        self,
        client: httpx.AsyncClient,
        now: datetime,
    ) -> list[dict[str, Any]]:
        """Fetch latest CISA KEV catalog entries when GitHub Advisories is rate-limited."""
        response = await client.get(
            self.settings.CVE_FALLBACK_KEV_URL,
            timeout=httpx.Timeout(self.settings.HTTP_TIMEOUT_SECONDS),
            headers={"User-Agent": DEFAULT_USER_AGENT, "Accept": "application/json"},
        )
        response.raise_for_status()
        if len(response.content) > self.settings.CVE_RESPONSE_MAX_BYTES:
            raise ValueError("CISA KEV response exceeds configured byte limit")
        payload = json.loads(response.content)
        vulns = payload.get("vulnerabilities") if isinstance(payload, dict) else None
        if not isinstance(vulns, list):
            raise ValueError("Expected 'vulnerabilities' list from CISA KEV feed")

        valid_entries = [entry for entry in vulns if isinstance(entry, dict) and entry.get("cveID")]
        valid_entries.sort(key=lambda entry: str(entry.get("dateAdded") or ""), reverse=True)
        latest = valid_entries[: max(1, self.settings.CVE_FALLBACK_KEV_LIMIT)]
        del payload

        normalized: list[dict[str, Any]] = []
        for entry in latest:
            cve_id = str(entry.get("cveID") or "").strip().upper()
            if not cve_id:
                continue
            ransomware = str(entry.get("knownRansomwareCampaignUse") or "").strip().lower() == "known"
            cwes = [
                str(cwe).strip().upper()
                for cwe in (entry.get("cwes") or [])
                if isinstance(cwe, str) and str(cwe).strip()
            ]
            notes = str(entry.get("notes") or "")
            refs = [tok.rstrip(";,") for tok in notes.split() if tok.startswith(("https://", "http://"))][:10]
            published_at = _parse_kev_date(entry.get("dateAdded"), now)
            normalized.append(
                {
                    "cve_id": cve_id,
                    "ghsa_id": None,
                    "affected_tech": _kev_affected_tech(entry),
                    "affected_version_ranges": {},
                    "severity": "critical" if ransomware else "high",
                    "summary": str(entry.get("vulnerabilityName") or entry.get("shortDescription") or cve_id).strip()[:1000],
                    "description": str(entry.get("shortDescription") or "").strip()[:5000],
                    "cwes": sorted(set(cwes)),
                    "cvss_score": None,
                    "cvss_vector": None,
                    "references": refs,
                    "advisory_url": f"https://nvd.nist.gov/vuln/detail/{cve_id}",
                    "published_at": published_at,
                    "advisory_updated_at": published_at,
                    "withdrawn_at": None,
                    "is_withdrawn": False,
                    "source": "cisa_kev",
                }
            )
        return normalized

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
        last_status: int | None = None
        fallback_items: list[dict[str, Any]] = []
        source_used = "github_advisory"

        try:
            for page in range(max(1, self.settings.CVE_MAX_PAGES)):
                response, error, last_status = await self._fetch_page(client, current_url, headers if page == 0 else {k: v for k, v in headers.items() if k != "If-None-Match"})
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

            if error and (last_status in {403, 429} or "rate limit" in error.lower()):
                self.logger.warning("GitHub advisories rate-limited (%s), switching to CISA KEV fallback", error)
                try:
                    fallback_items = await self._fetch_cisa_kev_fallback(client, now)
                    source_used = "cisa_kev"
                    error = None
                except Exception as fallback_exc:
                    error = f"{error} | CISA KEV fallback failed: {type(fallback_exc).__name__}: {fallback_exc}"
        finally:
            if owns_client:
                await client.aclose()

        if error:
            await self.db["swarm_state"].update_one({"state_key": _STATE_KEY}, {"$set": {"state_key": _STATE_KEY, "last_attempt_at": now, "last_error": error, "failure_count": int(state_doc.get("failure_count") or 0) + 1}}, upsert=True)
            raise RuntimeError(f"CVE feed refresh failed: {error}")

        if not_modified:
            await self.db["swarm_state"].update_one({"state_key": _STATE_KEY}, {"$set": {"state_key": _STATE_KEY, "last_fetched_at": now, "last_success_at": now, "last_status": 304, "last_error": None, "failure_count": 0}}, upsert=True)
            return {"skipped": True, "not_modified": True, "cves_upserted": 0, "summary": "CVE feed unchanged (ETag 304)"}

        ops: list[UpdateOne] = []
        if source_used == "cisa_kev":
            for kev_doc in fallback_items:
                cve_id = kev_doc["cve_id"]
                ops.append(
                    UpdateOne(
                        {"cve_id": cve_id},
                        {
                            "$set": {**kev_doc, "updated_at": now},
                            "$setOnInsert": {"created_at": now},
                        },
                        upsert=True,
                    )
                )
        else:
            unique: dict[str, dict[str, Any]] = {}
            for item in advisories[:max(1, self.settings.CVE_MAX_ADVISORIES_PER_TICK)]:
                advisory_id = str(item.get("cve_id") or item.get("ghsa_id") or "").strip()
                if advisory_id:
                    unique[advisory_id] = item
            for cve_id, item in unique.items():
                score, vector = _extract_cvss(item)
                withdrawn_at = _parse_iso_datetime(item.get("withdrawn_at"))
                published_at = _parse_iso_datetime(item.get("published_at")) or now
                updated_at = _parse_iso_datetime(item.get("updated_at")) or now
                references = [str(ref.get("url"))[:1000] for ref in item.get("references") or [] if isinstance(ref, dict) and ref.get("url")][:20]
                ops.append(UpdateOne({"cve_id": cve_id}, {"$set": {"cve_id": cve_id, "ghsa_id": item.get("ghsa_id"), "affected_tech": _extract_affected_tech(item), "affected_version_ranges": _extract_version_ranges(item), "severity": str(item.get("severity") or "unknown").strip().lower(), "summary": str(item.get("summary") or "").strip()[:1000], "description": str(item.get("description") or "").strip()[:5000], "cwes": _extract_cwes(item), "cvss_score": score, "cvss_vector": vector, "references": references, "advisory_url": str(item.get("html_url") or "").strip()[:1000] or None, "published_at": published_at, "advisory_updated_at": updated_at, "withdrawn_at": withdrawn_at, "is_withdrawn": withdrawn_at is not None, "source": "github_advisory", "updated_at": now}, "$setOnInsert": {"created_at": now}}, upsert=True))

        result = await self.db["cves"].bulk_write(ops, ordered=False) if ops else None
        await self.db["swarm_state"].update_one({"state_key": _STATE_KEY}, {"$set": {"state_key": _STATE_KEY, "last_fetched_at": now, "last_success_at": now, "last_attempt_at": now, "last_count": len(ops), "last_status": 200, "last_source": source_used, "last_error": None, "failure_count": 0, "etag": etag or state_doc.get("etag")}}, upsert=True)
        inserted = result.upserted_count if result else 0
        updated = result.modified_count if result else 0
        source_label = "CISA KEV fallback" if source_used == "cisa_kev" else "GitHub"
        return {
            "skipped": False,
            "source": source_used,
            "fallback_used": source_used == "cisa_kev",
            "advisories_fetched": len(fallback_items) if source_used == "cisa_kev" else len(advisories),
            "cves_upserted": len(ops),
            "cves_inserted": inserted,
            "cves_updated": updated,
            "summary": f"Synced {len(ops)} advisories from {source_label} (new={inserted}, updated={updated})",
        }
