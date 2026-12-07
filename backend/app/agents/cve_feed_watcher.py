"""Agent 9: Public GitHub Security Advisory feed watcher (runs once every 6 hours)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from pymongo import UpdateOne

from app.agents.base import BaseAgent
from app.config import Settings

DEFAULT_USER_AGENT = "PhantomSwarm/1.0 (passive-osint)"
_STATE_KEY = "cve_feed_watcher"


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _parse_iso_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return _ensure_utc(value)
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        return _ensure_utc(parsed)
    except ValueError:
        return None


def _extract_affected_tech(raw_advisory: dict[str, Any]) -> list[str]:
    if isinstance(raw_advisory.get("affected_tech"), list):
        return sorted(
            {
                str(item).strip().lower()
                for item in raw_advisory["affected_tech"]
                if isinstance(item, str) and item.strip()
            }
        )

    packages: set[str] = set()
    vulns = raw_advisory.get("vulnerabilities")
    if isinstance(vulns, list):
        for vuln in vulns:
            if not isinstance(vuln, dict):
                continue
            pkg = vuln.get("package")
            if isinstance(pkg, dict):
                name = pkg.get("name")
                if isinstance(name, str) and name.strip():
                    packages.add(name.strip().lower())
    return sorted(packages)


class CveFeedWatcherAgent(BaseAgent):
    """Fetches latest 20 high/critical GitHub advisories once per 6 hours."""

    name = "cve_feed_watcher"
    squad = "squad_3"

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
        now = datetime.now(timezone.utc)
        refresh_window = timedelta(hours=max(1, self.settings.CVE_REFRESH_HOURS))

        state_doc = (
            await self.db["swarm_state"]
            .find({"state_key": _STATE_KEY})
            .limit(1)
            .to_list(length=1)
        )
        existing_cves_count = await self.db["cves"].count_documents({})

        if state_doc and existing_cves_count > 0:
            last_fetched = _parse_iso_datetime(state_doc[0].get("last_fetched_at"))
            if last_fetched is not None and (now - last_fetched) < refresh_window:
                return {
                    "skipped": True,
                    "reason": f"Within {self.settings.CVE_REFRESH_HOURS}h refresh window",
                    "cves_upserted": 0,
                    "summary": "Skipped CVE feed refresh (within 6h cooldown)",
                }

        client = self._http_client or ctx.get("http_client")
        owns_client = client is None
        if owns_client:
            client = httpx.AsyncClient(
                timeout=httpx.Timeout(self.settings.HTTP_TIMEOUT_SECONDS),
                follow_redirects=True,
                headers={"User-Agent": DEFAULT_USER_AGENT},
            )

        req_headers = {
            "User-Agent": DEFAULT_USER_AGENT,
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        github_token = self.settings.GITHUB_TOKEN.strip()
        if github_token:
            req_headers["Authorization"] = f"Bearer {github_token}"

        try:
            response = await client.get(
                self.settings.CVE_FEED_URL,
                timeout=httpx.Timeout(self.settings.HTTP_TIMEOUT_SECONDS),
                headers=req_headers,
            )
            response.raise_for_status()
            advisories = response.json()
        finally:
            if owns_client:
                await client.aclose()

        if not isinstance(advisories, list):
            raise ValueError(
                f"Expected list from GitHub advisories API, got {type(advisories).__name__}"
            )

        ops: list[UpdateOne] = []
        for item in advisories[:20]:
            if not isinstance(item, dict):
                continue
            cve_id = str(item.get("cve_id") or item.get("ghsa_id") or "").strip()
            if not cve_id:
                continue

            affected_tech = _extract_affected_tech(item)
            severity = str(item.get("severity") or "high").strip().lower()
            summary = str(item.get("summary") or "").strip()[:1000]
            published_at = _parse_iso_datetime(item.get("published_at")) or now

            ops.append(
                UpdateOne(
                    {"cve_id": cve_id},
                    {
                        "$set": {
                            "cve_id": cve_id,
                            "ghsa_id": item.get("ghsa_id"),
                            "affected_tech": affected_tech,
                            "severity": severity,
                            "summary": summary,
                            "published_at": published_at,
                            "updated_at": now,
                        },
                        "$setOnInsert": {"created_at": now},
                    },
                    upsert=True,
                )
            )

        inserted_count = 0
        modified_count = 0
        if ops:
            bulk_res = await self.db["cves"].bulk_write(ops, ordered=False)
            inserted_count = bulk_res.upserted_count
            modified_count = bulk_res.modified_count

        await self.db["swarm_state"].update_one(
            {"state_key": _STATE_KEY},
            {
                "$set": {
                    "state_key": _STATE_KEY,
                    "last_fetched_at": now,
                    "last_count": len(ops),
                }
            },
            upsert=True,
        )

        return {
            "skipped": False,
            "advisories_fetched": len(advisories),
            "cves_upserted": len(ops),
            "cves_inserted": inserted_count,
            "cves_updated": modified_count,
            "summary": (
                f"Synced {len(ops)} advisories from GitHub "
                f"(new={inserted_count}, updated={modified_count})"
            ),
        }
