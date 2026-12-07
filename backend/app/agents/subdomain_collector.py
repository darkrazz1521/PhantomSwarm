"""Agent 3: Passive subdomain collector using HackerTarget with crt.sh fallback."""

from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone
from typing import Any

import httpx

from app.agents.base import BaseAgent, get_hunting_preferences
from app.agents.domain_utils import matches_out_of_scope, normalize_hostname
from app.config import Settings

DEFAULT_USER_AGENT = "PhantomSwarm/1.0 (passive-osint)"
_FAST_FAIL_CRT_STATUSES = frozenset({502, 503})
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
        response = await self._get_with_retry(
            client,
            url,
            self.settings.HACKERTARGET_TIMEOUT_SECONDS,
            "hackertarget",
        )
        return response.text or ""

    async def _query_crt_sh(
        self,
        client: httpx.AsyncClient,
        domain: str,
    ) -> list[dict[str, Any]]:
        url = f"https://crt.sh/?q=%.{domain}&output=json"
        response = await self._get_with_retry(
            client,
            url,
            self.settings.CRT_SH_TIMEOUT_SECONDS,
            "crt.sh",
        )
        if not response.content:
            return []
        data = response.json()
        if not isinstance(data, list):
            return []
        return data[: self.settings.MAX_CRT_RECORDS_PER_DOMAIN]

    async def _get_with_retry(self, client: httpx.AsyncClient, url: str, timeout_seconds: float, source: str) -> httpx.Response:
        if source == "crt.sh":
            retries = max(0, min(self.settings.CRT_SH_MAX_RETRIES, self.settings.SUBDOMAIN_SOURCE_MAX_RETRIES))
            rate_limit = self.settings.CRT_SH_RATE_LIMIT_SECONDS
        else:
            retries = max(0, self.settings.SUBDOMAIN_SOURCE_MAX_RETRIES)
            rate_limit = self.settings.HACKERTARGET_RATE_LIMIT_SECONDS
        for attempt in range(retries + 1):
            if rate_limit > 0:
                await asyncio.sleep(rate_limit if attempt == 0 else 0)
            try:
                response = await client.get(url, timeout=httpx.Timeout(timeout_seconds), headers={"User-Agent": DEFAULT_USER_AGENT})
                declared = response.headers.get("content-length")
                if declared and int(declared) > self.settings.SUBDOMAIN_RESPONSE_MAX_BYTES:
                    raise ValueError(f"{source} response exceeds byte limit")
                if len(response.content) > self.settings.SUBDOMAIN_RESPONSE_MAX_BYTES:
                    raise ValueError(f"{source} response exceeds byte limit")
                response.raise_for_status()
                return response
            except (httpx.HTTPError, ValueError) as exc:
                if (
                    source == "crt.sh"
                    and isinstance(exc, httpx.HTTPStatusError)
                    and exc.response.status_code in _FAST_FAIL_CRT_STATUSES
                ):
                    raise
                if attempt >= retries:
                    raise
                await asyncio.sleep(self.settings.SUBDOMAIN_SOURCE_RETRY_BASE_SECONDS * (2 ** attempt))
        raise RuntimeError("unreachable")

    def _filter_subdomains(
        self,
        raw_candidates: list[str],
        root_domain: str,
        out_of_scope_patterns: list[str],
        include_apex: bool,
    ) -> list[str]:
        discovered: set[str] = set()
        suffix = f".{root_domain}"

        for raw_name in raw_candidates:
            host = normalize_hostname(raw_name)
            if not host:
                continue
            if host == root_domain and not include_apex:
                continue
            if host != root_domain and not host.endswith(suffix):
                continue
            if matches_out_of_scope(host, out_of_scope_patterns):
                continue
            discovered.add(host)

        return sorted(discovered)[: self.settings.MAX_SUBDOMAINS_PER_DOMAIN]

    def _extract_hackertarget_subdomains(
        self,
        body: str,
        root_domain: str,
        out_of_scope_patterns: list[str],
        include_apex: bool,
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

        return self._filter_subdomains(raw_candidates, root_domain, out_of_scope_patterns, include_apex)

    def _extract_subdomains(
        self,
        records: list[dict[str, Any]],
        root_domain: str,
        out_of_scope_patterns: list[str],
        include_apex: bool,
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

        return self._filter_subdomains(raw_candidates, root_domain, out_of_scope_patterns, include_apex)

    async def _collect_for_domain(
        self,
        client: httpx.AsyncClient,
        root_domain: str,
        out_patterns: list[str],
        include_apex: bool,
        *,
        is_wildcard: bool = True,
    ) -> tuple[list[str], str | None, str, str | None, bool]:
        """Run HackerTarget and crt.sh concurrently (skipping crt.sh wildcard enum for exact hosts)."""
        async def _run_ht() -> tuple[list[str], str | None]:
            try:
                ht_body = await self._query_hackertarget(client, root_domain)
                subs = self._extract_hackertarget_subdomains(
                    ht_body,
                    root_domain,
                    out_patterns,
                    include_apex,
                )
                return subs, None
            except httpx.TimeoutException as exc:
                err = f"hackertarget timeout after {self.settings.HACKERTARGET_TIMEOUT_SECONDS}s: {exc}"
                self.logger.warning("HackerTarget timeout for '%s': %s", root_domain, exc)
                return [], err
            except Exception as exc:
                err = f"hackertarget {type(exc).__name__}: {exc}"
                self.logger.warning("HackerTarget query failed for '%s': %s", root_domain, exc)
                return [], err

        async def _run_crt() -> tuple[list[str], str | None, str]:
            try:
                records = await self._query_crt_sh(client, root_domain)
                subs = self._extract_subdomains(records, root_domain, out_patterns, include_apex)
                return subs, None, "ok"
            except httpx.TimeoutException as exc:
                err = f"crt.sh timeout after {self.settings.CRT_SH_TIMEOUT_SECONDS}s: {exc}"
                self.logger.warning("crt.sh timeout for '%s': %s", root_domain, exc)
                return [], err, "timeout"
            except Exception as exc:
                err = f"crt.sh {type(exc).__name__}: {exc}"
                self.logger.warning("crt.sh query failed for '%s': %s", root_domain, exc)
                return [], err, "error"

        if not is_wildcard:
            ht_subdomains, ht_error = await _run_ht()
            exact_hosts: list[str] = []
            if include_apex and not matches_out_of_scope(root_domain, out_patterns):
                exact_hosts = self._filter_subdomains([root_domain], root_domain, out_patterns, include_apex=True)
            merged = sorted(set(ht_subdomains) | set(exact_hosts))[: self.settings.MAX_SUBDOMAINS_PER_DOMAIN]
            if merged:
                return merged, "hackertarget" if ht_subdomains else "scope_exact", "ok", ht_error, False
            return [], None, "timeout" if ht_error and "timeout" in ht_error.lower() else "ok", ht_error, False

        (ht_subdomains, ht_error), (crt_subdomains, crt_error, crt_status) = await asyncio.gather(
            _run_ht(),
            _run_crt(),
        )
        errors = [err for err in (ht_error, crt_error) if err]
        combined_error = " | ".join(errors) if errors else None

        if ht_subdomains or crt_subdomains:
            merged = sorted(set(ht_subdomains) | set(crt_subdomains))[: self.settings.MAX_SUBDOMAINS_PER_DOMAIN]
            primary = "hackertarget" if ht_subdomains else "crt.sh"
            fallback_used = bool(ht_error or (not ht_subdomains and crt_subdomains))
            return merged, primary, "ok", combined_error, fallback_used

        if crt_error is None:
            return [], "crt.sh" if ht_error else "hackertarget", "ok", combined_error, bool(ht_error)

        return [], None, crt_status, combined_error, True

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        limit = max(1, self.settings.DOMAINS_PER_TICK)

        prefs = await get_hunting_preferences(self.db, self.settings)
        eligible_programs = await self.db["programs"].find(
            {"eligible_for_recon": True},
            {"_id": 0, "program_id": 1, "offers_bounties": 1},
        ).to_list(length=5000)
        bounty_by_program: dict[str, bool] = {
            str(row["program_id"]): bool(row.get("offers_bounties", False))
            for row in eligible_programs
            if row.get("program_id")
        }
        eligible_program_ids = list(bounty_by_program.keys())
        base_filter: dict[str, Any] = {
            "program_id": {"$in": eligible_program_ids},
            "is_active": {"$ne": False},
        }
        scope_query: dict[str, Any] = base_filter
        if prefs["bounty_only_mode"]:
            paid_program_ids = [pid for pid, is_paid in bounty_by_program.items() if is_paid]
            paid_or: list[dict[str, Any]] = [{"offers_bounties": True}]
            if paid_program_ids:
                paid_or.append({"program_id": {"$in": paid_program_ids}})
            paid_filter: dict[str, Any] = {"$and": [base_filter, {"$or": paid_or}]}
            if await self.db["scope_domains"].count_documents(paid_filter) > 0:
                scope_query = paid_filter

        cursor = (
            self.db["scope_domains"]
            .find(scope_query)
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
        seen_subdomains: set[tuple[str, str]] = set()
        domain_results: list[dict[str, Any]] = []
        source_counts: dict[str, int] = {"hackertarget": 0, "crt.sh": 0}

        try:
            for idx, scope_doc in enumerate(target_docs):
                root_domain = scope_doc["domain"]
                program_id = scope_doc.get("program_id", "")
                platform = scope_doc.get("platform", "unknown")
                out_patterns = scope_doc.get("out_of_scope_patterns") or []
                include_apex = bool(scope_doc.get("include_apex"))
                is_wildcard = bool(scope_doc.get("is_wildcard", True))
                offers_bounties = bool(
                    scope_doc.get("offers_bounties", bounty_by_program.get(program_id, False))
                )

                checked_at = datetime.now(timezone.utc)
                (
                    subdomains,
                    source_used,
                    status,
                    error_detail,
                    fallback_used,
                ) = await self._collect_for_domain(
                    client,
                    root_domain,
                    out_patterns,
                    include_apex,
                    is_wildcard=is_wildcard,
                )

                if source_used in source_counts:
                    source_counts[source_used] += 1

                await self.db["scope_domains"].update_one(
                    {"program_id": program_id, "domain": root_domain},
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
                    scope_key = (program_id, sub)
                    if scope_key in seen_subdomains:
                        continue
                    seen_subdomains.add(scope_key)
                    discovered_assets.append(
                        {
                            "domain": sub,
                            "root_domain": root_domain,
                            "program_id": program_id,
                            "platform": platform,
                            "offers_bounties": offers_bounties,
                            "source": asset_source,
                            "sources": [source_used] if source_used else [],
                            "observed_at": checked_at,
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
