"""Agent 15: Structured HackerOne/Bugcrowd Markdown report formatter."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from pymongo import UpdateOne

from app.agents.base import BaseAgent


def _verification_checklist(finding: dict[str, Any]) -> list[str]:
    finding_type = str(finding.get("finding_type") or "").strip().lower()
    domain = str(finding.get("asset_domain") or "")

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


def build_markdown_report(finding: dict[str, Any]) -> str:
    """Render a structured HackerOne/Bugcrowd-compatible Markdown report draft."""
    title = finding.get("title") or "Security Finding"
    domain = finding.get("asset_domain") or "unknown"
    program_id = finding.get("program_id") or "unspecified"
    finding_type = finding.get("finding_type") or "unknown"
    severity = str(finding.get("severity") or "low").upper()
    cvss_score = finding.get("cvss_score", 0.0)
    cvss_vector = finding.get("cvss_vector") or "N/A"
    priority = str(finding.get("priority") or "low").upper()
    reasoning = finding.get("llm_reasoning") or "Triaged via PhantomSwarm pipeline."
    remediation = finding.get("remediation") or "Apply vendor hardening guidance."
    evidence = finding.get("evidence") or {}
    evidence_json = json.dumps(evidence, indent=2, default=str)
    checklist = "\n".join(_verification_checklist(finding))

    return (
        f"# {title}\n\n"
        f"## Summary\n"
        f"Passive reconnaissance and triage identified a **{severity}** ({finding_type}) issue "
        f"on `{domain}` (Program: `{program_id}`).\n\n"
        f"**Triage Assessment:** {reasoning}\n\n"
        f"## Affected Asset\n"
        f"- **Domain:** `{domain}`\n"
        f"- **Program:** `{program_id}`\n"
        f"- **Finding Type:** `{finding_type}`\n\n"
        f"## Evidence\n"
        f"```json\n{evidence_json}\n```\n\n"
        f"## Impact / Severity\n"
        f"- **Severity:** {severity}\n"
        f"- **CVSS v3.1 Base Score:** {cvss_score}\n"
        f"- **CVSS Vector:** `{cvss_vector}`\n"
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
        findings = await (
            self.db["findings"]
            .find(
                {
                    "status": "triaged",
                    "cvss_score": {"$ne": None},
                    "remediation": {"$ne": None},
                    "report_generated_at": None,
                }
            )
            .sort([("created_at", 1)])
            .limit(limit)
            .to_list(length=limit)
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
        processed_filters: list[dict[str, Any]] = []

        for finding in findings:
            finding_id = (
                str(finding["_id"])
                if "_id" in finding
                else f"{finding['asset_domain']}:{finding['dedup_key']}"
            )
            markdown_report = build_markdown_report(finding)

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
                            "priority": str(finding.get("priority") or "low").lower(),
                            "remediation": finding["remediation"],
                            "markdown_report": markdown_report,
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
            processed_filters.append(
                {"_id": finding["_id"]}
                if "_id" in finding
                else {
                    "asset_domain": finding["asset_domain"],
                    "dedup_key": finding["dedup_key"],
                }
            )

        bulk_res = await self.db["reports"].bulk_write(ops, ordered=False)
        for filt in processed_filters:
            await self.db["findings"].update_one(
                filt,
                {"$set": {"report_generated_at": now}},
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
