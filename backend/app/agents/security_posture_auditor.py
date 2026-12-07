"""Agent 11: Passive HTTP security posture auditor using stored response headers."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.agents.base import BaseAgent
from app.agents.finding_utils import insert_deduplicated_findings


def audit_asset_headers(asset: dict[str, Any], now: datetime) -> list[dict[str, Any]]:
    """Inspect stored HTTP response headers for missing security controls or wildcard CORS."""
    domain = asset["domain"]
    program_id = asset.get("program_id", "")
    http_status = asset.get("http_status")
    scheme = asset.get("scheme_used")
    raw_headers = asset.get("headers") or {}
    headers = {str(k).lower(): str(v) for k, v in raw_headers.items() if v is not None}

    csp_val = headers.get("content-security-policy", "").strip()
    csp_has_frame_ancestors = "frame-ancestors" in csp_val.lower()
    cors_origin = headers.get("access-control-allow-origin", "").strip()
    cors_creds = headers.get("access-control-allow-credentials", "").strip().lower() == "true"

    findings: list[dict[str, Any]] = []

    def _build(finding_type: str, title: str, severity: str, evidence: dict[str, Any]) -> dict[str, Any]:
        return {
            "asset_domain": domain,
            "program_id": program_id,
            "finding_type": finding_type,
            "dedup_key": f"posture:{finding_type}",
            "title": title,
            "evidence": {
                "http_status": http_status,
                "scheme_used": scheme,
                **evidence,
            },
            "severity": severity,
            "status": "raw",
            "llm_reasoning": None,
            "created_at": now,
        }

    if not headers.get("strict-transport-security", "").strip():
        findings.append(
            _build(
                "missing_hsts",
                "Missing Strict-Transport-Security (HSTS) header",
                "low",
                {"missing_header": "strict-transport-security"},
            )
        )

    if not csp_val:
        findings.append(
            _build(
                "missing_csp",
                "Missing Content-Security-Policy (CSP) header",
                "low",
                {"missing_header": "content-security-policy"},
            )
        )

    if not headers.get("x-frame-options", "").strip():
        findings.append(
            _build(
                "missing_x_frame_options",
                "Missing X-Frame-Options header",
                "low",
                {
                    "missing_header": "x-frame-options",
                    "csp_has_frame_ancestors": csp_has_frame_ancestors,
                },
            )
        )

    if cors_origin == "*":
        findings.append(
            _build(
                "wildcard_cors",
                "Wildcard CORS header (Access-Control-Allow-Origin: *)",
                "medium",
                {
                    "access_control_allow_origin": cors_origin,
                    "allow_credentials": cors_creds,
                },
            )
        )

    return findings


class SecurityPostureAuditorAgent(BaseAgent):
    """Audits stored HTTP headers on inspected assets into deduplicated raw findings."""

    name = "security_posture_auditor"
    squad = "squad_3"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        inspected_domains = ctx.get("inspected_domains") or []

        if inspected_domains:
            query: dict[str, Any] = {
                "domain": {"$in": inspected_domains},
                "http_status": {"$ne": None},
            }
        else:
            query = {"status": "inspected", "http_status": {"$ne": None}}

        assets = await (
            self.db["assets"]
            .find(
                query,
                {
                    "_id": 0,
                    "domain": 1,
                    "program_id": 1,
                    "http_status": 1,
                    "scheme_used": 1,
                    "headers": 1,
                },
            )
            .to_list(length=100)
        )

        if not assets:
            return {
                "assets_audited": 0,
                "findings_created": 0,
                "duplicates_skipped": 0,
                "summary": "No reachable inspected assets available for posture audit",
            }

        now = datetime.now(timezone.utc)
        candidates: list[dict[str, Any]] = []
        for asset in assets:
            candidates.extend(audit_asset_headers(asset, now))

        created, skipped = await insert_deduplicated_findings(self.db, candidates)

        return {
            "assets_audited": len(assets),
            "findings_created": created,
            "duplicates_skipped": skipped,
            "summary": (
                f"Audited {len(assets)} assets -> "
                f"{created} new posture findings ({skipped} duplicates skipped)"
            ),
        }
