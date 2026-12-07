"""Agent 14: Developer-ready remediation advisor using Groq LLM or deterministic rules."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from typing import Any

import httpx

from app.agents.base import BaseAgent, build_groq_chat_payload, strip_think_blocks
from app.config import Settings


def deterministic_remediation(finding: dict[str, Any]) -> str:
    """Return concise, developer-ready remediation steps for a finding type."""
    finding_type = str(finding.get("finding_type") or "").strip().lower()
    evidence = finding.get("evidence") if isinstance(finding.get("evidence"), dict) else {}

    if finding_type == "cve_match":
        matched_tech = evidence.get("matched_tech") or "the affected dependency"
        cve_id = finding.get("cve_id") or "the advisory"
        return (
            f"1. Confirm the deployed version of {matched_tech} on `{finding.get('asset_domain')}`.\n"
            f"2. Upgrade {matched_tech} to a patched release addressing {cve_id}.\n"
            "3. Rebuild, redeploy, and verify the updated version metadata in production headers/manifests."
        )

    if finding_type == "wildcard_cors":
        return (
            "1. Replace `Access-Control-Allow-Origin: *` with an explicit allowlist of trusted origins.\n"
            "2. Validate the incoming `Origin` header server-side before reflecting it and set `Vary: Origin`.\n"
            "3. Never pair wildcard or untrusted origin reflection with `Access-Control-Allow-Credentials: true`."
        )

    if finding_type == "missing_hsts":
        return (
            "1. Add `Strict-Transport-Security: max-age=31536000; includeSubDomains` to all HTTPS responses.\n"
            "2. Enforce 301 permanent redirects from `http://` to `https://` at the reverse proxy or CDN edge."
        )

    if finding_type == "missing_csp":
        return (
            "1. Configure a restrictive `Content-Security-Policy` starting with "
            "`default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'`.\n"
            "2. Roll out via `Content-Security-Policy-Report-Only` first to verify zero breakage before enforcing."
        )

    if finding_type == "missing_x_frame_options":
        return (
            "1. Set `X-Frame-Options: DENY` (or `SAMEORIGIN` if internal framing is required).\n"
            "2. Pair with `Content-Security-Policy: frame-ancestors 'self'` for modern browser protection."
        )

    return (
        "1. Review the affected configuration on the target asset.\n"
        "2. Apply vendor hardening guidance and verify the updated response headers/metadata."
    )


class RemediationAdvisorAgent(BaseAgent):
    """Generates remediation steps for scored triaged findings lacking remediation."""

    name = "remediation_advisor"
    squad = "squad_4"

    def __init__(
        self,
        db: Any,
        settings: Settings | None = None,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        super().__init__(db=db, settings=settings)
        self._http_client = http_client

    async def _advise_with_llm(
        self,
        client: httpx.AsyncClient,
        finding: dict[str, Any],
    ) -> tuple[str, str]:
        api_key = self.settings.LLM_API_KEY.strip()
        payload_ctx = {
            "asset_domain": finding.get("asset_domain"),
            "finding_type": finding.get("finding_type"),
            "title": finding.get("title"),
            "severity": finding.get("severity"),
            "evidence": finding.get("evidence"),
        }
        request_body = build_groq_chat_payload(
            model=self.settings.LLM_MODEL,
            max_tokens=600,
            json_mode=False,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are a senior application security engineer. Provide 2-3 concise, "
                        "developer-ready remediation steps in plain text or numbered Markdown. "
                        "Do not include exploit payloads."
                    ),
                },
                {
                    "role": "user",
                    "content": json.dumps(payload_ctx, separators=(",", ":"), default=str),
                },
            ],
        )

        try:
            response = await client.post(
                self.settings.LLM_API_URL,
                timeout=httpx.Timeout(self.settings.LLM_TIMEOUT_SECONDS),
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=request_body,
            )
            response.raise_for_status()
            data = response.json()
            advice = strip_think_blocks(data["choices"][0]["message"]["content"])
            if not advice:
                raise ValueError("Empty LLM remediation text")
            return advice[:1500], "groq"
        except Exception as exc:
            self.logger.warning(
                "Groq remediation failed for '%s', using deterministic fallback: %s",
                finding.get("asset_domain"),
                exc,
            )
            return deterministic_remediation(finding), "deterministic"

    async def _generate_remediation(
        self,
        client: httpx.AsyncClient | None,
        finding: dict[str, Any],
    ) -> tuple[dict[str, Any], str, str]:
        if client is not None and self.settings.LLM_API_KEY.strip():
            text, source = await self._advise_with_llm(client, finding)
        else:
            text, source = deterministic_remediation(finding), "deterministic"
        return finding, text, source

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        limit = max(1, self.settings.MAX_REPORTS_PER_TICK)

        findings = await (
            self.db["findings"]
            .find(
                {
                    "status": "triaged",
                    "cvss_score": {"$ne": None},
                    "remediation": None,
                }
            )
            .sort([("created_at", 1)])
            .limit(limit)
            .to_list(length=limit)
        )

        if not findings:
            return {
                "findings_remediated": 0,
                "mode": "groq" if self.settings.LLM_API_KEY.strip() else "deterministic",
                "summary": "No scored triaged findings pending remediation",
            }

        use_llm = bool(self.settings.LLM_API_KEY.strip())
        client: httpx.AsyncClient | None = None
        owns_client = False
        if use_llm:
            client = self._http_client or ctx.get("http_client")
            owns_client = client is None
            if owns_client:
                client = httpx.AsyncClient(
                    timeout=httpx.Timeout(self.settings.LLM_TIMEOUT_SECONDS),
                )

        try:
            results = await asyncio.gather(
                *(self._generate_remediation(client, f) for f in findings)
            )
        finally:
            if owns_client and client is not None:
                await client.aclose()

        now = datetime.now(timezone.utc)
        sources_used: set[str] = set()
        for finding, remediation_text, source in results:
            sources_used.add(source)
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
                        "remediation": remediation_text,
                        "remediation_source": source,
                        "remediated_at": now,
                    }
                },
            )

        return {
            "findings_remediated": len(results),
            "mode": "groq" if use_llm else "deterministic",
            "remediation_sources": sorted(sources_used),
            "summary": f"Generated remediation guidance for {len(results)} triaged findings",
        }
