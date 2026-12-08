"""Agent 15: Structured HackerOne/Bugcrowd Markdown report formatter."""

from __future__ import annotations

import json
import hashlib
import re
from datetime import datetime, timezone
from typing import Any

from pymongo import UpdateOne

from app.agents.base import BaseAgent
from app.agents.finding_utils import fetch_prioritized_findings

_REPORT_SCHEMA_VERSION = "2"
_SENSITIVE_KEYS = frozenset({"authorization", "cookie", "set_cookie", "token", "secret", "password", "api_key", "apikey"})
_SECRET_VALUE_RE = re.compile(r"(?i)(token|secret|password|api[_-]?key)\s*[=:]\s*[^\s,;]+")


def _plain(value: Any, limit: int = 1_500) -> str:
    """Prevent untrusted values from altering Markdown structure."""
    return " ".join(str(value or "").replace("`", "'").replace("\r", " ").replace("\n", " ").split())[:limit]


def _safe_evidence(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(key)[:100]: _safe_evidence(item) for key, item in value.items() if str(key).lower().replace("-", "_") not in _SENSITIVE_KEYS}
    if isinstance(value, list):
        return [_safe_evidence(item) for item in value[:50]]
    if isinstance(value, str):
        return _SECRET_VALUE_RE.sub("[REDACTED]", value)[:2_000]
    return value


def _verification_checklist(finding: dict[str, Any]) -> list[str]:
    finding_type = str(finding.get("finding_type") or "").strip().lower()
    domain = str(finding.get("asset_domain") or "")
    evidence = finding.get("evidence") if isinstance(finding.get("evidence"), dict) else {}
    repro_cmd = _plain(evidence.get("repro_cmd") or "", 400)

    if finding_type == "subdomain_takeover":
        provider = _plain(evidence.get("provider") or "the target provider", 100)
        return [
            f"- [ ] Confirm the live CNAME delegation for `{domain}` (`{repro_cmd or f'dig +short CNAME {domain}'}`).",
            f"- [ ] Verify `{provider}` returns an unclaimed error banner or NXDOMAIN rather than live program content.",
            "- [ ] Confirm the subdomain is in-scope and avoid claiming third-party resources without program authorization.",
        ]

    if finding_type in {"cors_credentialed_origin_reflection", "cors_null_origin_credentials"}:
        return [
            f"- [ ] Run `{repro_cmd or f'curl -i https://{domain}'}` against authenticated or sensitive endpoints.",
            "- [ ] Confirm the response echoes untrusted `Access-Control-Allow-Origin` paired with `Access-Control-Allow-Credentials: true`.",
            "- [ ] Demonstrate realistic data sensitivity on an authenticated session before submission.",
        ]

    if finding_type == "leaked_js_secret":
        js_url = _plain(evidence.get("js_url") or domain, 250)
        return [
            f"- [ ] Inspect the referenced JS bundle `{js_url}` around line `{evidence.get('line')}` using `{repro_cmd or 'curl -sL'}`.",
            "- [ ] Confirm the key is a genuine private/secret credential rather than a public client identifier or test fixture.",
            "- [ ] Document least-privilege proof of scope/impact without modifying or exfiltrating production data.",
        ]

    if finding_type == "open_cloud_bucket":
        return [
            f"- [ ] Run `{repro_cmd or f'curl -sL https://{domain}'}` to verify public bucket/database listing.",
            "- [ ] Confirm whether sensitive or non-public objects/keys are readable anonymously.",
        ]

    if finding_type in {"exposed_git_repository", "exposed_env_file", "exposed_actuator_env", "exposed_sensitive_file"}:
        return [
            f"- [ ] Run `{repro_cmd or f'curl -iL https://{domain}'}` and confirm the response is raw artifact content (not an HTML soft-404).",
            "- [ ] Verify sensitive configuration or source impact cleanly and avoid bulk downloading private data.",
        ]

    if finding_type in {"graphql_introspection_enabled", "exposed_api_docs"}:
        return [
            f"- [ ] Query `{repro_cmd or f'https://{domain}'}` to verify unauthenticated schema/documentation access.",
            "- [ ] Check whether sensitive/internal mutations or admin routes lack authentication controls.",
        ]

    if finding_type == "cve_match":
        return [
            f"- [ ] Confirm the detected framework/service version on `{domain}` using public response metadata or client asset manifests.",
            "- [ ] Cross-check the exact installed version against the vendor advisory patched release.",
            "- [ ] Verify whether the vulnerable feature/component is enabled in production before reporting.",
        ]

    if finding_type == "wildcard_cors":
        return [
            f"- [ ] Inspect `Access-Control-Allow-Origin` and `Access-Control-Allow-Credentials` headers returned by `{domain}` via browser DevTools or `curl -I`.",
            "- [ ] Confirm whether authenticated or sensitive endpoints return wildcard/reflected origin headers.",
            "- [ ] Document whether public unauthenticated content only is served before escalating.",
        ]

    return [
        f"- [ ] Inspect live HTTP response headers on `https://{domain}` using browser DevTools or `curl -I`.",
        "- [ ] Confirm the header is missing on primary application routes (not only static redirects).",
        "- [ ] Verify program policy eligibility for missing security headers before submission.",
    ]


