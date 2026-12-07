"""Unit tests for Squad 3 advisory correlation, posture audit, and triage agents."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import pytest

from app.agents.cve_feed_watcher import CveFeedWatcherAgent
from app.agents.false_positive_killer import FalsePositiveKillerAgent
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

    agent = TechCveMatcherAgent(db=db)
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

    agent = SecurityPostureAuditorAgent(db=db)
    res1 = await agent.execute({})
    assert res1["status"] == "success"
    # Expect: missing_hsts, missing_x_frame_options (with csp_has_frame_ancestors=True), wildcard_cors
    assert res1["details"]["findings_created"] == 3

    res2 = await agent.execute({})
    assert res2["details"]["findings_created"] == 0
    assert res2["details"]["duplicates_skipped"] == 3

    findings = await db["findings"].find({}).to_list(10)
    by_type = {f["finding_type"]: f for f in findings}
    assert set(by_type.keys()) == {"missing_hsts", "missing_x_frame_options", "wildcard_cors"}
    assert by_type["missing_x_frame_options"]["evidence"]["csp_has_frame_ancestors"] is True
    assert by_type["wildcard_cors"]["evidence"]["allow_credentials"] is True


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
