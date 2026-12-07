"""Agent 10: Matches asset tech_stack keywords against stored CVE advisories."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from app.agents.base import BaseAgent
from app.agents.finding_utils import insert_deduplicated_findings

_TOKEN_SPLIT_RE = re.compile(r"[^a-z0-9.]+")

# Canonical fingerprint name -> equivalent advisory package/keyword aliases.
_TECH_ALIASES: dict[str, frozenset[str]] = {
    "nginx": frozenset({"nginx"}),
    "apache": frozenset({"apache", "httpd", "apache2", "apache-http-server"}),
    "cloudflare": frozenset({"cloudflare"}),
    "next.js": frozenset({"next", "nextjs", "next.js"}),
    "react": frozenset({"react", "react-dom"}),
    "wordpress": frozenset({"wordpress", "wp"}),
    "express": frozenset({"express", "expressjs"}),
    "aws s3": frozenset({"s3", "aws-s3", "amazon-s3"}),
    "aws cloudfront": frozenset({"cloudfront", "aws-cloudfront"}),
}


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
        tokens = {tok for tok in _TOKEN_SPLIT_RE.split(pkg) if tok}
        if tokens & aliases:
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
            .to_list(length=500)
        )
        cves = await (
            self.db["cves"]
            .find(
                {},
                {
                    "_id": 0,
                    "cve_id": 1,
                    "affected_tech": 1,
                    "severity": 1,
                    "summary": 1,
                },
            )
            .to_list(length=200)
        )

        if not assets or not cves:
            return {
                "assets_evaluated": 0,
                "cves_evaluated": len(cves),
                "findings_created": 0,
                "duplicates_skipped": 0,
                "summary": "No fingerprinted assets or CVEs to correlate",
            }

        now = datetime.now(timezone.utc)
        candidates: list[dict[str, Any]] = []
        assets_with_tech = 0

        for asset in assets:
            tech_stack = asset.get("tech_stack") or []
            structured = asset.get("tech_fingerprints") or []
            if structured:
                tech_stack = [item.get("name") for item in structured if isinstance(item, dict) and item.get("category") != "edge" and item.get("confidence") == "high" and item.get("name")]
            if not tech_stack:
                continue
            assets_with_tech += 1
            domain = asset["domain"]
            program_id = asset.get("program_id", "")

            for cve in cves:
                cve_id = str(cve.get("cve_id") or "").strip()
                if not cve_id:
                    continue
                raw_affected = cve.get("affected_tech") or []
                affected_list = (
                    [raw_affected] if isinstance(raw_affected, str) else list(raw_affected)
                )

                matched_pairs: list[tuple[str, str]] = []
                for tech in tech_stack:
                    matched_pkg = _match_tech_keyword(str(tech), affected_list)
                    if matched_pkg:
                        matched_pairs.append((str(tech), matched_pkg))

                if not matched_pairs:
                    continue

                matched_tech_str = ", ".join(sorted({t for t, _ in matched_pairs}))
                candidates.append(
                    {
                        "asset_domain": domain,
                        "program_id": program_id,
                        "finding_type": "cve_match",
                        "cve_id": cve_id,
                        "dedup_key": f"cve:{cve_id}",
                        "title": f"Potential {cve_id} exposure ({matched_tech_str})",
                        "evidence": {
                            "matched_tech": matched_tech_str,
                            "asset_tech_stack": list(tech_stack),
                            "cve_affected_tech": affected_list,
                            "cve_summary": cve.get("summary", ""),
                        },
                        "severity": str(cve.get("severity") or "high").lower(),
                        "status": "raw",
                        "llm_reasoning": None,
                        "created_at": now,
                    }
                )

        created, skipped = await insert_deduplicated_findings(self.db, candidates)

        return {
            "assets_evaluated": assets_with_tech,
            "cves_evaluated": len(cves),
            "findings_created": created,
            "duplicates_skipped": skipped,
            "summary": (
                f"Correlated {assets_with_tech} assets against {len(cves)} CVEs -> "
                f"{created} new findings ({skipped} duplicates skipped)"
            ),
        }