def build_markdown_report(finding: dict[str, Any], max_evidence_chars: int = 16_000) -> str:
    """Render a structured HackerOne/Bugcrowd-compatible Markdown report draft."""
    title = _plain(finding.get("title") or "Security Finding")
    domain = _plain(finding.get("asset_domain") or "unknown", 253)
    program_id = _plain(finding.get("program_id") or "unspecified", 256)
    finding_type = _plain(finding.get("finding_type") or "unknown", 100)
    severity = str(finding.get("severity") or "low").upper()
    cvss_score = finding.get("cvss_score", 0.0)
    cvss_vector = finding.get("cvss_vector") or "N/A"
    priority = str(finding.get("priority") or "low").upper()
    reasoning = _plain(finding.get("llm_reasoning") or "Triaged via PhantomSwarm pipeline.")
    remediation = str(finding.get("remediation") or "Apply vendor hardening guidance.").replace("\r", "")[:3_000]
    evidence = _safe_evidence(finding.get("evidence") or {})
    repro_cmd = _plain(evidence.get("repro_cmd") or "", 500) if isinstance(evidence, dict) else ""
    evidence_json = json.dumps(evidence, indent=2, default=str)
    evidence_json = evidence_json.replace("`", "\\u0060")
    if len(evidence_json) > max(256, max_evidence_chars):
        evidence_json = json.dumps(
            {
                "note": "Evidence omitted from this report draft because it exceeded the configured display limit.",
                "evidence_sha256": hashlib.sha256(evidence_json.encode()).hexdigest(),
            },
            indent=2,
        )
    score_method = _plain(finding.get("score_method") or "heuristic")
    score_confidence = _plain(finding.get("score_confidence") or "estimated")
    score_label = "Source advisory CVSS v3.1 score" if score_method == "source_advisory_cvss" else "Estimated risk score (CVSS-style)"
    verification_note = "\n> **Pre-submission gate:** The affected version is not confirmed. Validate it before submitting this report.\n" if score_confidence == "unconfirmed_version" else ""
    repro_section = f"## Verification Command\n```bash\n{repro_cmd}\n```\n\n" if repro_cmd else ""
    checklist = "\n".join(_verification_checklist(finding))

    return (
        f"# {title}\n\n"
        f"## Summary\n"
        f"Passive reconnaissance and triage identified a **{severity}** ({finding_type}) issue "
        f"on `{domain}` (Program: `{program_id}`).\n\n"
        f"**Triage Assessment:** {reasoning}\n\n"
        f"{verification_note}\n"
        f"## Affected Asset\n"
        f"- **Domain:** `{domain}`\n"
        f"- **Program:** `{program_id}`\n"
        f"- **Finding Type:** `{finding_type}`\n\n"
        f"## Evidence\n"
        f"```json\n{evidence_json}\n```\n\n"
        f"{repro_section}"
        f"## Impact / Severity\n"
        f"- **Severity:** {severity}\n"
        f"- **{score_label}:** {cvss_score}\n"
        f"- **CVSS Vector:** `{cvss_vector}`\n"
        f"- **Score Confidence:** {score_confidence}\n"
        f"- **Triage Priority:** {priority}\n\n"
        f"## Manual Verification Checklist\n"
        f"{checklist}\n\n"
        f"## Remediation\n"
        f"{remediation}\n"
    )


