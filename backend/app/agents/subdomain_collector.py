"""Agent 3: Passive subdomain collector using HackerTarget with crt.sh fallback."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any

import httpx

from app.agents.base import BaseAgent
from app.agents.domain_utils import matches_out_of_scope, normalize_hostname
from app.config import Settings

DEFAULT_USER_AGENT = "PhantomSwarm/1.0 (passive-osint)"
_HACKERTARGET_ERROR_MARKERS: tuple[str, ...] = (
    "error check your search parameter",
    "api count exceeded",
    "no records found",
    "no dns a records found",
)


class SubdomainCollectorAgent(BaseAgent):
    """Picks 2 oldest-checked in-scope root domains and collects subdomains passively."""

    name = "subdomain_collector"
    squad = "squad_1"

    def __init__(
        self,
        db: Any,
        settings: Settings | None = None,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        super().__init__(db=db, settings=settings)
        self._http_client = http_client

    async def _query_hackertarget(
        self,
        client: httpx.AsyncClient,
        domain: str,
    ) -> str:
        url = f"https://api.hackertarget.com/hostsearch/?q={domain}"
        response = await client.get(
            url,
            timeout=httpx.Timeout(self.settings.HACKERTARGET_TIMEOUT_SECONDS),
            headers={"User-Agent": DEFAULT_USER_AGENT},
        )
        response.raise_for_status()
        return response.text or ""

    async def _query_crt_sh(
        self,
        client: httpx.AsyncClient,
        domain: str,
    ) -> list[dict[str, Any]]:
        url = f"https://crt.sh/?q=%.{domain}&output=json"
        response = await client.get(
            url,
            timeout=httpx.Timeout(self.settings.CRT_SH_TIMEOUT_SECONDS),
            headers={"User-Agent": DEFAULT_USER_AGENT},
        )
        response.raise_for_status()
        if not response.content:
            return []
        data = response.json()
        if not isinstance(data, list):
            return []
        return data

    def _filter_subdomains(
        self,
        raw_candidates: list[str],
        root_domain: str,
        out_of_scope_patterns: list[str],
    ) -> list[str]:
        discovered: set[str] = set()
        suffix = f".{root_domain}"

        for raw_name in raw_candidates:
            host = normalize_hostname(raw_name)
            if not host:
                continue
            if host != root_domain and not host.endswith(suffix):
                continue
            if matches_out_of_scope(host, out_of_scope_patterns):
                continue
            discovered.add(host)

        return sorted(discovered)

    def _extract_hackertarget_subdomains(
        self,
        body: str,
        root_domain: str,
        out_of_scope_patterns: list[str],
    ) -> list[str]:
        raw_candidates: list[str] = []

        for line in body.splitlines():
            stripped = line.strip()
            if not stripped:
                continue

            lowered = stripped.lower()
            if lowered.startswith("error") or any(
                marker in lowered for marker in _HACKERTARGET_ERROR_MARKERS
            ):
                self.logger.info(
                    "Ignoring HackerTarget error/info line for '%s': %s",
                    root_domain,
                    stripped,
                )
                continue

            if "," not in stripped:
                continue

            subdomain_part = stripped.split(",", 1)[0].strip()
            if subdomain_part:
                raw_candidates.append(subdomain_part)

        return self._filter_subdomains(raw_candidates, root_domain, out_of_scope_patterns)

    def _extract_subdomains(
        self,
        records: list[dict[str, Any]],
        root_domain: str,
        out_of_scope_patterns: list[str],
    ) -> list[str]:
        raw_candidates: list[str] = []

        for entry in records:
            if not isinstance(entry, dict):
                continue

            name_value = entry.get("name_value")
            if isinstance(name_value, str):
                raw_candidates.extend(name_value.splitlines())
            common_name = entry.get("common_name")
            if isinstance(common_name, str):
                raw_candidates.append(common_name)

        return self._filter_subdomains(raw_candidates, root_domain, out_of_scope_patterns)

    async def _collect_for_domain(
        self,
        client: httpx.AsyncClient,
        root_domain: str,
        out_patterns: list[str],
    ) -> tuple[list[str], str | None, str, str | None, bool]:
        """Try HackerTarget first, falling back to crt.sh on failure or 0 results."""
        ht_error: str | None = None
        try:
            ht_body = await self._query_hackertarget(client, root_domain)
            ht_subdomains = self._extract_hackertarget_subdomains(
                ht_body,
                root_domain,
                out_patterns,
            )
            if ht_subdomains:
                return ht_subdomains, "hackertarget", "ok", None, False
        except httpx.TimeoutException as exc:
            ht_error = f"hackertarget timeout after {self.settings.HACKERTARGET_TIMEOUT_SECONDS}s: {exc}"
            self.logger.warning("HackerTarget timeout for '%s': %s", root_domain, exc)
        except Exception as exc:
            ht_error = f"hackertarget {type(exc).__name__}: {exc}"
            self.logger.warning("HackerTarget query failed for '%s': %s", root_domain, exc)

        # Fallback to crt.sh when HackerTarget returns 0 subdomains or fails.
        try:
            records = await self._query_crt_sh(client, root_domain)
            crt_subdomains = self._extract_subdomains(records, root_domain, out_patterns)
            return crt_subdomains, "crt.sh", "ok", None, True
        except httpx.TimeoutException as exc:
            crt_error = f"crt.sh timeout after {self.settings.CRT_SH_TIMEOUT_SECONDS}s: {exc}"
            self.logger.warning("crt.sh timeout for '%s': %s", root_domain, exc)
            combined_error = f"{ht_error} | {crt_error}" if ht_error else crt_error
            return [], None, "timeout", combined_error, True
        except Exception as exc:
            crt_error = f"crt.sh {type(exc).__name__}: {exc}"
            self.logger.warning("crt.sh query failed for '%s': %s", root_domain, exc)
            combined_error = f"{ht_error} | {crt_error}" if ht_error else crt_error
            return [], None, "error", combined_error, True

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        limit = max(1, self.settings.DOMAINS_PER_TICK)

        cursor = (
            self.db["scope_domains"]
            .find({})
            .sort([("last_checked_at", 1), ("updated_at", 1)])
            .limit(limit)
        )
        target_docs = await cursor.to_list(length=limit)

        if not target_docs:
            ctx["discovered_assets"] = []
            return {
                "domains_checked": 0,
                "subdomains_discovered": 0,
                "domain_results": [],
                "summary": "No in-scope domains available for subdomain collection",
            }

        client = self._http_client or ctx.get("http_client")
        owns_client = client is None
        if owns_client:
            client = httpx.AsyncClient(
                timeout=httpx.Timeout(self.settings.CRT_SH_TIMEOUT_SECONDS),
                follow_redirects=True,
                headers={"User-Agent": DEFAULT_USER_AGENT},
            )

        discovered_assets: list[dict[str, Any]] = []
        seen_subdomains: set[str] = set()
        domain_results: list[dict[str, Any]] = []
        source_counts: dict[str, int] = {"hackertarget": 0, "crt.sh": 0}

        try:
            for idx, scope_doc in enumerate(target_docs):
                if idx > 0 and self.settings.CRT_SH_RATE_LIMIT_SECONDS > 0:
                    await asyncio.sleep(self.settings.CRT_SH_RATE_LIMIT_SECONDS)

                root_domain = scope_doc["domain"]
                program_id = scope_doc.get("program_id", "")
                platform = scope_doc.get("platform", "unknown")
                out_patterns = scope_doc.get("out_of_scope_patterns") or []

                checked_at = datetime.now(timezone.utc)
                (
                    subdomains,
                    source_used,
                    status,
                    error_detail,
                    fallback_used,
                ) = await self._collect_for_domain(client, root_domain, out_patterns)

                if source_used in source_counts:
                    source_counts[source_used] += 1

                await self.db["scope_domains"].update_one(
                    {"domain": root_domain},
                    {
                        "$set": {
                            "last_checked_at": checked_at,
                            "last_status": status,
                            "last_source": source_used,
                            "last_error": error_detail,
                        },
                        "$inc": {"check_count": 1},
                    },
                )

                asset_source = source_used or "crt.sh"
                for sub in subdomains:
                    if sub in seen_subdomains:
                        continue
                    seen_subdomains.add(sub)
                    discovered_assets.append(
                        {
                            "domain": sub,
                            "root_domain": root_domain,
                            "program_id": program_id,
                            "platform": platform,
                            "source": asset_source,
                        }
                    )

                domain_results.append(
                    {
                        "domain": root_domain,
                        "status": status,
                        "source": source_used,
                        "fallback_used": fallback_used,
                        "subdomains_found": len(subdomains),
                        "error": error_detail,
                    }
                )
        finally:
            if owns_client:
                await client.aclose()

        ctx["discovered_assets"] = discovered_assets

        return {
            "domains_checked": len(target_docs),
            "subdomains_discovered": len(discovered_assets),
            "sources": source_counts,
            "domain_results": domain_results,
            "summary": (
                f"Checked {len(target_docs)} root domains -> "
                f"discovered {len(discovered_assets)} unique subdomains "
                f"(hackertarget={source_counts['hackertarget']}, crt.sh={source_counts['crt.sh']})"
            ),
        }
