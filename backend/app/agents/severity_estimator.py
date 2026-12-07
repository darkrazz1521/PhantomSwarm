"""Agent 13: Deterministic CVSS v3.1-style severity estimator for triaged findings."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from app.agents.base import BaseAgent

_HIGH_VALUE_DOMAIN_RE = re.compile(
    r"(?:^|[.-])(dev|stage|staging|hml|admin|api)(?:\d*[.-]|$)",
    re.IGNORECASE,
)

_BASE_SCORES: dict[str, tuple[float, str]] = {
    "missing_csp": (3.5, "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:N/A:N"),
    "missing_hsts": (3.1, "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N"),
    "missing_x_frame_options": (3.1, "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N"),
}

_SEVERITY_BASE: dict[str, tuple[float, str]] = {
    "critical": (9.1, "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"),
    "high": (7.5, "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N"),
    "medium": (5.3, "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N"),
    "low": (3.7, "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N"),
}


def estimate_cvss(finding: dict[str, Any]) -> tuple[float, str, str, str]:
    """Return (cvss_score, normalized_severity, normalized_priority, cvss_vector)."""
    finding_type = str(finding.get("finding_type") or "").strip().lower()
    raw_sev = str(finding.get("severity") or "low").strip().lower()
    domain = str(finding.get("asset_domain") or "").strip().lower()
    evidence = finding.get("evidence") if isinstance(finding.get("evidence"), dict) else {}

    if finding_type == "wildcard_cors":
        if evidence.get("allow_credentials"):
            score = 6.5
            vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:N/A:N"
        else:
            score = 4.3
            vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:N/A:N"
    elif finding_type in _BASE_SCORES:
        score, vector = _BASE_SCORES[finding_type]
    else:
        score, vector = _SEVERITY_BASE.get(raw_sev, _SEVERITY_BASE["low"])

    # Slight contextual boosts for CVE/CORS findings and sensitive environment subdomains.
    if "cve" in finding_type or "cors" in finding_type:
        score += 0.5
    if domain and _HIGH_VALUE_DOMAIN_RE.search(domain):
        score += 0.7

    final_score = round(min(10.0, max(0.0, score)), 1)

    if final_score >= 9.0:
        severity, priority = "critical", "high"
    elif final_score >= 7.0:
        severity, priority = "high", "high"
    elif final_score >= 4.0:
        severity, priority = "medium", "medium"
    elif final_score > 0.0:
        severity, priority = "low", "low"
    else:
        severity, priority = "none", "low"

    return final_score, severity, priority, vector


class SeverityEstimatorAgent(BaseAgent):
    """Scores up to MAX_REPORTS_PER_TICK triaged findings lacking a CVSS score."""

    name = "severity_estimator"
    squad = "squad_4"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        limit = max(1, self.settings.MAX_REPORTS_PER_TICK)
        findings = await (
            self.db["findings"]
            .find({"status": "triaged", "cvss_score": None})
            .sort([("created_at", 1)])
            .limit(limit)
            .to_list(length=limit)
        )

        if not findings:
            return {
                "findings_scored": 0,
                "summary": "No triaged findings pending CVSS estimation",
            }

        now = datetime.now(timezone.utc)
        scored_count = 0

        for finding in findings:
            cvss_score, severity, priority, vector = estimate_cvss(finding)
            filt = (
                {"_id": finding["_id"]}
                if "_id" in finding
                else {
                    "asset_domain": finding["asset_domain"],
                    "dedup_key": finding["dedup_key"],
                }
            )
            await self.db["findings"].update_one(
                filt,
                {
                    "$set": {
                        "cvss_score": cvss_score,
                        "cvss_vector": vector,
                        "severity": severity,
                        "priority": priority,
                        "scored_at": now,
                    }
                },
            )
            scored_count += 1

        return {
            "findings_scored": scored_count,
            "summary": f"Estimated CVSS scores for {scored_count} triaged findings",
        }