class ReportFormatterAgent(BaseAgent):
    """Formats scored + remediated triaged findings into deduplicated Markdown report drafts."""

    name = "report_formatter"
    squad = "squad_4"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        limit = max(1, self.settings.MAX_REPORTS_PER_TICK)
        findings = await fetch_prioritized_findings(
            self.db,
            {
                "status": "triaged",
                "cvss_score": {"$ne": None},
                "remediation": {"$ne": None},
                "report_generated_at": None,
            },
            limit,
        )

        if not findings:
            return {
                "reports_upserted": 0,
                "reports_inserted": 0,
                "reports_updated": 0,
                "summary": "No scored and remediated findings pending report formatting",
            }

        now = datetime.now(timezone.utc)
        ops: list[UpdateOne] = []
        processed_filters: list[tuple[dict[str, Any], str]] = []

        for finding in findings:
            finding_id = (
                str(finding["_id"])
                if "_id" in finding
                else f"{finding['asset_domain']}:{finding['dedup_key']}"
            )
            markdown_report = build_markdown_report(
                finding, self.settings.MAX_REPORT_EVIDENCE_CHARS
            )
            report_hash = hashlib.sha256(markdown_report.encode()).hexdigest()

            ops.append(
                UpdateOne(
                    {"finding_id": finding_id},
                    {
                        "$set": {
                            "finding_id": finding_id,
                            "asset_domain": finding["asset_domain"],
                            "program_id": finding.get("program_id", ""),
                            "finding_type": finding.get("finding_type", ""),
                            "title": finding.get("title", ""),
                            "severity": str(finding.get("severity") or "low").lower(),
                            "cvss_score": finding["cvss_score"],
                            "cvss_vector": finding.get("cvss_vector"),
                            "priority": str(finding.get("priority") or "low").lower(),
                            "score_method": finding.get("score_method") or "heuristic",
                            "score_confidence": finding.get("score_confidence") or "estimated",
                            "remediation": finding["remediation"],
                            "markdown_report": markdown_report,
                            "report_content_hash": report_hash,
                            "report_schema_version": _REPORT_SCHEMA_VERSION,
                            "updated_at": now,
                        },
                        "$setOnInsert": {
                            "status": "draft",
                            "alerted_at": None,
                            "created_at": now,
                        },
                    },
                    upsert=True,
                )
            )
            processed_filters.append((
                {"_id": finding["_id"]}
                if "_id" in finding
                else {
                    "asset_domain": finding["asset_domain"],
                    "dedup_key": finding["dedup_key"],
                },
                report_hash,
            ))

        bulk_res = await self.db["reports"].bulk_write(ops, ordered=False)
        for filt, report_hash in processed_filters:
            await self.db["findings"].update_one(
                {**filt, "status": "triaged", "cvss_score": {"$ne": None}, "remediation": {"$ne": None}, "report_generated_at": None},
                {"$set": {"report_generated_at": now, "report_content_hash": report_hash, "updated_at": now}},
            )

        return {
            "reports_upserted": len(ops),
            "reports_inserted": bulk_res.upserted_count,
            "reports_updated": bulk_res.modified_count,
            "summary": (
                f"Formatted {len(ops)} Markdown report drafts "
                f"(new={bulk_res.upserted_count}, updated={bulk_res.modified_count})"
            ),
        }
