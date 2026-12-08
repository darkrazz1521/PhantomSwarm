"""Agent 11: Scope-aware, low-noise passive HTTP security posture audit."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.agents.base import BaseAgent, get_hunting_preferences
from app.agents.finding_utils import insert_deduplicated_findings
from app.utils.takeover_signatures import evaluate_takeover

_LOW_POSTURE_TYPES = (
    "missing_hsts",
    "missing_csp",
    "missing_x_content_type_options",
    "missing_x_frame_options",
    "missing_referrer_policy",
)
_HIGH_SIGNAL_TYPES = (
    "subdomain_takeover",
    "cors_credentialed_origin_reflection",
    "cors_null_origin_credentials",
    "wildcard_cors",
)
_POSTURE_TYPES = (*_LOW_POSTURE_TYPES, *_HIGH_SIGNAL_TYPES)
_AUTH_STATUSES = frozenset({401, 403})
_SENSITIVE_HOST_PREFIXES = ("api.", "auth.", "admin.", "app.", "portal.", "accounts.", "login.")


def _is_non_html_api_response(headers: dict[str, str], body_excerpt: str | None) -> bool:
    """Return True when response is explicitly JSON/API data rather than HTML."""
    content_type = headers.get("content-type", "").lower()
    stripped_low = str(body_excerpt or "").lstrip()[:256].lower()
    if (
        "html" in content_type
        or stripped_low.startswith("<!doctype")
        or "<html" in stripped_low
        or "<head" in stripped_low
    ):
        return False
    if "application/json" in content_type or "+json" in content_type:
        return True
    return stripped_low.startswith("{") or stripped_low.startswith("[")


def _is_sensitive_cors_target(domain: str, final_url: str | None) -> bool:
    dom_low = domain.lower()
    if dom_low.startswith(_SENSITIVE_HOST_PREFIXES):
        return True
    path_low = str(final_url or "").lower()
    return any(tok in path_low for tok in ("/api", "/auth", "/admin", "/oauth", "/session"))


def audit_asset_posture(
    asset: dict[str, Any],
    now: datetime,
    *,
    program_id: str | None = None,
    require_https: bool = True,
    success_status_only: bool = True,
    allow_auth_statuses: bool = True,
    report_permissive_cors: bool = False,
    report_referrer: bool = False,
    enable_low_value_header_findings: bool = False,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Return (actionable_findings, posture_notes) for passive takeover, CORS, and header hygiene."""
    domain = str(asset["domain"])
    owner = program_id if program_id is not None else str(asset.get("program_id") or "")
    status, scheme = asset.get("http_status"), str(asset.get("scheme_used") or "").lower()
    raw_headers = asset.get("headers") or {}
    headers = {str(key).lower(): str(value).strip() for key, value in raw_headers.items() if value is not None}
    try:
        status_code = int(status) if status is not None else None
    except (TypeError, ValueError):
        status_code = None

    findings: list[dict[str, Any]] = []
    hygiene_notes: list[dict[str, Any]] = []

    def add_finding(kind: str, title: str, severity: str, evidence: dict[str, Any]) -> None:
        findings.append(
            {
                "asset_domain": domain,
                "program_id": owner,
                "finding_type": kind,
                "dedup_key": f"posture:{kind}:program:{owner}",
                "title": title,
                "evidence": {
                    "http_status": status,
                    "scheme_used": scheme or None,
                    "response_header_names": sorted(headers),
                    **evidence,
                },
                "severity": severity,
                "status": "raw",
                "llm_reasoning": None,
                "created_at": now,
            }
        )

    def add_low_hygiene(kind: str, title: str, severity: str, evidence: dict[str, Any]) -> None:
        hygiene_notes.append({"type": kind, "title": title, **evidence})
        if enable_low_value_header_findings:
            add_finding(kind, title, severity, evidence)

    # 1. Dual-verified passive subdomain takeover check (runs even on 404 or NXDOMAIN).
    cname_chain = [str(hop) for hop in (asset.get("dns_cname_chain") or []) if hop]
    dns_status = asset.get("dns_status")
    takeover = evaluate_takeover(cname_chain, dns_status, asset.get("body_excerpt"))
    if takeover is not None:
        add_finding(
            "subdomain_takeover",
            f"Potential subdomain takeover ({takeover['provider']})",
            "high",
            {
                "provider": takeover["provider"],
                "cname_chain": cname_chain,
                "matched_cname": takeover["matched_cname"],
                "match_mode": takeover["match_mode"],
                "matched_signature": takeover["matched_signature"],
                "dns_status": dns_status,
                "repro_cmd": f"dig +short CNAME {domain} && curl -iL https://{domain}",
            },
        )

    # 1b. Pack B deep recon findings (JS secrets, open buckets, exposed artifacts, sensitive files).
    js_intel = asset.get("js_intel") if isinstance(asset.get("js_intel"), dict) else {}
    for secret in js_intel.get("secret_candidates") or []:
        if not isinstance(secret, dict) or not secret.get("masked_value"):
            continue
        findings.append(
            {
                "asset_domain": domain,
                "program_id": owner,
                "finding_type": "leaked_js_secret",
                "dedup_key": f"js_secret:{secret.get('type')}:{secret.get('masked_value')}:program:{owner}",
                "title": f"Redacted {secret.get('type')} secret candidate in JS bundle",
                "evidence": {
                    "secret_type": secret.get("type"),
                    "masked_value": secret.get("masked_value"),
                    "js_url": secret.get("js_url"),
                    "line": secret.get("line"),
                    "context": secret.get("context"),
                    "repro_cmd": secret.get("repro_cmd"),
                },
                "severity": "high",
                "status": "raw",
                "llm_reasoning": None,
                "created_at": now,
            }
        )

    for bucket in js_intel.get("open_buckets") or []:
        if not isinstance(bucket, dict) or not bucket.get("url"):
            continue
        findings.append(
            {
                "asset_domain": domain,
                "program_id": owner,
                "finding_type": "open_cloud_bucket",
                "dedup_key": f"open_bucket:{bucket.get('url')}:program:{owner}",
                "title": f"Publicly readable {bucket.get('provider', 'cloud')} bucket",
                "evidence": {
                    "provider": bucket.get("provider"),
                    "bucket_url": bucket.get("url"),
                    "repro_cmd": bucket.get("repro_cmd"),
                },
                "severity": "high",
                "status": "raw",
                "llm_reasoning": None,
                "created_at": now,
            }
        )

    artifact_probes = asset.get("artifact_probes") if isinstance(asset.get("artifact_probes"), dict) else {}
    for art in artifact_probes.get("exposed") or []:
        if not isinstance(art, dict) or not art.get("finding_type"):
            continue
        ftype = str(art["finding_type"])
        findings.append(
            {
                "asset_domain": domain,
                "program_id": owner,
                "finding_type": ftype,
                "dedup_key": f"artifact:{ftype}:program:{owner}",
                "title": str(art.get("title") or ftype),
                "evidence": {k: v for k, v in art.items() if k not in {"finding_type", "severity", "title"}},
                "severity": str(art.get("severity") or "high"),
                "status": "raw",
                "llm_reasoning": None,
                "created_at": now,
            }
        )

    wayback_intel = asset.get("wayback_intel") if isinstance(asset.get("wayback_intel"), dict) else {}
    for live_hit in wayback_intel.get("live_sensitive_files") or []:
        if not isinstance(live_hit, dict) or not live_hit.get("url"):
            continue
        findings.append(
            {
                "asset_domain": domain,
                "program_id": owner,
                "finding_type": "exposed_sensitive_file",
                "dedup_key": f"sensitive_file:{live_hit.get('url')}:program:{owner}",
                "title": f"Live archived sensitive file exposed on {domain}",
                "evidence": {
                    "url": live_hit.get("url"),
                    "status_code": live_hit.get("status_code"),
                    "content_type": live_hit.get("content_type"),
                    "repro_cmd": live_hit.get("repro_cmd"),
                },
                "severity": "high",
                "status": "raw",
                "llm_reasoning": None,
                "created_at": now,
            }
        )

    # 2. HTTP-dependent posture and CORS checks.
    is_success_or_redirect = status_code is not None and 200 <= status_code < 400
    is_auth_status = allow_auth_statuses and status_code in _AUTH_STATUSES
    if status_code is None or (success_status_only and not (is_success_or_redirect or is_auth_status)) or (require_https and scheme != "https"):
        return findings, hygiene_notes

    target_url = f"{scheme or 'https'}://{domain}"
    cors_probe = asset.get("cors_probe") if isinstance(asset.get("cors_probe"), dict) else None
    if cors_probe:
        if cors_probe.get("arbitrary_origin_reflected") and cors_probe.get("arbitrary_origin_credentials"):
            add_finding(
                "cors_credentialed_origin_reflection",
                "Credentialed arbitrary Origin reflection (CORS)",
                "high",
                {
                    "tested_origin": str(cors_probe.get("tested_origin") or "https://cors-verify.invalid"),
                    "acao": str(cors_probe.get("acao") or "https://cors-verify.invalid"),
                    "acac": True,
                    "repro_cmd": f"curl -i -H 'Origin: https://cors-verify.invalid' {target_url}",
                },
            )
        elif cors_probe.get("null_origin_reflected") and cors_probe.get("null_origin_credentials"):
            sensitive = _is_sensitive_cors_target(domain, asset.get("final_url"))
            add_finding(
                "cors_null_origin_credentials",
                "Credentialed null Origin allowed (CORS)",
                "high" if sensitive else "medium",
                {
                    "tested_origin": "null",
                    "acao": str(cors_probe.get("acao") or "null"),
                    "acac": True,
                    "repro_cmd": f"curl -i -H 'Origin: null' {target_url}",
                },
            )

    cors_origin = headers.get("access-control-allow-origin", "")
    cors_creds = headers.get("access-control-allow-credentials", "").lower() == "true"
    if cors_origin == "*" and cors_creds:
        add_finding(
            "wildcard_cors",
            "Wildcard CORS with credentials",
            "high",
            {
                "access_control_allow_origin": cors_origin,
                "allow_credentials": True,
                "risk_context": "credentialed cross-origin access",
                "repro_cmd": f"curl -i {target_url}",
            },
        )
    elif cors_origin == "*" and (report_permissive_cors or is_auth_status):
        add_low_hygiene(
            "wildcard_cors",
            "Wildcard CORS header",
            "medium" if is_auth_status else "low",
            {
                "access_control_allow_origin": cors_origin,
                "allow_credentials": False,
                "risk_context": (
                    "unauthenticated CORS exposure on protected endpoint"
                    if is_auth_status
                    else "review endpoint sensitivity before reporting"
                ),
            },
        )

    is_api_or_non_html = _is_non_html_api_response(headers, asset.get("body_excerpt"))
    csp = headers.get("content-security-policy", "")
    csp_has_frame_ancestors = "frame-ancestors" in csp.lower()

    if not headers.get("strict-transport-security"):
        add_low_hygiene(
            "missing_hsts",
            "Missing Strict-Transport-Security (HSTS) header",
            "low",
            {"missing_header": "strict-transport-security"},
        )
    if is_success_or_redirect and not is_api_or_non_html and not csp:
        add_low_hygiene(
            "missing_csp",
            "Missing Content-Security-Policy (CSP) header",
            "low",
            {"missing_header": "content-security-policy"},
        )
    if not headers.get("x-content-type-options"):
        add_low_hygiene(
            "missing_x_content_type_options",
            "Missing X-Content-Type-Options header",
            "low",
            {"missing_header": "x-content-type-options"},
        )
    if is_success_or_redirect and not is_api_or_non_html and not headers.get("x-frame-options") and not csp_has_frame_ancestors:
        add_low_hygiene(
            "missing_x_frame_options",
            "Missing clickjacking protection header",
            "low",
            {"missing_header": "x-frame-options", "csp_has_frame_ancestors": False},
        )
    if is_success_or_redirect and report_referrer and not headers.get("referrer-policy"):
        add_low_hygiene(
            "missing_referrer_policy",
            "Missing Referrer-Policy header",
            "low",
            {"missing_header": "referrer-policy"},
        )
    return findings, hygiene_notes


