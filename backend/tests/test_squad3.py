"""Unit tests for Squad 3 advisory correlation, posture audit, and triage agents."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import pytest

from app.agents.cve_feed_watcher import CveFeedWatcherAgent
from app.agents.false_positive_killer import (
    FalsePositiveKillerAgent,
    _safe_prompt_value,
    deterministic_triage,
)
from app.agents.security_posture_auditor import SecurityPostureAuditorAgent
from app.agents.tech_cve_matcher import TechCveMatcherAgent
from app.config import Settings
from tests.fakes import FakeMongoDatabase


@pytest.mark.asyncio
async def test_cve_feed_watcher_fetches_and_respects_6h_cooldown() -> None:
    db = FakeMongoDatabase()
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        assert "api.github.com/advisories" in str(request.url)
        return httpx.Response(
            200,
            json=[
                {
                    "ghsa_id": "GHSA-aaaa-bbbb-cccc",
                    "cve_id": "CVE-2026-1001",
                    "severity": "high",
                    "summary": "Auth bypass in Next.js middleware",
                    "published_at": "2026-12-01T10:00:00Z",
                    "vulnerabilities": [{"package": {"ecosystem": "npm", "name": "next"}}],
                },
                {
                    "ghsa_id": "GHSA-dddd-eeee-ffff",
                    "cve_id": None,
                    "severity": "critical",
                    "summary": "Critical Express issue",
                    "published_at": "2026-12-02T10:00:00Z",
                    "vulnerabilities": [{"package": {"ecosystem": "npm", "name": "express"}}],
                },
            ],
        )

    settings = Settings(CVE_REFRESH_HOURS=6)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        agent = CveFeedWatcherAgent(db=db, settings=settings, http_client=client)
        res1 = await agent.execute({})
        assert res1["status"] == "success"
        assert res1["details"]["skipped"] is False
        assert res1["details"]["cves_upserted"] == 2
        assert call_count == 1

        # Calling again immediately must skip HTTP call within 6h cooldown.
        res2 = await agent.execute({})
        assert res2["status"] == "success"
        assert res2["details"]["skipped"] is True
        assert call_count == 1

        # Simulate >6 hours elapsed -> refreshes again.
        await db["swarm_state"].update_one(
            {"state_key": "cve_feed_watcher"},
            {"$set": {"last_fetched_at": datetime.now(timezone.utc) - timedelta(hours=7)}},
        )
        res3 = await agent.execute({})
        assert res3["details"]["skipped"] is False
        assert call_count == 2


@pytest.mark.asyncio
async def test_cve_feed_watcher_sends_optional_github_token_header() -> None:
    db = FakeMongoDatabase()
    captured_auth: list[str | None] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_auth.append(request.headers.get("authorization"))
        return httpx.Response(200, json=[])

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        no_tok = CveFeedWatcherAgent(db=db, settings=Settings(GITHUB_TOKEN=""), http_client=client)
        await no_tok.execute({})

        with_tok = CveFeedWatcherAgent(
            db=db,
            settings=Settings(GITHUB_TOKEN="ghp_testtoken123"),
            http_client=client,
        )
        await with_tok.execute({})

    assert captured_auth == [None, "Bearer ghp_testtoken123"]


@pytest.mark.asyncio
async def test_cve_feed_watcher_honors_etag_and_stores_rich_advisory_metadata() -> None:
    db = FakeMongoDatabase()
    await db["cves"].insert_one({"cve_id": "CVE-old"})
    await db["swarm_state"].insert_one(
        {"state_key": "cve_feed_watcher", "etag": '"prior"', "last_fetched_at": datetime.now(timezone.utc) - timedelta(hours=7)}
    )
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        assert request.headers["if-none-match"] == '"prior"'
        return httpx.Response(304)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await CveFeedWatcherAgent(db=db, settings=Settings(CVE_REFRESH_HOURS=6), http_client=client).execute({})
    assert result["status"] == "success"
    assert result["details"]["not_modified"] is True
    assert calls == 1

    # Parser fields are exercised through a normal advisory refresh.
    await db["swarm_state"].update_one({"state_key": "cve_feed_watcher"}, {"$set": {"last_fetched_at": datetime.now(timezone.utc) - timedelta(hours=7), "etag": None}})
    def rich_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=[{
            "ghsa_id": "GHSA-rich", "cve_id": "CVE-2026-rich", "severity": "critical", "summary": "Rich advisory",
            "cvss": {"score": 9.8, "vector_string": "CVSS:3.1/AV:N"}, "cwes": [{"cwe_id": "CWE-79"}],
            "vulnerabilities": [{"package": {"name": "next"}, "vulnerable_version_range": "< 14.2.0"}],
            "withdrawn_at": "2026-12-01T00:00:00Z", "html_url": "https://github.com/advisories/GHSA-rich",
        }])
    async with httpx.AsyncClient(transport=httpx.MockTransport(rich_handler)) as client:
        await CveFeedWatcherAgent(db=db, settings=Settings(CVE_REFRESH_HOURS=6), http_client=client).execute({})
    doc = (await db["cves"].find({"cve_id": "CVE-2026-rich"}).to_list(1))[0]
    assert doc["cvss_score"] == 9.8
    assert doc["affected_version_ranges"] == {"next": "< 14.2.0"}
    assert doc["is_withdrawn"] is True


@pytest.mark.asyncio
async def test_tech_cve_matcher_correlates_and_deduplicates() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_many(
        [
            {
                "domain": "web.example.com",
                "program_id": "hackerone:ex",
                "status": "inspected",
                "tech_stack": ["Next.js", "Nginx"],
            },
            {
                "domain": "static.example.com",
                "program_id": "hackerone:ex",
                "status": "inspected",
                "tech_stack": ["React"],
            },
        ]
    )
    await db["cves"].insert_many(
        [
            {
                "cve_id": "CVE-2026-1001",
                "affected_tech": ["next"],
                "severity": "high",
                "summary": "Next.js issue",
            },
            {
                "cve_id": "CVE-2026-2002",
                "affected_tech": ["unreactive"],  # must NOT false-match React
                "severity": "high",
                "summary": "Unrelated package",
            },
        ]
    )

    agent = TechCveMatcherAgent(db=db, settings=Settings(CVE_MATCH_REQUIRE_VERSION=False))
    res1 = await agent.execute({})
    assert res1["status"] == "success"
    assert res1["details"]["findings_created"] == 1

    # Running again must deduplicate by asset_domain + cve_id.
    res2 = await agent.execute({})
    assert res2["details"]["findings_created"] == 0
    assert res2["details"]["duplicates_skipped"] == 1

    finding = (await db["findings"].find({}).to_list(10))[0]
    assert finding["asset_domain"] == "web.example.com"
    assert finding["cve_id"] == "CVE-2026-1001"
    assert finding["status"] == "raw"


@pytest.mark.asyncio
async def test_tech_cve_matcher_excludes_edge_and_preserves_all_scope_owners() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_one(
        {
            "domain": "shared.example.com",
            "program_id": "legacy:owner",
            "status": "inspected",
            "tech_fingerprints": [
                {"name": "Cloudflare", "category": "edge", "confidence": "high"},
                {"name": "Nginx", "category": "application", "confidence": "high", "version": "1.25.4"},
            ],
        }
    )
    await db["asset_scopes"].insert_many(
        [
            {"asset_domain": "shared.example.com", "program_id": "program:a", "is_active": True},
            {"asset_domain": "shared.example.com", "program_id": "program:b", "is_active": True},
        ]
    )
    await db["cves"].insert_many(
        [
            {"cve_id": "CVE-edge", "affected_tech": ["cloudflare"]},
            {"cve_id": "CVE-nginx", "affected_tech": ["nginx"]},
        ]
    )

    result = await TechCveMatcherAgent(db=db).execute({})
    assert result["details"]["findings_created"] == 2
    findings = await db["findings"].find({}).to_list(10)
    assert {row["program_id"] for row in findings} == {"program:a", "program:b"}
    assert {row["cve_id"] for row in findings} == {"CVE-nginx"}
    assert all(row["evidence"]["fingerprint_evidence"][0]["version"] == "1.25.4" for row in findings)


@pytest.mark.asyncio
async def test_tech_cve_matcher_requires_versions_and_dismisses_withdrawn_raw_findings() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_one(
        {"domain": "app.example.com", "program_id": "program:one", "status": "inspected", "tech_fingerprints": [
            {"name": "Next.js", "category": "application", "confidence": "high", "version": None}
        ]}
    )
    await db["cves"].insert_many([
        {"cve_id": "CVE-next", "affected_tech": ["next"], "is_withdrawn": False},
        {"cve_id": "CVE-withdrawn", "affected_tech": ["next"], "is_withdrawn": True},
    ])
    await db["findings"].insert_one(
        {"asset_domain": "app.example.com", "program_id": "program:one", "finding_type": "cve_match", "cve_id": "CVE-withdrawn", "dedup_key": "cve:CVE-withdrawn:program:program:one", "status": "raw"}
    )
    result = await TechCveMatcherAgent(db=db, settings=Settings(CVE_MATCH_REQUIRE_VERSION=True)).execute({})
    assert result["details"]["findings_created"] == 0
    assert result["details"]["unversioned_technologies_skipped"] == 1
    assert result["details"]["withdrawn_findings_dismissed"] == 1
    withdrawn = (await db["findings"].find({"cve_id": "CVE-withdrawn"}).to_list(1))[0]
    assert withdrawn["status"] == "dismissed"


@pytest.mark.asyncio
async def test_security_posture_auditor_flags_missing_headers_and_cors_deduplicated() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_many(
        [
            {
                "domain": "api.example.com",
                "program_id": "hackerone:ex",
                "status": "inspected",
                "http_status": 200,
                "scheme_used": "https",
                "headers": {
                    "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
                    "access-control-allow-origin": "*",
                    "access-control-allow-credentials": "true",
                },
            },
            {
                "domain": "dead.example.com",
                "program_id": "hackerone:ex",
                "status": "inspected",
                "http_status": None,
                "headers": {},
            },
        ]
    )

    agent = SecurityPostureAuditorAgent(db=db, settings=Settings(ENABLE_LOW_VALUE_HEADER_FINDINGS=True))
    res1 = await agent.execute({})
    assert res1["status"] == "success"
    # CSP frame-ancestors replaces XFO; expect HSTS, XCTO, and credentialed CORS.
    assert res1["details"]["findings_created"] == 3

    res2 = await agent.execute({})
    assert res2["details"]["findings_created"] == 0
    assert res2["details"]["duplicates_skipped"] == 3

    findings = await db["findings"].find({}).to_list(10)
    by_type = {f["finding_type"]: f for f in findings}
    assert set(by_type.keys()) == {"missing_hsts", "missing_x_content_type_options", "wildcard_cors"}
    assert by_type["missing_x_content_type_options"]["evidence"]["missing_header"] == "x-content-type-options"
    assert by_type["wildcard_cors"]["evidence"]["allow_credentials"] is True


@pytest.mark.asyncio
async def test_security_posture_auditor_skips_http_and_maps_active_scope_owners() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_many([
        {"domain": "http.example.com", "program_id": "legacy", "status": "inspected", "http_status": 200, "scheme_used": "http", "headers": {}},
        {"domain": "shared.example.com", "program_id": "legacy", "status": "inspected", "http_status": 200, "scheme_used": "https", "headers": {"access-control-allow-origin": "*"}},
    ])
    await db["asset_scopes"].insert_many([
        {"asset_domain": "shared.example.com", "program_id": "program:a", "is_active": True},
        {"asset_domain": "shared.example.com", "program_id": "program:b", "is_active": True},
    ])
    result = await SecurityPostureAuditorAgent(db=db, settings=Settings(ENABLE_LOW_VALUE_HEADER_FINDINGS=True)).execute({})
    # The HTTP host and credential-less CORS do not generate findings.
    assert result["details"]["findings_created"] == 8
    findings = await db["findings"].find({}).to_list(20)
    assert {row["program_id"] for row in findings} == {"program:a", "program:b"}
    assert "wildcard_cors" not in {row["finding_type"] for row in findings}


@pytest.mark.asyncio
async def test_false_positive_killer_deterministic_and_groq_modes() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["findings"].insert_many(
        [
            {
                "asset_domain": "api.example.com",
                "dedup_key": "cve:CVE-2026-1001",
                "finding_type": "cve_match",
                "title": "Next.js advisory",
                "severity": "high",
                "evidence": {"http_status": 200},
                "status": "raw",
                "llm_reasoning": None,
                "created_at": now,
            },
            {
                "asset_domain": "api.example.com",
                "dedup_key": "posture:missing_x_frame_options",
                "finding_type": "missing_x_frame_options",
                "title": "Missing XFO",
                "severity": "low",
                "evidence": {"http_status": 200, "csp_has_frame_ancestors": True},
                "status": "raw",
                "llm_reasoning": None,
                "created_at": now + timedelta(seconds=1),
            },
            {
                "asset_domain": "cdn.example.com",
                "dedup_key": "posture:wildcard_cors",
                "finding_type": "wildcard_cors",
                "title": "Wildcard CORS",
                "severity": "medium",
                "evidence": {"http_status": 200, "allow_credentials": False},
                "status": "raw",
                "llm_reasoning": None,
                "created_at": now + timedelta(seconds=2),
            },
        ]
    )

    # 1. Deterministic mode when LLM_API_KEY is unset.
    det_res = await FalsePositiveKillerAgent(db=db, settings=Settings(LLM_API_KEY="")).execute({})
    assert det_res["status"] == "success"
    assert det_res["details"]["mode"] == "deterministic"
    assert det_res["details"]["triaged"] == 1
    assert det_res["details"]["dismissed"] == 2

    # 2. Groq LLM mode when LLM_API_KEY is set.
    await db["findings"].insert_one(
        {
            "asset_domain": "app.example.com",
            "dedup_key": "posture:wildcard_cors",
            "finding_type": "wildcard_cors",
            "title": "Wildcard CORS on app",
            "severity": "medium",
            "evidence": {"http_status": 200, "allow_credentials": False},
            "status": "raw",
            "llm_reasoning": None,
            "created_at": now + timedelta(seconds=3),
        }
    )

    groq_calls: list[dict[str, Any]] = []

    def groq_handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://api.groq.com/openai/v1/chat/completions"
        assert request.headers.get("authorization") == "Bearer test-groq-key"
        body = json.loads(request.content.decode())
        groq_calls.append(body)
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "keep": True,
                                    "priority": "medium",
                                    "reasoning": "App subdomain exposes wildcard CORS worth manual review.",
                                }
                            )
                        }
                    }
                ]
            },
        )

    llm_settings = Settings(LLM_API_KEY="test-groq-key")
    async with httpx.AsyncClient(transport=httpx.MockTransport(groq_handler)) as client:
        llm_res = await FalsePositiveKillerAgent(
            db=db,
            settings=llm_settings,
            http_client=client,
        ).execute({})

    assert llm_res["status"] == "success"
    assert llm_res["details"]["mode"] == "groq"
    assert llm_res["details"]["triaged"] == 1
    assert len(groq_calls) == 1
    assert groq_calls[0]["model"] == "openai/gpt-oss-20b"
    assert groq_calls[0]["reasoning_effort"] == "low"
    assert groq_calls[0]["max_tokens"] >= 512

    app_finding = (await db["findings"].find({"asset_domain": "app.example.com"}).to_list(1))[0]
    assert app_finding["status"] == "triaged"
    assert app_finding["priority"] == "medium"
    assert "manual review" in app_finding["llm_reasoning"]


def test_false_positive_killer_redacts_prompt_data_and_downgrades_unconfirmed_cves() -> None:
    safe = _safe_prompt_value(
        {"title": "Normal", "Authorization": "do-not-send", "nested": {"set-cookie": "secret", "value": "keep"}},
        100,
    )
    assert "Authorization" not in safe
    assert "set-cookie" not in safe["nested"]
    assert safe["nested"]["value"] == "keep"

    keep, priority, reasoning = deterministic_triage(
        {"finding_type": "cve_match", "severity": "critical", "evidence": {"requires_manual_version_validation": True}}
    )
    assert keep is True
    assert priority == "medium"
    assert "not confirmed" in reasoning


@pytest.mark.asyncio
async def test_cve_feed_watcher_falls_back_to_cisa_kev_on_403() -> None:
    db = FakeMongoDatabase()
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        calls.append(url)
        if "api.github.com/advisories" in url:
            return httpx.Response(403, json={"message": "API rate limit exceeded"})
        if "known_exploited_vulnerabilities.json" in url:
            return httpx.Response(
                200,
                json={
                    "title": "CISA KEV",
                    "vulnerabilities": [
                        {
                            "cveID": "CVE-2026-0001",
                            "vendorProject": "Apache",
                            "product": "HTTP Server",
                            "vulnerabilityName": "Apache RCE",
                            "shortDescription": "Older KEV entry",
                            "dateAdded": "2026-01-10",
                        },
                        {
                            "cveID": "CVE-2026-9002",
                            "vendorProject": "nginx",
                            "product": "nginx",
                            "vulnerabilityName": "Nginx vuln",
                            "shortDescription": "Latest KEV entry",
                            "dateAdded": "2026-06-01",
                        },
                    ],
                },
            )
        raise AssertionError(url)

    settings = Settings(CVE_FALLBACK_KEV_LIMIT=1)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        res = await CveFeedWatcherAgent(db=db, settings=settings, http_client=client).execute({})

    assert res["status"] == "success"
    assert res["details"]["source"] == "cisa_kev"
    assert res["details"]["fallback_used"] is True
    assert res["details"]["cves_upserted"] == 1
    kev_doc = await db["cves"].find_one({"cve_id": "CVE-2026-9002"})
    assert kev_doc is not None
    assert kev_doc["source"] == "cisa_kev"
    assert "nginx" in kev_doc["affected_tech"]
    assert await db["cves"].find_one({"cve_id": "CVE-2026-0001"}) is None


@pytest.mark.asyncio
async def test_tech_cve_matcher_unversioned_capped_and_legacy_tech_stack() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_many(
        [
            {
                "domain": "modern.example.com",
                "program_id": "p1",
                "status": "inspected",
                "tech_fingerprints": [
                    {"name": "WordPress", "category": "application", "confidence": "high", "version": None},
                    {"name": "Cloudflare", "category": "edge", "confidence": "high", "version": None},
                ],
            },
            {
                "domain": "legacy.example.com",
                "program_id": "p1",
                "status": "inspected",
                "tech_stack": ["Cloudflare", "Nginx"],
            },
        ]
    )
    await db["cves"].insert_many(
        [
            {"cve_id": "CVE-WP-1", "affected_tech": ["wordpress"], "severity": "critical", "cvss_score": 9.8},
            {"cve_id": "CVE-WP-2", "affected_tech": ["wordpress"], "severity": "high", "cvss_score": 8.1},
            {"cve_id": "CVE-WP-LOW", "affected_tech": ["wordpress"], "severity": "low", "cvss_score": 3.1},
            {"cve_id": "CVE-NGX-1", "affected_tech": ["nginx"], "severity": "high", "cvss_score": 7.5},
            {"cve_id": "CVE-CF-EDGE", "affected_tech": ["cloudflare"], "severity": "critical", "cvss_score": 9.8},
        ]
    )

    res = await TechCveMatcherAgent(
        db=db, settings=Settings(CVE_MATCH_REQUIRE_VERSION=False, CVE_UNCONFIRMED_MAX_PER_TECH=1)
    ).execute({})
    assert res["status"] == "success"
    # WordPress capped at top 1 critical CVE (CVE-WP-1); low CVE & Cloudflare edge skipped; legacy Nginx matched.
    findings = await db["findings"].find({}).to_list(10)
    by_domain = {f["asset_domain"]: f for f in findings}
    assert set(by_domain.keys()) == {"modern.example.com", "legacy.example.com"}
    assert by_domain["modern.example.com"]["cve_id"] == "CVE-WP-1"
    assert by_domain["modern.example.com"]["needs_version_check"] is True
    assert by_domain["modern.example.com"]["evidence"]["needs_version_check"] is True
    assert by_domain["legacy.example.com"]["cve_id"] == "CVE-NGX-1"


@pytest.mark.asyncio
async def test_security_posture_auditor_smart_401_403_vs_json_200() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_many(
        [
            {
                "domain": "auth.api.example.com",
                "program_id": "p1",
                "status": "inspected",
                "http_status": 401,
                "scheme_used": "https",
                "headers": {
                    "content-type": "application/json",
                    "access-control-allow-origin": "*",
                    "access-control-allow-credentials": "true",
                },
                "body_excerpt": '{"error":"unauthorized"}',
            },
            {
                "domain": "public.api.example.com",
                "program_id": "p1",
                "status": "inspected",
                "http_status": 200,
                "scheme_used": "https",
                "headers": {"content-type": "application/json"},
                "body_excerpt": '{"ok":true}',
            },
        ]
    )

    res = await SecurityPostureAuditorAgent(
        db=db, settings=Settings(ENABLE_LOW_VALUE_HEADER_FINDINGS=True)
    ).execute({})
    assert res["status"] == "success"
    auth_findings = await db["findings"].find({"asset_domain": "auth.api.example.com"}).to_list(10)
    auth_types = {f["finding_type"] for f in auth_findings}
    assert auth_types == {"wildcard_cors", "missing_hsts", "missing_x_content_type_options"}
    cors = next(f for f in auth_findings if f["finding_type"] == "wildcard_cors")
    assert cors["severity"] == "high"

    pub_findings = await db["findings"].find({"asset_domain": "public.api.example.com"}).to_list(10)
    pub_types = {f["finding_type"] for f in pub_findings}
    assert pub_types == {"missing_hsts", "missing_x_content_type_options"}


@pytest.mark.asyncio
async def test_false_positive_killer_prioritizes_severity_before_fifo() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["findings"].insert_many(
        [
            {
                "asset_domain": "web.example.com",
                "dedup_key": "posture:missing_hsts",
                "finding_type": "missing_hsts",
                "title": "Old low header finding",
                "severity": "low",
                "evidence": {"http_status": 200},
                "status": "raw",
                "created_at": now - timedelta(minutes=10),
            },
            {
                "asset_domain": "api.example.com",
                "dedup_key": "posture:wildcard_cors",
                "finding_type": "wildcard_cors",
                "title": "Newer high CORS finding",
                "severity": "high",
                "evidence": {"http_status": 401, "allow_credentials": True},
                "status": "raw",
                "created_at": now,
            },
        ]
    )

    res = await FalsePositiveKillerAgent(
        db=db, settings=Settings(LLM_API_KEY="", MAX_FINDINGS_PER_TICK=1)
    ).execute({})
    assert res["details"]["findings_processed"] == 1
    cors = await db["findings"].find_one({"finding_type": "wildcard_cors"})
    hsts = await db["findings"].find_one({"finding_type": "missing_hsts"})
    assert cors["status"] == "triaged"
    assert cors["priority"] == "high"
    assert hsts["status"] == "raw"
