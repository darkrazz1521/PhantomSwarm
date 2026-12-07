"""Agent 10: Matches asset tech_stack keywords against stored CVE advisories."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from app.agents.base import BaseAgent
from app.agents.finding_utils import insert_deduplicated_findings

_VERSION_TERM_RE = re.compile(r"^\s*(<=|>=|<|>|=)?\s*v?([0-9]+(?:\.[0-9]+){0,3})\s*$")

# Canonical fingerprint name -> equivalent advisory package/keyword aliases.
_TECH_ALIASES: dict[str, frozenset[str]] = {
    "nginx": frozenset({"nginx"}),
    "openresty": frozenset({"openresty"}),
    "apache": frozenset({"apache", "httpd", "apache2", "apache-http-server"}),
    "microsoft iis": frozenset({"iis", "microsoft-iis", "asp.net", "microsoft.aspnetcore"}),
    "litespeed": frozenset({"litespeed", "openlitespeed"}),
    "caddy": frozenset({"caddy", "github.com/caddyserver/caddy"}),
    "next.js": frozenset({"next", "nextjs", "next.js"}),
    "nuxt.js": frozenset({"nuxt", "nuxtjs", "nuxt.js"}),
    "gatsby": frozenset({"gatsby"}),
    "sveltekit": frozenset({"sveltekit", "@sveltejs/kit"}),
    "angular": frozenset({"angular", "@angular/core", "@angular/common"}),
    "react": frozenset({"react", "react-dom"}),
    "vue.js": frozenset({"vue", "vuejs", "vue.js"}),
    "wordpress": frozenset({"wordpress"}),
    "drupal": frozenset({"drupal", "drupal/core"}),
    "jquery": frozenset({"jquery"}),
    "bootstrap": frozenset({"bootstrap"}),
    "express": frozenset({"express", "expressjs"}),
    "php": frozenset({"php"}),
    "ruby on rails": frozenset({"rails", "ruby-on-rails", "actionpack"}),
    "django": frozenset({"django"}),
}
_EDGE_TECH_LOWER = frozenset(
    {
        "cloudflare",
        "aws cloudfront",
        "aws s3",
        "fastly",
        "akamai",
        "vercel",
        "netlify",
        "envoy",
        "varnish",
    }
)
_HIGH_SIGNAL_UNCONFIRMED_SEVS = frozenset({"critical", "high"})


def _eligible_technologies(asset: dict[str, Any]) -> list[dict[str, Any]]:
    """Return application fingerprints that are safe to correlate with CVEs."""
    structured = asset.get("tech_fingerprints") or []
    if structured:
        return [
            item
            for item in structured
            if isinstance(item, dict)
            and item.get("name")
            and item.get("category") == "application"
            and (
                item.get("confidence") == "high"
                or (
                    item.get("confidence") == "medium"
                    and bool(str(item.get("version") or "").strip())
                )
            )
        ]
    # Historical documents predate evidence-bearing fingerprints; skip edge stacks.
    return [
        {"name": str(name), "version": None, "evidence": ["legacy tech_stack"], "is_legacy": True}
        for name in asset.get("tech_stack") or []
        if str(name).strip() and str(name).strip().lower() not in _EDGE_TECH_LOWER
    ]


def _version_in_range(version: str | None, version_range: Any) -> bool | None:
    """Check simple advisory comparators, or return None when not comparable."""
    if not version or not isinstance(version_range, str) or not version_range.strip():
        return None
    parsed_version = _VERSION_TERM_RE.match(version)
    if not parsed_version:
        return None
    actual = tuple(int(part) for part in parsed_version.group(2).split("."))

    def normalize(parts: tuple[int, ...]) -> tuple[int, ...]:
        return parts + (0,) * (4 - len(parts))

    actual = normalize(actual)
    comparable = False
    for term in version_range.split(","):
        match = _VERSION_TERM_RE.match(term)
        if not match:
            return None
        comparable = True
        operator = match.group(1) or "="
        expected = normalize(tuple(int(part) for part in match.group(2).split(".")))
        if operator == "<" and not actual < expected:
            return False
        if operator == "<=" and not actual <= expected:
            return False
        if operator == ">" and not actual > expected:
            return False
        if operator == ">=" and not actual >= expected:
            return False
        if operator == "=" and actual != expected:
            return False
    return True if comparable else None


def _match_tech_keyword(tech: str, affected_list: list[str]) -> str | None:
    """Return matching affected keyword if an asset tech matches a CVE affected_tech item."""
    tech_lower = tech.strip().lower()
    if not tech_lower:
        return None

    aliases = set(_TECH_ALIASES.get(tech_lower, {tech_lower}))
    aliases.add(tech_lower)

    for raw_pkg in affected_list:
        pkg = str(raw_pkg).strip().lower()
        if not pkg:
            continue
        if pkg in aliases:
            return raw_pkg
    return None


class TechCveMatcherAgent(BaseAgent):
    """Cross-references assets.tech_stack with cves.affected_tech into raw findings."""

    name = "tech_cve_matcher"
    squad = "squad_3"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        assets = await (
            self.db["assets"]
            .find(
                {"status": "inspected"},
                {"_id": 0, "domain": 1, "program_id": 1, "tech_stack": 1, "tech_fingerprints": 1},
            )
            .sort([("inspected_at", -1), ("domain", 1)])
            .to_list(length=max(1, self.settings.MAX_CVE_MATCH_ASSETS_PER_TICK))
        )
        cves = await (
            self.db["cves"]
            .find(
                {"is_withdrawn": {"$ne": True}},
                {
                    "_id": 0,
                    "cve_id": 1,
                    "affected_tech": 1,
                    "severity": 1,
                    "summary": 1,
                    "cvss_score": 1,
                    "cvss_vector": 1,
                    "cwes": 1,
                    "advisory_url": 1,
                    "vulnerable_version_range": 1,
                    "affected_version_ranges": 1,
                },
            )
            .sort([("published_at", -1), ("cve_id", 1)])
            .to_list(length=max(1, self.settings.MAX_CVE_MATCH_ADVISORIES_PER_TICK))
        )

        if not assets or not cves:
            return {
                "assets_evaluated": 0,
                "cves_evaluated": len(cves),
                "findings_created": 0,
                "duplicates_skipped": 0,
                "summary": "No fingerprinted assets or CVEs to correlate",
            }

        # `assets.program_id` is a legacy primary owner.  The scope relation is
        # authoritative whenever the same host belongs to several programs.
        domains = [str(asset.get("domain") or "") for asset in assets if asset.get("domain")]
        owners_by_domain: dict[str, list[str]] = {}
        if domains:
            active_scopes = await self.db["asset_scopes"].find(
                {"asset_domain": {"$in": domains}, "is_active": True},
                {"_id": 0, "asset_domain": 1, "program_id": 1},
            ).to_list(length=max(1, len(domains) * 20))
            for scope in active_scopes:
                domain = str(scope.get("asset_domain") or "")
                program_id = str(scope.get("program_id") or "")
                if domain and program_id:
                    owners_by_domain.setdefault(domain, []).append(program_id)

        now = datetime.now(timezone.utc)
        candidates: list[dict[str, Any]] = []
        assets_with_tech = 0
        unversioned_skipped = 0
        unconfirmed_per_asset_tech: dict[tuple[str, str], int] = {}
        max_unconfirmed_per_tech = max(
            1, int(getattr(self.settings, "CVE_UNCONFIRMED_MAX_PER_TECH", 3))
        )

        # Sort advisories so higher-severity / higher-CVSS entries fill the unconfirmed cap first.
        sev_order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
        ordered_cves = sorted(
            cves,
            key=lambda c: (
                sev_order.get(str(c.get("severity") or "low").lower(), 4),
                -(float(c.get("cvss_score") or 0.0)),
                str(c.get("cve_id") or ""),
            ),
        )

        for asset in assets:
            eligible = _eligible_technologies(asset)
            if self.settings.CVE_MATCH_REQUIRE_VERSION:
                unversioned_skipped += sum(1 for item in eligible if not str(item.get("version") or "").strip())
                eligible = [item for item in eligible if str(item.get("version") or "").strip()]
            if not eligible:
                continue
            assets_with_tech += 1
            domain = asset["domain"]
            program_ids = sorted(set(owners_by_domain.get(domain) or [str(asset.get("program_id") or "")]))
            program_ids = [program_id for program_id in program_ids if program_id]
            if not program_ids:
                continue

            for cve in ordered_cves:
                cve_id = str(cve.get("cve_id") or "").strip()
                if not cve_id:
                    continue
                raw_affected = cve.get("affected_tech") or []
                affected_list = (
                    [raw_affected] if isinstance(raw_affected, str) else list(raw_affected)
                )

                matched_pairs: list[tuple[str, str]] = []
                for tech in eligible:
                    matched_pkg = _match_tech_keyword(str(tech["name"]), affected_list)
                    if matched_pkg:
                        matched_pairs.append((str(tech["name"]), matched_pkg))

                if not matched_pairs:
                    continue

                matched_names = {tech for tech, _ in matched_pairs}
                matched_details = [item for item in eligible if str(item["name"]) in matched_names]
                ranges = cve.get("affected_version_ranges") or {}
                version_checks = []
                for item in matched_details:
                    matched_package = next(
                        package for technology, package in matched_pairs
                        if technology == str(item["name"])
                    )
                    version_range = ranges.get(str(matched_package).lower(), cve.get("vulnerable_version_range"))
                    version_checks.append(
                        {
                            "technology": item["name"],
                            "detected_version": item.get("version"),
                            "advisory_range": version_range,
                            "in_range": _version_in_range(item.get("version"), version_range),
                        }
                    )
                # If a comparable advisory range proves every detected version
                # safe, do not emit a misleading potential-exposure finding.
                if version_checks and all(check["in_range"] is False for check in version_checks):
                    continue

                confirmed_version = bool(version_checks) and all(check["in_range"] is True for check in version_checks)
                raw_sev = str(cve.get("severity") or "high").strip().lower()

                if not confirmed_version:
                    # Without confirmed version match, keep only high-signal advisories
                    # and cap per (domain, tech) to avoid noise floods.
                    if raw_sev not in _HIGH_SIGNAL_UNCONFIRMED_SEVS:
                        unversioned_skipped += 1
                        continue
                    primary_tech = sorted(matched_names)[0].lower()
                    cap_key = (str(domain).lower(), primary_tech)
                    if unconfirmed_per_asset_tech.get(cap_key, 0) >= max_unconfirmed_per_tech:
                        unversioned_skipped += 1
                        continue
                    unconfirmed_per_asset_tech[cap_key] = unconfirmed_per_asset_tech.get(cap_key, 0) + 1

                needs_version_check = not confirmed_version
                matched_tech_str = ", ".join(sorted({t for t, _ in matched_pairs}))
                for program_id in program_ids:
                    candidates.append(
                        {
                        "asset_domain": domain,
                        "program_id": program_id,
                        "finding_type": "cve_match",
                        "cve_id": cve_id,
                        "dedup_key": f"cve:{cve_id}:program:{program_id}",
                        "title": f"Potential {cve_id} exposure ({matched_tech_str})",
                        "needs_version_check": needs_version_check,
                        "evidence": {
                            "matched_tech": matched_tech_str,
                            "asset_tech_stack": [item["name"] for item in eligible],
                            "fingerprint_evidence": matched_details,
                            "version_checks": version_checks,
                            "match_confidence": "version_confirmed" if confirmed_version else "technology_only",
                            "needs_version_check": needs_version_check,
                            "requires_manual_version_validation": needs_version_check,
                            "cve_affected_tech": affected_list,
                            "cve_summary": cve.get("summary", ""),
                            "cve_cvss_score": cve.get("cvss_score"),
                            "cve_cvss_vector": cve.get("cvss_vector"),
                            "cve_cwes": cve.get("cwes") or [],
                            "advisory_url": cve.get("advisory_url"),
                        },
                        "severity": raw_sev,
                        "status": "raw",
                        "llm_reasoning": None,
                        "created_at": now,
                        }
                    )

        created, skipped = await insert_deduplicated_findings(self.db, candidates)

        # Withdrawn advisories must not remain open as untouched raw findings.
        withdrawn = await self.db["cves"].find(
            {"is_withdrawn": True}, {"_id": 0, "cve_id": 1}
        ).to_list(length=max(1, self.settings.MAX_CVE_MATCH_ADVISORIES_PER_TICK))
        withdrawn_ids = [str(row.get("cve_id") or "") for row in withdrawn if row.get("cve_id")]
        withdrawn_dismissed = 0
        if withdrawn_ids:
            result = await self.db["findings"].update_many(
                {"finding_type": "cve_match", "cve_id": {"$in": withdrawn_ids}, "status": "raw"},
                {"$set": {"status": "dismissed", "dismiss_reason": "Source advisory withdrawn", "dismissed_at": now, "updated_at": now}},
            )
            withdrawn_dismissed = result.modified_count

        return {
            "assets_evaluated": assets_with_tech,
            "cves_evaluated": len(cves),
            "findings_created": created,
            "duplicates_skipped": skipped,
            "unversioned_technologies_skipped": unversioned_skipped,
            "withdrawn_findings_dismissed": withdrawn_dismissed,
            "summary": (
                f"Correlated {assets_with_tech} assets against {len(cves)} CVEs -> "
                f"{created} new findings ({skipped} duplicates skipped)"
            ),
        }