def audit_asset_headers(
    asset: dict[str, Any],
    now: datetime,
    *,
    program_id: str | None = None,
    require_https: bool = True,
    success_status_only: bool = True,
    allow_auth_statuses: bool = True,
    report_permissive_cors: bool = False,
    report_referrer: bool = False,
    enable_low_value_header_findings: bool = False,
) -> list[dict[str, Any]]:
    """Backwards-compatible wrapper returning actionable findings list."""
    findings, _ = audit_asset_posture(
        asset,
        now,
        program_id=program_id,
        require_https=require_https,
        success_status_only=success_status_only,
        allow_auth_statuses=allow_auth_statuses,
        report_permissive_cors=report_permissive_cors,
        report_referrer=report_referrer,
        enable_low_value_header_findings=enable_low_value_header_findings,
    )
    return findings


class SecurityPostureAuditorAgent(BaseAgent):
    """Audit passive takeover, credentialed CORS, and optional HTTP security headers."""

    name = "security_posture_auditor"
    squad = "squad_3"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        prefs = await get_hunting_preferences(self.db, self.settings)
        enable_low_headers = prefs["enable_low_value_header_findings"]

        inspected = [str(domain) for domain in ctx.get("inspected_domains") or [] if domain]
        query: dict[str, Any] = {
            "status": "inspected",
            "$or": [{"http_status": {"$ne": None}}, {"dns_status": 3}],
        }
        if inspected:
            query["domain"] = {"$in": inspected}

        assets = (
            await self.db["assets"]
            .find(
                query,
                {
                    "_id": 0,
                    "domain": 1,
                    "program_id": 1,
                    "http_status": 1,
                    "scheme_used": 1,
                    "final_url": 1,
                    "headers": 1,
                    "body_excerpt": 1,
                    "dns_cname_chain": 1,
                    "dns_status": 1,
                    "cors_probe": 1,
                    "js_intel": 1,
                    "artifact_probes": 1,
                    "wayback_intel": 1,
                    "inspected_at": 1,
                },
            )
            .sort([("inspected_at", -1), ("domain", 1)])
            .to_list(length=max(1, self.settings.MAX_POSTURE_ASSETS_PER_TICK))
        )
        if not assets:
            return {
                "assets_audited": 0,
                "findings_created": 0,
                "duplicates_skipped": 0,
                "resolved_findings_dismissed": 0,
                "hygiene_notes_recorded": 0,
                "summary": "No reachable inspected assets available for posture audit",
            }

        domains = [asset["domain"] for asset in assets]
        scopes = await self.db["asset_scopes"].find(
            {"asset_domain": {"$in": domains}, "is_active": True},
            {"_id": 0, "asset_domain": 1, "program_id": 1},
        ).to_list(length=max(1, len(domains) * 20))
        owners: dict[str, list[str]] = {}
        for scope in scopes:
            if scope.get("asset_domain") and scope.get("program_id"):
                owners.setdefault(str(scope["asset_domain"]), []).append(str(scope["program_id"]))

        now = datetime.now(timezone.utc)
        candidates: list[dict[str, Any]] = []
        expected_pairs: dict[str, set[tuple[str, str]]] = {}
        hygiene_recorded = 0

        for asset in assets:
            program_ids = sorted(set(owners.get(asset["domain"]) or [str(asset.get("program_id") or "")]))
            asset_notes: list[dict[str, Any]] = []
            seen_note_types: set[str] = set()

            for program_id in filter(None, program_ids):
                generated, notes = audit_asset_posture(
                    asset,
                    now,
                    program_id=program_id,
                    require_https=self.settings.POSTURE_AUDIT_REQUIRE_HTTPS,
                    success_status_only=self.settings.POSTURE_AUDIT_SUCCESS_STATUS_ONLY,
                    allow_auth_statuses=self.settings.POSTURE_AUDIT_ALLOW_AUTH_STATUSES,
                    report_permissive_cors=self.settings.POSTURE_REPORT_WILDCARD_CORS_WITHOUT_CREDENTIALS,
                    report_referrer=self.settings.POSTURE_REPORT_MISSING_REFERRER_POLICY,
                    enable_low_value_header_findings=enable_low_headers,
                )
                candidates.extend(generated)
                pair_set = expected_pairs.setdefault(asset["domain"], set())
                pair_set.update((item["finding_type"], program_id) for item in generated)
                pair_set.update((note["type"], program_id) for note in notes)
                for note in notes:
                    if note["type"] not in seen_note_types:
                        seen_note_types.add(note["type"])
                        asset_notes.append(note)

            await self.db["assets"].update_one(
                {"domain": asset["domain"]},
                {"$set": {"posture_notes": asset_notes, "posture_audited_at": now, "updated_at": now}},
            )
            if asset_notes:
                hygiene_recorded += 1

        created, skipped = await insert_deduplicated_findings(self.db, candidates)
        dismissed = 0
        if self.settings.POSTURE_CLOSE_RESOLVED_RAW_FINDINGS:
            for asset in assets:
                current = expected_pairs.get(asset["domain"], set())
                existing = await self.db["findings"].find(
                    {"asset_domain": asset["domain"], "finding_type": {"$in": list(_POSTURE_TYPES)}, "status": "raw"},
                    {"_id": 0, "finding_type": 1, "program_id": 1},
                ).to_list(length=100)
                for finding in existing:
                    pair = (str(finding.get("finding_type") or ""), str(finding.get("program_id") or ""))
                    if pair not in current:
                        result = await self.db["findings"].update_one(
                            {"asset_domain": asset["domain"], "finding_type": pair[0], "program_id": pair[1], "status": "raw"},
                            {"$set": {"status": "dismissed", "dismiss_reason": "Posture no longer observed", "dismissed_at": now, "updated_at": now}},
                        )
                        dismissed += result.modified_count

        return {
            "assets_audited": len(assets),
            "findings_created": created,
            "duplicates_skipped": skipped,
            "resolved_findings_dismissed": dismissed,
            "hygiene_notes_recorded": hygiene_recorded,
            "low_value_header_findings_enabled": enable_low_headers,
            "summary": (
                f"Audited {len(assets)} assets -> {created} high-signal findings "
                f"({hygiene_recorded} assets with quiet posture notes, {skipped} duplicates skipped, {dismissed} resolved)"
            ),
        }
