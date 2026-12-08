"""Agent 13: Deterministic CVSS v3.1-style severity estimator for triaged findings."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from app.agents.base import BaseAgent
from app.agents.finding_utils import fetch_prioritized_findings

_HIGH_VALUE_DOMAIN_RE = re.compile(
    r"(?:^|[.-])(dev|stage|staging|hml|admin|api)(?:\d*[.-]|$)",
    re.IGNORECASE,
)

_BASE_SCORES: dict[str, tuple[float, str]] = {
    "missing_csp": (3.5, "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:N/A:N"),
    "missing_hsts": (3.1, "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N"),
    "missing_x_frame_options": (3.1, "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N"),
    "missing_x_content_type_options": (2.5, "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:N/A:N"),
    "missing_referrer_policy": (2.0, "CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:L/I:N/A:N"),
}

_SEVERITY_BASE: dict[str, tuple[float, str]] = {
    "critical": (9.1, "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"),
    "high": (7.5, "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N"),
    "medium": (5.3, "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N"),
    "low": (3.7, "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N"),
}


def estimate_cvss_details(finding: dict[str, Any], unconfirmed_cve_cap: float = 6.4) -> tuple[float, str, str, str, str, str]:
    """Return score plus severity, priority, vector, method, and confidence."""
    finding_type = str(finding.get("finding_type") or "").strip().lower()
    raw_sev = str(finding.get("severity") or "low").strip().lower()
    domain = str(finding.get("asset_domain") or "").strip().lower()
    evidence = finding.get("evidence") if isinstance(finding.get("evidence"), dict) else {}

    source_score: float | None = None
    source_vector: str | None = None
    if finding_type == "cve_match":
        try:
            candidate = float(evidence.get("cve_cvss_score"))
            source_score = candidate if 0.0 <= candidate <= 10.0 else None
        except (TypeError, ValueError):
            source_score = None
        source_vector = str(evidence.get("cve_cvss_vector") or "").strip() or None

    if source_score is not None:
        score = source_score
        vector = source_vector or _SEVERITY_BASE.get(raw_sev, _SEVERITY_BASE["low"])[1]
        method = "source_advisory_cvss"
    elif finding_type == "subdomain_takeover":
        score = 8.2
        vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:L/A:N"
        method = "heuristic_takeover"
    elif finding_type == "cors_credentialed_origin_reflection":
        high_val = bool(domain and _HIGH_VALUE_DOMAIN_RE.search(domain))
        score = 8.1 if high_val else 7.5
        vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:L/A:N"
        method = "heuristic_cors"
    elif finding_type == "cors_null_origin_credentials":
        score = 6.5
        vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:N/A:N"
        method = "heuristic_cors"
    elif finding_type in {"exposed_env_file", "exposed_sensitive_file", "open_cloud_bucket"}:
        score = 8.6
        vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:L"
        method = "heuristic_pack_b"
    elif finding_type in {"exposed_actuator_env", "leaked_js_secret"}:
        score = 8.2
        vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:L/A:N"
        method = "heuristic_pack_b"
    elif finding_type == "exposed_git_repository":
        score = 7.5
        vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N"
        method = "heuristic_pack_b"
    elif finding_type in {"graphql_introspection_enabled", "exposed_api_docs"}:
        score = 5.3
        vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N"
        method = "heuristic_pack_b"
    elif finding_type == "wildcard_cors":
        if evidence.get("allow_credentials"):
            score = 6.5
            vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:N/A:N"
        else:
            score = 4.3
            vector = "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:N/A:N"
        method = "heuristic_posture"
    elif finding_type in _BASE_SCORES:
        score, vector = _BASE_SCORES[finding_type]
        method = "heuristic_posture"
    else:
        score, vector = _SEVERITY_BASE.get(raw_sev, _SEVERITY_BASE["low"])
        method = "heuristic_severity"

    # Context is only a heuristic modifier. Never alter fixed CVSS scoring paths.
    if method not in {"source_advisory_cvss", "heuristic_takeover", "heuristic_cors", "heuristic_pack_b"}:
        if "cve" in finding_type or "cors" in finding_type:
            score += 0.5
        if domain and _HIGH_VALUE_DOMAIN_RE.search(domain):
            score += 0.7

    confidence = "confirmed"
    if finding_type == "cve_match" and (
        evidence.get("requires_manual_version_validation")
        or evidence.get("needs_version_check")
        or finding.get("needs_version_check")
    ):
        score = min(score, max(0.0, min(10.0, unconfirmed_cve_cap)))
        confidence = "unconfirmed_version"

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

    return final_score, severity, priority, vector, method, confidence


def estimate_cvss(finding: dict[str, Any]) -> tuple[float, str, str, str]:
    """Return the backwards-compatible score/severity/priority/vector tuple."""
    score, severity, priority, vector, _, _ = estimate_cvss_details(finding)
    return score, severity, priority, vector


class SeverityEstimatorAgent(BaseAgent):
    """Scores up to MAX_REPORTS_PER_TICK triaged findings lacking a CVSS score."""

    name = "severity_estimator"
    squad = "squad_4"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        limit = max(1, self.settings.MAX_SEVERITY_FINDINGS_PER_TICK)
        findings = await fetch_prioritized_findings(
            self.db,
            {"status": "triaged", "cvss_score": None},
            limit,
        )

        if not findings:
            return {
                "findings_scored": 0,
                "summary": "No triaged findings pending CVSS estimation",
            }

        now = datetime.now(timezone.utc)
        scored_count = 0

        for finding in findings:
            cvss_score, severity, priority, vector, method, confidence = estimate_cvss_details(
                finding, self.settings.UNCONFIRMED_CVE_SCORE_CAP
            )
            filt = (
                {"_id": finding["_id"]}
                if "_id" in finding
                else {
                    "asset_domain": finding["asset_domain"],
                    "dedup_key": finding["dedup_key"],
                }
            )
            result = await self.db["findings"].update_one(
                {**filt, "status": "triaged", "cvss_score": None},
                {
                    "$set": {
                        "cvss_score": cvss_score,
                        "cvss_vector": vector,
                        "severity": severity,
                        "priority": priority,
                        "score_method": method,
                        "score_confidence": confidence,
                        "score_model_version": "severity-estimator-v2",
                        "scored_at": now,
                        "updated_at": now,
                    }
                },
            )
            scored_count += result.modified_count

        return {
            "findings_scored": scored_count,
            "summary": f"Estimated CVSS scores for {scored_count} triaged findings",
        }
