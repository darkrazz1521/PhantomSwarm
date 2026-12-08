"""Comprehensive Pack A tests: hunting preferences, bounty priority, takeover, CORS, and reporting."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any

import httpx
import pytest

from app.agents.asset_deduplicator import AssetDeduplicatorAgent
from app.agents.false_positive_killer import FalsePositiveKillerAgent
from app.agents.http_metadata_reader import HttpMetadataReaderAgent
from app.agents.program_watcher import ProgramWatcherAgent
from app.agents.remediation_advisor import RemediationAdvisorAgent
from app.agents.report_formatter import ReportFormatterAgent, build_markdown_report
from app.agents.scope_parser import ScopeParserAgent
from app.agents.security_posture_auditor import SecurityPostureAuditorAgent
from app.agents.severity_estimator import SeverityEstimatorAgent, estimate_cvss_details
from app.agents.subdomain_collector import SubdomainCollectorAgent
from app.config import Settings
from app.main import app, get_runtime_settings
from app.utils.takeover_signatures import evaluate_takeover
from tests.fakes import FakeMongoDatabase


@pytest.mark.asyncio
async def test_hunting_preferences_endpoints_and_persistence() -> None:
    db = FakeMongoDatabase()
    test_settings = Settings(
        CRON_SECRET="pack-a-secret",
        ADMIN_USERNAME="admin",
        ADMIN_PASSWORD="admin-password",
        BOUNTY_ONLY_MODE=True,
        ENABLE_LOW_VALUE_HEADER_FINDINGS=False,
    )
    app.dependency_overrides[get_runtime_settings] = lambda: test_settings
    app.state.db = db
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as api_client:
            unauth = await api_client.get("/api/hunting-preferences")
            assert unauth.status_code == 401

            login_resp = await api_client.post(
                "/api/auth/login",
                json={"username": "admin", "password": "admin-password"},
            )
            assert login_resp.status_code == 200
            headers = {"Authorization": f"Bearer {login_resp.json()['access_token']}"}

            get_default = await api_client.get("/api/hunting-preferences", headers=headers)
            assert get_default.status_code == 200
            assert get_default.json() == {
                "bounty_only_mode": True,
                "enable_low_value_header_findings": False,
                "enable_deep_recon_probes": True,
            }

            bad_patch = await api_client.patch("/api/hunting-preferences", headers=headers, json={})
            assert bad_patch.status_code == 400

            patch_1 = await api_client.patch(
                "/api/hunting-preferences",
                headers=headers,
                json={"enable_low_value_header_findings": True},
            )
            assert patch_1.status_code == 200
            assert patch_1.json() == {
                "bounty_only_mode": True,
                "enable_low_value_header_findings": True,
                "enable_deep_recon_probes": True,
            }

            stored = await db["swarm_config"].find_one({"_id": "hunting_preferences"})
            assert stored is not None
            assert stored["bounty_only_mode"] is True
            assert stored["enable_low_value_header_findings"] is True

            patch_2 = await api_client.patch(
                "/api/hunting-preferences",
                headers=headers,
                json={"bounty_only_mode": False},
            )
            assert patch_2.status_code == 200
            assert patch_2.json() == {
                "bounty_only_mode": False,
                "enable_low_value_header_findings": True,
                "enable_deep_recon_probes": True,
            }
    finally:
        app.dependency_overrides.clear()
        app.state.db = None


@pytest.mark.asyncio
async def test_bounty_only_prioritization_propagation_and_graceful_fallback() -> None:
    db = FakeMongoDatabase()
    h1_feed = [
        {
            "handle": "vdp-first",
            "name": "VDP First",
            "offers_bounties": False,
            "targets": {"in_scope": [{"asset_identifier": "*.vdp.test", "asset_type": "WILDCARD"}]},
        },
        {
            "handle": "paid-target",
            "name": "Paid Target",
            "offers_bounties": True,
            "targets": {"in_scope": [{"asset_identifier": "*.paid.test", "asset_type": "WILDCARD"}]},
        },
    ]

    def feed_handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "hackerone" in url:
            return httpx.Response(200, json=h1_feed)
        if "bugcrowd" in url:
            return httpx.Response(200, json=[])
        if "api.hackertarget.com/hostsearch/?q=paid.test" in url:
            return httpx.Response(200, text="app.paid.test,1.2.3.4\n")
        if "api.hackertarget.com/hostsearch/?q=vdp.test" in url:
            return httpx.Response(200, text="app.vdp.test,1.2.3.5\n")
        if "crt.sh" in url:
            return httpx.Response(200, json=[])
        if "cloudflare-dns.com" in url or "dns.google" in url:
            return httpx.Response(200, json={"Status": 0, "Answer": []})
        if url.startswith("https://app.paid.test"):
            return httpx.Response(200, text="<html><title>Paid App</title></html>")
        return httpx.Response(404)

    settings = Settings(
        PROGRAMS_PER_TICK=1,
        DOMAINS_PER_TICK=2,
        MAX_ASSETS_PER_TICK=5,
        CRT_SH_RATE_LIMIT_SECONDS=0.0,
        HTTP_ENFORCE_DNS_SAFETY=False,
        BOUNTY_ONLY_MODE=True,
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(feed_handler)) as client:
        # 1. ProgramWatcher selects paid-target BEFORE vdp-first even when VDP appears earlier.
        pw_res = await ProgramWatcherAgent(db=db, settings=settings, http_client=client).execute({})
        assert pw_res["details"]["upserted_program_ids"] == ["hackerone:paid-target"]

        # 2. Seed a VDP program directly too, verify ScopeParser filters ONLY paid when bounty_only_mode=True.
        await db["programs"].insert_one(
            {
                "program_id": "hackerone:vdp-first",
                "platform": "hackerone",
                "handle": "vdp-first",
                "offers_bounties": False,
                "eligible_for_recon": True,
                "scope_dirty": True,
                "scope_parsed_at": None,
                "in_scope_raw": [{"asset_identifier": "*.vdp.test", "asset_type": "WILDCARD"}],
                "out_of_scope_raw": [],
            }
        )
        sp_res = await ScopeParserAgent(db=db, settings=settings).execute({})
        assert sp_res["details"]["programs_parsed"] == 1
        paid_scope = await db["scope_domains"].find_one({"program_id": "hackerone:paid-target"})
        assert paid_scope is not None and paid_scope["offers_bounties"] is True
        assert await db["scope_domains"].find_one({"program_id": "hackerone:vdp-first"}) is None

        # 3. Seed a VDP scope_domain + VDP asset; verify Collector and HttpMetadataReader pick paid only.
        await db["scope_domains"].insert_one(
            {
                "program_id": "hackerone:vdp-first",
                "domain": "vdp.test",
                "offers_bounties": False,
                "is_wildcard": True,
                "last_checked_at": None,
            }
        )
        ctx: dict[str, Any] = {}
        sc_res = await SubdomainCollectorAgent(db=db, settings=settings, http_client=client).execute(ctx)
        assert [r["domain"] for r in sc_res["details"]["domain_results"]] == ["paid.test"]
        assert ctx["discovered_assets"][0]["offers_bounties"] is True

        dedup_res = await AssetDeduplicatorAgent(db=db, settings=settings).execute(ctx)
        assert dedup_res["details"]["new_assets_inserted"] == 1
        await db["assets"].insert_one(
            {
                "domain": "app.vdp.test",
                "program_id": "hackerone:vdp-first",
                "offers_bounties": False,
                "status": "discovered",
                "discovered_at": datetime.now(timezone.utc),
            }
        )
        http_res = await HttpMetadataReaderAgent(db=db, settings=settings, http_client=client).execute({})
        assert http_res["details"]["assets_probed"] == 1
        assert (await db["assets"].find_one({"domain": "app.paid.test"}))["status"] == "inspected"
        assert (await db["assets"].find_one({"domain": "app.vdp.test"}))["status"] == "discovered"

    # 4. Graceful fallback when ZERO paid targets exist in DB.
    fallback_db = FakeMongoDatabase()
    await fallback_db["programs"].insert_one(
        {
            "program_id": "vdp:only",
            "platform": "hackerone",
            "offers_bounties": False,
            "eligible_for_recon": True,
            "scope_dirty": True,
            "scope_parsed_at": None,
            "in_scope_raw": [{"asset_identifier": "*.vdp.test", "asset_type": "WILDCARD"}],
            "out_of_scope_raw": [],
        }
    )
    sp_fb = await ScopeParserAgent(db=fallback_db, settings=Settings(BOUNTY_ONLY_MODE=True)).execute({})
    assert sp_fb["details"]["programs_parsed"] == 1


@pytest.mark.asyncio
async def test_low_value_header_noise_silenced_to_posture_notes_and_toggleable() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_one(
        {
            "domain": "clean.example.com",
            "program_id": "h1:paid",
            "status": "inspected",
            "http_status": 200,
            "scheme_used": "https",
            "headers": {"access-control-allow-origin": "*"},
            "body_excerpt": "<html><body>Hello</body></html>",
        }
    )

    # Default: ENABLE_LOW_VALUE_HEADER_FINDINGS=False
    muted = await SecurityPostureAuditorAgent(
        db=db,
        settings=Settings(
            ENABLE_LOW_VALUE_HEADER_FINDINGS=False,
            POSTURE_REPORT_WILDCARD_CORS_WITHOUT_CREDENTIALS=True,
        ),
    ).execute({})
    assert muted["details"]["findings_created"] == 0
    assert muted["details"]["hygiene_notes_recorded"] == 1
    assert await db["findings"].count_documents({}) == 0

    asset_doc = await db["assets"].find_one({"domain": "clean.example.com"})
    note_types = {n["type"] for n in asset_doc["posture_notes"]}
    assert {"missing_hsts", "missing_csp", "missing_x_content_type_options", "missing_x_frame_options", "wildcard_cors"} <= note_types

    # Toggle enabled via hunting_preferences -> findings are emitted.
    await db["swarm_config"].update_one(
        {"_id": "hunting_preferences"},
        {"$set": {"enable_low_value_header_findings": True}},
        upsert=True,
    )
    enabled = await SecurityPostureAuditorAgent(db=db).execute({})
    assert enabled["details"]["findings_created"] == 4


@pytest.mark.asyncio
async def test_passive_subdomain_takeover_body_nxdomain_and_negative_controls() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_many(
        [
            {"domain": "gh-dangling.example.com", "program_id": "p1", "status": "discovered", "discovered_at": datetime(2026, 1, 1, tzinfo=timezone.utc)},
            {"domain": "s3-dangling.example.com", "program_id": "p1", "status": "discovered", "discovered_at": datetime(2026, 1, 2, tzinfo=timezone.utc)},
            {"domain": "az-nxdomain.example.com", "program_id": "p1", "status": "discovered", "discovered_at": datetime(2026, 1, 3, tzinfo=timezone.utc)},
            {"domain": "safe-cdn.example.com", "program_id": "p1", "status": "discovered", "discovered_at": datetime(2026, 1, 4, tzinfo=timezone.utc)},
            {"domain": "false-body.example.com", "program_id": "p1", "status": "discovered", "discovered_at": datetime(2026, 1, 5, tzinfo=timezone.utc)},
        ]
    )

    def takeover_handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "cloudflare-dns.com/dns-query" in url:
            name = request.url.params.get("name", "")
            if name == "gh-dangling.example.com":
                return httpx.Response(200, json={"Status": 0, "Answer": [{"type": 5, "data": "alias.github.io."}]})
            if name == "s3-dangling.example.com":
                return httpx.Response(200, json={"Status": 0, "Answer": [{"type": 5, "data": "unclaimed-bucket.s3-website-us-east-1.amazonaws.com."}]})
            if name == "az-nxdomain.example.com":
                return httpx.Response(200, json={"Status": 0, "Answer": [{"type": 5, "data": "dead-svc.azurewebsites.net."}]})
            if name == "dead-svc.azurewebsites.net":
                return httpx.Response(200, json={"Status": 3, "Answer": []})
            if name == "safe-cdn.example.com":
                return httpx.Response(200, json={"Status": 0, "Answer": [{"type": 5, "data": "d1111.cloudfront.net."}]})
            return httpx.Response(200, json={"Status": 0, "Answer": []})
        if url.startswith("https://gh-dangling.example.com"):
            return httpx.Response(404, headers={"content-type": "text/html"}, text="<html>There isn't a GitHub Pages site here.</html>")
        if url.startswith("https://s3-dangling.example.com"):
            return httpx.Response(404, headers={"content-type": "application/xml"}, text="<Error><Code>NoSuchBucket</Code><Message>The specified bucket does not exist</Message></Error>")
        if "az-nxdomain.example.com" in url:
            raise httpx.ConnectError("NXDOMAIN", request=request)
        if url.startswith("https://safe-cdn.example.com"):
            return httpx.Response(200, headers={"content-type": "text/html"}, text="<html>Healthy CDN</html>")
        if url.startswith("https://false-body.example.com"):
            return httpx.Response(404, headers={"content-type": "text/html"}, text="<html>Repository not found</html>")
        return httpx.Response(404)

    settings = Settings(MAX_ASSETS_PER_TICK=10, HTTP_ENFORCE_DNS_SAFETY=False, ENABLE_LOW_VALUE_HEADER_FINDINGS=False)
    async with httpx.AsyncClient(transport=httpx.MockTransport(takeover_handler)) as client:
        probe_res = await HttpMetadataReaderAgent(db=db, settings=settings, http_client=client).execute({})
    assert probe_res["details"]["assets_probed"] == 5

    # NXDOMAIN CNAME asset marked inspected so SecurityPostureAuditor picks it up.
    az_asset = await db["assets"].find_one({"domain": "az-nxdomain.example.com"})
    assert az_asset["status"] == "inspected"
    assert az_asset["dns_status"] == 3
    assert az_asset["dns_cname_chain"] == ["dead-svc.azurewebsites.net"]

    audit_res = await SecurityPostureAuditorAgent(db=db, settings=settings).execute({})
    assert audit_res["details"]["findings_created"] == 3

    takeover_findings = await db["findings"].find({"finding_type": "subdomain_takeover"}).to_list(10)
    by_dom = {f["asset_domain"]: f for f in takeover_findings}
    assert set(by_dom.keys()) == {
        "gh-dangling.example.com",
        "s3-dangling.example.com",
        "az-nxdomain.example.com",
    }
    assert by_dom["gh-dangling.example.com"]["evidence"]["provider"] == "GitHub Pages"
    assert by_dom["gh-dangling.example.com"]["evidence"]["match_mode"] == "body_signature"
    assert by_dom["s3-dangling.example.com"]["evidence"]["provider"] == "AWS S3"
    assert by_dom["az-nxdomain.example.com"]["evidence"]["provider"] == "Azure"
    assert by_dom["az-nxdomain.example.com"]["evidence"]["match_mode"] == "dangling_nxdomain"
    assert "dig +short CNAME az-nxdomain.example.com" in by_dom["az-nxdomain.example.com"]["evidence"]["repro_cmd"]

    # Negative check: non-matching CNAME even with matching phrase produces None.
    assert evaluate_takeover(["myorigin.example.net"], 0, "Repository not found") is None
    # Negative check: matching CNAME with live 200 healthy body produces None.
    assert evaluate_takeover(["live-app.github.io"], 0, "<html>Welcome</html>") is None


@pytest.mark.asyncio
async def test_credentialed_cors_probes_and_scoring_remediation_reports() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_many(
        [
            {"domain": "reflected.example.com", "program_id": "p1", "status": "discovered", "discovered_at": datetime(2026, 1, 1, tzinfo=timezone.utc)},
            {"domain": "api.nullcors.example.com", "program_id": "p1", "status": "discovered", "discovered_at": datetime(2026, 1, 2, tzinfo=timezone.utc)},
            {"domain": "wildcard-plain.example.com", "program_id": "p1", "status": "discovered", "discovered_at": datetime(2026, 1, 3, tzinfo=timezone.utc)},
        ]
    )

    def cors_handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "cloudflare-dns.com" in url:
            return httpx.Response(503)
        if "dns.google" in url:
            return httpx.Response(200, json={"Status": 0, "Answer": []})

        origin = request.headers.get("origin", "")
        if "reflected.example.com" in url:
            if origin == "https://cors-verify.invalid":
                return httpx.Response(
                    200,
                    headers={
                        "access-control-allow-origin": origin,
                        "access-control-allow-credentials": "true",
                    },
                    text="ok",
                )
            return httpx.Response(200, text="ok")

        if "api.nullcors.example.com" in url:
            if origin == "null":
                return httpx.Response(
                    200,
                    headers={
                        "access-control-allow-origin": "null",
                        "access-control-allow-credentials": "true",
                    },
                    text='{"user":1}',
                )
            return httpx.Response(200, text='{"user":1}')

        if "wildcard-plain.example.com" in url:
            return httpx.Response(
                200,
                headers={"access-control-allow-origin": "*"},
                text="public",
            )
        return httpx.Response(404)

    settings = Settings(
        MAX_ASSETS_PER_TICK=10,
        HTTP_ENFORCE_DNS_SAFETY=False,
        ENABLE_LOW_VALUE_HEADER_FINDINGS=False,
        LLM_API_KEY="",
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(cors_handler)) as client:
        await HttpMetadataReaderAgent(db=db, settings=settings, http_client=client).execute({})

    audit_res = await SecurityPostureAuditorAgent(db=db, settings=settings).execute({})
    # Plain wildcard ACAO:* without credentials is muted; only the 2 credentialed CORS flaws emit findings.
    assert audit_res["details"]["findings_created"] == 2

    ref_finding = await db["findings"].find_one({"asset_domain": "reflected.example.com"})
    null_finding = await db["findings"].find_one({"asset_domain": "api.nullcors.example.com"})
    assert ref_finding["finding_type"] == "cors_credentialed_origin_reflection"
    assert ref_finding["severity"] == "high"
    assert "Origin: https://cors-verify.invalid" in ref_finding["evidence"]["repro_cmd"]
    assert null_finding["finding_type"] == "cors_null_origin_credentials"
    assert null_finding["severity"] == "high"
    assert "Origin: null" in null_finding["evidence"]["repro_cmd"]

    # Triage -> Severity -> Remediation -> Report end-to-end
    await FalsePositiveKillerAgent(db=db, settings=settings).execute({})
    await SeverityEstimatorAgent(db=db, settings=settings).execute({})
    await RemediationAdvisorAgent(db=db, settings=settings).execute({})
    await ReportFormatterAgent(db=db, settings=settings).execute({})

    scored_ref = await db["findings"].find_one({"finding_type": "cors_credentialed_origin_reflection"})
    scored_null = await db["findings"].find_one({"finding_type": "cors_null_origin_credentials"})
    assert scored_ref["cvss_score"] == 7.5
    assert scored_ref["severity"] == "high"
    assert scored_null["cvss_score"] == 6.5
    assert scored_null["severity"] == "medium"

    takeover_score, takeover_sev, _, takeover_vec, _, _ = estimate_cvss_details(
        {"finding_type": "subdomain_takeover", "asset_domain": "sub.example.com"}
    )
    assert takeover_score == 8.2
    assert takeover_sev == "high"
    assert takeover_vec == "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:L/A:N"

    reports = await db["reports"].find({}).to_list(10)
    assert len(reports) == 2
    ref_rep = next(r for r in reports if r["asset_domain"] == "reflected.example.com")
    assert "## Verification Command" in ref_rep["markdown_report"]
    assert "https://cors-verify.invalid" in ref_rep["markdown_report"]

    takeover_md = build_markdown_report(
        {
            "title": "Potential subdomain takeover (GitHub Pages)",
            "asset_domain": "gh-dangling.example.com",
            "program_id": "p1",
            "finding_type": "subdomain_takeover",
            "severity": "high",
            "cvss_score": 8.2,
            "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:L/A:N",
            "priority": "high",
            "evidence": {
                "provider": "GitHub Pages",
                "cname_chain": ["alias.github.io"],
                "repro_cmd": "dig +short CNAME gh-dangling.example.com && curl -iL https://gh-dangling.example.com",
            },
        }
    )
    assert "dig +short CNAME gh-dangling.example.com" in takeover_md
    assert "Verify `GitHub Pages` returns an unclaimed error banner" in takeover_md
