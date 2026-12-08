"""Comprehensive Pack B tests: JS intel, open buckets, artifacts, Wayback miner, first-mover alerts."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

import httpx
import pytest

from app.agents.archive_url_collector import ArchiveUrlCollectorAgent
from app.agents.change_detector import ChangeDetectorAgent
from app.agents.false_positive_killer import FalsePositiveKillerAgent
from app.agents.http_metadata_reader import HttpMetadataReaderAgent
from app.agents.remediation_advisor import RemediationAdvisorAgent
from app.agents.report_formatter import ReportFormatterAgent
from app.agents.security_posture_auditor import SecurityPostureAuditorAgent
from app.agents.severity_estimator import SeverityEstimatorAgent, estimate_cvss_details
from app.agents.telegram_dispatcher import TelegramDispatcherAgent
from app.config import Settings
from app.main import app, get_runtime_settings
from app.utils.js_intel import collect_js_intel, extract_script_urls, mask_secret, scan_js_text
from app.utils.wayback_miner import classify_wayback_urls
from tests.fakes import FakeMongoDatabase


def test_js_secret_entropy_placeholder_filtering_redaction_and_endpoints() -> None:
    raw_aws = "AKIA" + "9Q7Z2X4M8N1P3R6T"
    raw_stripe = "sk_" + "live_7b9K2mP4xQ8vR1tY3nL6zW9a2f"
    raw_slack = "xoxb" + "-492817263541-889911223344-aBcDeFgHiJkLmNoPqRsTuVwX"
    placeholder_aws = "AKIAIOSFODNN7EXAMPLE"
    public_stripe = "pk_" + "live_7b9K2mP4xQ8vR1tY3nL6zW9a2f"

    endpoints_block = "\n".join(f'fetch("/api/v1/route{i}");' for i in range(55))
    js_body = (
        f'const k1 = "{raw_aws}";\n'
        f'const k2 = "{raw_stripe}";\n'
        f'const k3 = "{raw_slack}";\n'
        f'const docExample = "{placeholder_aws}";\n'
        f'const stripePub = "{public_stripe}";\n'
        f'const s3 = "https://open-prod-bucket.s3.amazonaws.com";\n'
        f'const fb = "https://demo-prod-db.firebaseio.com";\n'
        f'{endpoints_block}\n'
        "//# sourceMappingURL=app.bundle.js.map\n"
    )
    res = scan_js_text(js_body, "https://app.example.com/static/app.bundle.js")
    secrets_by_type = {s["type"]: s for s in res["secret_candidates"]}

    assert set(secrets_by_type.keys()) == {"aws_access_key", "stripe_live_secret", "slack_token"}
    assert secrets_by_type["aws_access_key"]["masked_value"] == mask_secret(raw_aws)
    assert raw_aws not in secrets_by_type["aws_access_key"]["masked_value"]
    assert raw_aws not in secrets_by_type["aws_access_key"]["context"]
    assert raw_stripe not in secrets_by_type["stripe_live_secret"]["masked_value"]
    assert raw_stripe not in secrets_by_type["stripe_live_secret"]["context"]
    assert "sk_live_****9a2f" == secrets_by_type["stripe_live_secret"]["masked_value"]
    assert len(res["hidden_endpoints"]) == 40
    assert "https://open-prod-bucket.s3.amazonaws.com" in res["cloud_buckets"]
    assert "https://demo-prod-db.firebaseio.com" in res["cloud_buckets"]
    assert res["source_map_candidates"] == ["https://app.example.com/static/app.bundle.js.map"]

    # Skip analytics trackers cleanly when extracting script URLs.
    html = (
        '<script src="https://www.googletagmanager.com/gtm.js?id=GTM-1"></script>'
        '<script src="https://browser.sentry-cdn.com/7.0/bundle.min.js"></script>'
        '<script src="/_next/static/chunks/main-123.js"></script>'
    )
    extracted = extract_script_urls(html, "https://app.example.com", "app.example.com", max_files=4)
    assert extracted == ["https://app.example.com/_next/static/chunks/main-123.js"]


@pytest.mark.asyncio
async def test_js_byte_cap_and_open_s3_firebase_vs_denied() -> None:
    raw_tail_secret = "sk_" + "live_9x8K2mP4xQ8vR1tY3nL6zW9z9z"
    # Place tail secret past MAX_JS_BYTES (512 bytes in test) so truncation proves cap works cleanly.
    js_payload = (
        'const ep = "/api/v2/admin/audit";\n'
        'const s3Open = "https://public-assets.s3.amazonaws.com";\n'
        'const fbOpen = "https://open-rtdb.firebaseio.com";\n'
        'const fbDenied = "https://locked-rtdb.firebaseio.com";\n'
        + (" " * 700)
        + f'const lateSecret = "{raw_tail_secret}";\n'
    )

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == "https://app.example.com/app.js":
            return httpx.Response(200, headers={"content-type": "application/javascript"}, text=js_payload)
        if "public-assets.s3.amazonaws.com" in url:
            return httpx.Response(200, headers={"content-type": "application/xml"}, text="<ListBucketResult><Name>public-assets</Name></ListBucketResult>")
        if "open-rtdb.firebaseio.com/.json" in url:
            return httpx.Response(200, json={"users_count": 42})
        if "locked-rtdb.firebaseio.com/.json" in url:
            return httpx.Response(200, json={"error": "Permission denied"})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        intel = await collect_js_intel(
            client,
            html_text='<script src="/app.js"></script>',
            base_url="https://app.example.com",
            domain="app.example.com",
            max_js_files=4,
            max_js_bytes=512,
        )

    assert intel["scripts_scanned"] == ["https://app.example.com/app.js"]
    assert "/api/v2/admin/audit" in intel["hidden_endpoints"]
    # Late secret beyond 512-byte cap must NOT be downloaded/scanned.
    assert intel["secret_candidates"] == []
    # Open S3 & open Firebase verified; locked Firebase with "Permission denied" rejected.
    open_urls = {b["url"]: b["provider"] for b in intel["open_buckets"]}
    assert open_urls == {
        "https://public-assets.s3.amazonaws.com": "AWS S3",
        "https://open-rtdb.firebaseio.com": "Firebase RTDB",
    }


@pytest.mark.asyncio
async def test_safe_artifact_probes_true_positives_vs_html_soft_404() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_many(
        [
            {"domain": "vuln.example.com", "program_id": "p1", "offers_bounties": True, "status": "discovered", "discovered_at": datetime(2026, 1, 1, tzinfo=timezone.utc)},
            {"domain": "soft404.example.com", "program_id": "p1", "offers_bounties": True, "status": "discovered", "discovered_at": datetime(2026, 1, 2, tzinfo=timezone.utc)},
        ]
    )

    real_aws_key = "AKIA" + "9Q7Z2X4M8N1P3R6T"
    real_stripe_key = "sk_" + "live_7b9K2mP4xQ8vR1tY3nL6zW9a2f"

    def artifact_handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "cloudflare-dns.com" in url or "dns.google" in url:
            return httpx.Response(200, json={"Status": 0, "Answer": []})

        if "vuln.example.com" in url:
            if url.endswith("/.git/HEAD"):
                return httpx.Response(200, headers={"content-type": "text/plain"}, text="ref: refs/heads/main\n")
            if url.endswith("/.env"):
                return httpx.Response(
                    200,
                    headers={"content-type": "text/plain"},
                    text="DB_PASSWORD=super_secret_db_pass\nSECRET_KEY=top_secret_app_key_value\n",
                )
            if url.endswith("/actuator/env"):
                return httpx.Response(200, json={"activeProfiles": ["prod"], "propertySources": [{"name": "applicationConfig"}]})
            if url.endswith("/swagger.json"):
                return httpx.Response(200, json={"openapi": "3.0.1", "paths": {"/api/public/ping": {}, "/internal/admin/users": {}}})
            if "/graphql" in url:
                return httpx.Response(200, json={"data": {"__schema": {"queryType": {"name": "Query"}}}})
            if url.endswith("/robots.txt"):
                return httpx.Response(200, headers={"content-type": "text/plain"}, text="User-agent: *\nDisallow: /internal/ops\nDisallow: /admin\n")
            if url.endswith("/bundle.js"):
                return httpx.Response(
                    200,
                    headers={"content-type": "application/javascript"},
                    text=f'const a="{real_aws_key}";\nconst s="{real_stripe_key}";\nfetch("/api/v1/private");\n//# sourceMappingURL=bundle.js.map',
                )
            if url.endswith("/bundle.js.map"):
                return httpx.Response(200, headers={"content-type": "application/json"})
            return httpx.Response(200, headers={"content-type": "text/html"}, text='<html><script src="/bundle.js"></script></html>')

        if "soft404.example.com" in url:
            # SPA catch-all returning 200 text/html on every artifact probe path -> MUST be rejected!
            return httpx.Response(200, headers={"content-type": "text/html"}, text="<!doctype html><html><body>SPA Shell ref: refs/heads/main</body></html>")

        return httpx.Response(404)

    settings = Settings(
        MAX_ASSETS_PER_TICK=10,
        HTTP_ENFORCE_DNS_SAFETY=False,
        ENABLE_LOW_VALUE_HEADER_FINDINGS=False,
        ENABLE_DEEP_RECON_PROBES=True,
        LLM_API_KEY="",
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(artifact_handler)) as client:
        await HttpMetadataReaderAgent(db=db, settings=settings, http_client=client).execute({})

    soft_asset = await db["assets"].find_one({"domain": "soft404.example.com"})
    assert soft_asset["artifact_probes"]["exposed"] == []
    assert soft_asset["recon_intel"]["robots_interesting_paths"] == []

    vuln_asset = await db["assets"].find_one({"domain": "vuln.example.com"})
    assert vuln_asset["recon_intel"]["robots_interesting_paths"] == ["/internal/ops", "/admin"]
    assert vuln_asset["recon_intel"]["api_docs_urls"] == ["https://vuln.example.com/swagger.json"]
    assert vuln_asset["js_intel"]["exposed_source_maps"] == ["https://vuln.example.com/bundle.js.map"]

    # Ensure raw .env secrets & raw JS secrets are NEVER stored unmasked!
    env_art = next(a for a in vuln_asset["artifact_probes"]["exposed"] if a["finding_type"] == "exposed_env_file")
    assert "super_secret_db_pass" not in json.dumps(env_art)
    assert "top_secret_app_key_value" not in json.dumps(env_art)

    audit_res = await SecurityPostureAuditorAgent(db=db, settings=settings).execute({})
    assert audit_res["details"]["findings_created"] == 7

    findings = await db["findings"].find({"asset_domain": "vuln.example.com"}).to_list(20)
    ftypes = {f["finding_type"] for f in findings}
    assert ftypes == {
        "exposed_git_repository",
        "exposed_env_file",
        "exposed_actuator_env",
        "exposed_api_docs",
        "graphql_introspection_enabled",
        "leaked_js_secret",
    }
    raw_findings_blob = json.dumps(findings, default=str)
    assert real_aws_key not in raw_findings_blob
    assert real_stripe_key not in raw_findings_blob
    assert "super_secret_db_pass" not in raw_findings_blob

    # Soft404 host produces 0 findings.
    assert await db["findings"].count_documents({"asset_domain": "soft404.example.com"}) == 0

    # End-to-end Squad 3 triage -> Squad 4 CVSS scoring -> remediation -> reports.
    await FalsePositiveKillerAgent(db=db, settings=settings.model_copy(update={"MAX_FINDINGS_PER_TICK": 10})).execute({})
    await SeverityEstimatorAgent(db=db, settings=settings).execute({})
    await RemediationAdvisorAgent(db=db, settings=settings).execute({})
    await ReportFormatterAgent(db=db, settings=settings.model_copy(update={"MAX_REPORTS_PER_TICK": 10})).execute({})

    env_finding = await db["findings"].find_one({"finding_type": "exposed_env_file"})
    git_finding = await db["findings"].find_one({"finding_type": "exposed_git_repository"})
    act_finding = await db["findings"].find_one({"finding_type": "exposed_actuator_env"})
    gql_finding = await db["findings"].find_one({"finding_type": "graphql_introspection_enabled"})
    js_finding = await db["findings"].find_one({"finding_type": "leaked_js_secret"})
    assert env_finding["cvss_score"] == 8.6
    assert act_finding["cvss_score"] == 8.2
    assert js_finding["cvss_score"] == 8.2
    assert git_finding["cvss_score"] == 7.5
    assert gql_finding["cvss_score"] == 5.3

    env_rep = await db["reports"].find_one({"finding_id": env_finding["_id"]})
    assert "## Verification Command" in env_rep["markdown_report"]
    assert "curl -iL 'https://vuln.example.com/.env'" in env_rep["markdown_report"]


@pytest.mark.asyncio
async def test_wayback_miner_categorization_redaction_and_live_soft404_rejection() -> None:
    raw_urls = [
        "https://app.example.com/oauth/cb?access_token=live_secret_tok_99&redirect=https://app.example.com/home",
        "https://app.example.com/api/orders?order_id=1234&user_id=9",
        "https://app.example.com/download?file=../../etc/passwd",
        "https://app.example.com/backup/db-dump.sql",
        "https://app.example.com/old-config.bak",
    ]
    mined = classify_wayback_urls(raw_urls, "example.com")
    assert len(mined["token_urls"]) == 1
    assert "live_secret_tok_99" not in mined["token_urls"][0]
    assert "%5BREDACTED%5D" in mined["token_urls"][0] or "[REDACTED]" in mined["token_urls"][0]
    assert len(mined["hunting_params"]["ssrf_redirect"]) == 1
    assert len(mined["hunting_params"]["idor"]) == 1
    assert len(mined["hunting_params"]["file_path"]) == 1
    assert len(mined["sensitive_file_urls"]) == 2

    db = FakeMongoDatabase()
    await db["assets"].insert_one(
        {
            "domain": "app.example.com",
            "program_id": "p1",
            "status": "inspected",
            "http_status": 200,
            "scheme_used": "https",
            "headers": {},
            "inspected_at": datetime.now(timezone.utc),
            "archive_checked_at": None,
        }
    )

    def wb_handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "web.archive.org/cdx" in url:
            return httpx.Response(
                200,
                json=[
                    ["original"],
                    ["https://app.example.com/backup/live-dump.sql"],
                    ["https://app.example.com/soft404.bak"],
                ],
            )
        if url == "https://app.example.com/backup/live-dump.sql":
            return httpx.Response(200, headers={"content-type": "application/sql"}, text="-- MySQL dump\nCREATE TABLE users (id INT);")
        if url == "https://app.example.com/soft404.bak":
            return httpx.Response(200, headers={"content-type": "text/html"}, text="<html><body>404 Not Found</body></html>")
        return httpx.Response(404)

    settings = Settings(ARCHIVE_ASSETS_PER_TICK=2, ENABLE_DEEP_RECON_PROBES=True, ENABLE_LOW_VALUE_HEADER_FINDINGS=False)
    async with httpx.AsyncClient(transport=httpx.MockTransport(wb_handler)) as client:
        await ArchiveUrlCollectorAgent(db=db, settings=settings, http_client=client).execute({})

    asset = await db["assets"].find_one({"domain": "app.example.com"})
    live_hits = asset["wayback_intel"]["live_sensitive_files"]
    assert len(live_hits) == 1
    assert live_hits[0]["url"] == "https://app.example.com/backup/live-dump.sql"

    audit_res = await SecurityPostureAuditorAgent(db=db, settings=settings).execute({})
    assert audit_res["details"]["findings_created"] == 1
    finding = await db["findings"].find_one({"finding_type": "exposed_sensitive_file"})
    assert finding is not None and finding["severity"] == "high"
    score, sev, _, _, _, _ = estimate_cvss_details(finding)
    assert score == 8.6 and sev == "high"


@pytest.mark.asyncio
async def test_first_mover_surface_events_telegram_and_overview_exposure() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["assets"].insert_many(
        [
            {
                "domain": "resurrected.example.com",
                "program_id": "h1:paid",
                "offers_bounties": True,
                "status": "inspected",
                "http_status": 200,
                "prev_http_status": 404,
                "prev_probe_status": "retry_pending",
                "headers": {},
                "tech_stack": [],
                "js_intel": {"hidden_endpoints": ["/api/v1/alpha", "/api/v1/beta"]},
                "previous_snapshot": {
                    "http_status": 404,
                    "scheme_used": "https",
                    "final_url": "https://resurrected.example.com/",
                    "title": "Not found",
                    "tech_stack": [],
                    "security_headers": {},
                    "js_endpoints": ["/api/v1/alpha"],
                },
                "inspected_at": now,
            },
            {
                "domain": "staging-api.example.com",
                "program_id": "h1:paid",
                "offers_bounties": True,
                "status": "inspected",
                "http_status": 200,
                "headers": {},
                "tech_stack": [],
                "inspected_at": now,
            },
        ]
    )

    cd_res1 = await ChangeDetectorAgent(db=db).execute({})
    assert cd_res1["status"] == "success"
    assert cd_res1["details"]["first_mover_events_created"] == 3

    # Duplicate tick must not re-insert identical surface_events.
    await db["assets"].update_many({}, {"$set": {"change_checked_at": None}})
    cd_res2 = await ChangeDetectorAgent(db=db).execute({})
    assert cd_res2["details"]["first_mover_events_created"] == 0
    assert await db["surface_events"].count_documents({}) == 3

    events = await db["surface_events"].find({}).to_list(10)
    ev_types = {e["event_type"] for e in events}
    assert ev_types == {"asset_came_online", "new_privileged_surface", "new_js_endpoints"}

    # Telegram dispatches first-mover alerts and marks notified=True.
    tg_calls: list[dict[str, Any]] = []

    def tg_handler(request: httpx.Request) -> httpx.Response:
        tg_calls.append(json.loads(request.content.decode()))
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 99}})

    tg_settings = Settings(TELEGRAM_BOT_TOKEN="tok", TELEGRAM_CHAT_ID="-1001", MAX_TELEGRAM_ALERTS_PER_TICK=10)
    async with httpx.AsyncClient(transport=httpx.MockTransport(tg_handler)) as client:
        tg_res = await TelegramDispatcherAgent(db=db, settings=tg_settings, http_client=client).execute({})
    assert tg_res["details"]["first_mover_alerts_sent"] == 3
    assert len(tg_calls) == 3
    assert await db["surface_events"].count_documents({"notified": True}) == 3

    # Overview exposes first_mover_events.
    app.dependency_overrides[get_runtime_settings] = lambda: Settings(
        CRON_SECRET="ov-secret", ADMIN_USERNAME="admin", ADMIN_PASSWORD="pw"
    )
    app.state.db = db
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as api:
            tok = (await api.post("/api/auth/login", json={"username": "admin", "password": "pw"})).json()["access_token"]
            ov = await api.get("/api/overview", headers={"Authorization": f"Bearer {tok}"})
            assert ov.status_code == 200
            assert len(ov.json()["first_mover_events"]) == 3
    finally:
        app.dependency_overrides.clear()
        app.state.db = None
