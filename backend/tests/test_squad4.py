"""Unit tests for Squad 4 reporting, scoring, remediation, and Telegram dispatch agents."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import pytest

from app.agents.remediation_advisor import RemediationAdvisorAgent
from app.agents.report_formatter import ReportFormatterAgent
from app.agents.severity_estimator import SeverityEstimatorAgent, estimate_cvss
from app.agents.telegram_dispatcher import TelegramDispatcherAgent
from app.config import Settings
from tests.fakes import FakeMongoDatabase


@pytest.mark.asyncio
async def test_severity_estimator_scores_triaged_findings_with_contextual_boosts() -> None:
    cve_score, cve_sev, cve_prio, _ = estimate_cvss(
        {
            "finding_type": "cve_match",
            "severity": "high",
            "asset_domain": "api.staging.example.com",
            "evidence": {},
        }
    )
    assert cve_score == 8.7  # 7.5 base + 0.5 CVE + 0.7 api/staging boost
    assert cve_sev == "high"
    assert cve_prio == "high"

    cors_score, cors_sev, _, _ = estimate_cvss(
        {
            "finding_type": "wildcard_cors",
            "severity": "medium",
            "asset_domain": "dev.example.com",
            "evidence": {"allow_credentials": True},
        }
    )
    assert cors_score == 7.7  # 6.5 base + 0.5 CORS + 0.7 dev boost
    assert cors_sev == "high"

    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["findings"].insert_many(
        [
            {
                "asset_domain": "admin.example.com",
                "dedup_key": "posture:missing_csp",
                "finding_type": "missing_csp",
                "severity": "low",
                "status": "triaged",
                "created_at": now,
            },
            {
                "asset_domain": "static.example.com",
                "dedup_key": "posture:missing_hsts",
                "finding_type": "missing_hsts",
                "severity": "low",
                "status": "raw",  # must not be scored
                "created_at": now + timedelta(seconds=1),
            },
        ]
    )

    res = await SeverityEstimatorAgent(db=db).execute({})
    assert res["status"] == "success"
    assert res["details"]["findings_scored"] == 1

    scored = await db["findings"].find_one({"asset_domain": "admin.example.com"})
    assert scored["cvss_score"] == 4.2  # 3.5 + 0.7 admin boost
    assert scored["severity"] == "medium"
    assert scored["priority"] == "medium"

    unscored = await db["findings"].find_one({"asset_domain": "static.example.com"})
    assert unscored.get("cvss_score") is None


@pytest.mark.asyncio
async def test_remediation_advisor_deterministic_and_groq_modes() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["findings"].insert_many(
        [
            {
                "asset_domain": "api.example.com",
                "dedup_key": "posture:wildcard_cors",
                "finding_type": "wildcard_cors",
                "title": "Wildcard CORS",
                "severity": "medium",
                "cvss_score": 5.5,
                "status": "triaged",
                "evidence": {"allow_credentials": False},
                "created_at": now,
            },
            {
                "asset_domain": "web.example.com",
                "dedup_key": "cve:CVE-2026-1001",
                "finding_type": "cve_match",
                "cve_id": "CVE-2026-1001",
                "title": "Next.js CVE",
                "severity": "high",
                "cvss_score": 8.0,
                "status": "triaged",
                "evidence": {"matched_tech": "Next.js"},
                "created_at": now + timedelta(seconds=1),
            },
        ]
    )

    # 1. Deterministic mode for first finding (MAX_REPORTS_PER_TICK=1)
    det_settings = Settings(LLM_API_KEY="", MAX_REPORTS_PER_TICK=1)
    res_det = await RemediationAdvisorAgent(db=db, settings=det_settings).execute({})
    assert res_det["status"] == "success"
    assert res_det["details"]["findings_remediated"] == 1
    assert res_det["details"]["mode"] == "deterministic"

    f1 = await db["findings"].find_one({"asset_domain": "api.example.com"})
    assert "Access-Control-Allow-Origin" in f1["remediation"]

    # 2. Groq mode for second finding
    groq_calls: list[dict[str, Any]] = []

    def groq_handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://api.groq.com/openai/v1/chat/completions"
        groq_calls.append(json.loads(request.content.decode()))
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "1. Upgrade Next.js to >= 15.1.2."}}]},
        )

    llm_settings = Settings(LLM_API_KEY="groq-secret", MAX_REPORTS_PER_TICK=5)
    async with httpx.AsyncClient(transport=httpx.MockTransport(groq_handler)) as client:
        res_llm = await RemediationAdvisorAgent(
            db=db,
            settings=llm_settings,
            http_client=client,
        ).execute({})

    assert res_llm["status"] == "success"
    assert res_llm["details"]["mode"] == "groq"
    assert len(groq_calls) == 1
    assert groq_calls[0]["model"] == "openai/gpt-oss-20b"
    assert groq_calls[0]["reasoning_effort"] == "low"
    assert groq_calls[0]["reasoning_format"] == "hidden"
    f2 = await db["findings"].find_one({"asset_domain": "web.example.com"})
    assert "Upgrade Next.js" in f2["remediation"]


@pytest.mark.asyncio
async def test_report_formatter_generates_markdown_and_deduplicates_by_finding_id() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["findings"].insert_one(
        {
            "asset_domain": "api.example.com",
            "program_id": "hackerone:ex",
            "dedup_key": "cve:CVE-2026-1001",
            "finding_type": "cve_match",
            "title": "Potential CVE-2026-1001 exposure (Next.js)",
            "severity": "high",
            "cvss_score": 8.7,
            "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
            "priority": "high",
            "llm_reasoning": "Next.js detected in production headers.",
            "remediation": "1. Upgrade Next.js to patched release.",
            "evidence": {"matched_tech": "Next.js"},
            "status": "triaged",
            "created_at": now,
        }
    )

    res1 = await ReportFormatterAgent(db=db).execute({})
    assert res1["status"] == "success"
    assert res1["details"]["reports_inserted"] == 1

    reports = await db["reports"].find({}).to_list(length=10)
    assert len(reports) == 1
    rep = reports[0]
    assert rep["status"] == "draft"
    assert rep["alerted_at"] is None
    for section in (
        "## Summary",
        "## Affected Asset",
        "## Evidence",
        "## Impact / Severity",
        "## Manual Verification Checklist",
        "## Remediation",
    ):
        assert section in rep["markdown_report"]

    # Simulate operator marking report reviewed and re-running ReportFormatterAgent directly.
    await db["reports"].update_one({"finding_id": rep["finding_id"]}, {"$set": {"status": "reviewed"}})
    await db["findings"].update_one({"_id": rep["finding_id"]}, {"$set": {"report_generated_at": None}})

    res2 = await ReportFormatterAgent(db=db).execute({})
    assert res2["details"]["reports_inserted"] == 0
    assert await db["reports"].count_documents({}) == 1
    rep_after = await db["reports"].find_one({"finding_id": rep["finding_id"]})
    assert rep_after["status"] == "reviewed"


@pytest.mark.asyncio
async def test_telegram_dispatcher_skips_when_unconfigured_and_filters_by_min_severity() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["reports"].insert_many(
        [
            {
                "finding_id": "f-low",
                "asset_domain": "static.example.com",
                "program_id": "hackerone:ex",
                "title": "Missing HSTS",
                "severity": "low",
                "cvss_score": 3.1,
                "priority": "low",
                "status": "draft",
                "alerted_at": None,
                "created_at": now,
            },
            {
                "finding_id": "f-high",
                "asset_domain": "api.example.com",
                "program_id": "hackerone:ex",
                "title": "Next.js CVE",
                "severity": "high",
                "cvss_score": 8.7,
                "priority": "high",
                "status": "draft",
                "alerted_at": None,
                "created_at": now + timedelta(seconds=1),
            },
        ]
    )

    # 1. Unconfigured -> skipped without failing or stamping alerted_at.
    unconf = await TelegramDispatcherAgent(
        db=db,
        settings=Settings(TELEGRAM_BOT_TOKEN="", TELEGRAM_CHAT_ID=""),
    ).execute({})
    assert unconf["status"] == "success"
    assert unconf["details"]["skipped"] is True
    assert unconf["details"]["alerts_sent"] == 0
    assert (await db["reports"].find_one({"finding_id": "f-high"}))["alerted_at"] is None

    # 2. Configured with TELEGRAM_MIN_SEVERITY=medium -> sends only f-high and stamps alerted_at.
    sent_payloads: list[dict[str, Any]] = []

    def tg_handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://api.telegram.org/botbot-token-123/sendMessage"
        sent_payloads.append(request.read())
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 42}})

    tg_settings = Settings(
        TELEGRAM_BOT_TOKEN="bot-token-123",
        TELEGRAM_CHAT_ID="-100999",
        TELEGRAM_MIN_SEVERITY="medium",
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(tg_handler)) as client:
        dispatched = await TelegramDispatcherAgent(
            db=db,
            settings=tg_settings,
            http_client=client,
        ).execute({})

    assert dispatched["status"] == "success"
    assert dispatched["details"]["skipped"] is False
    assert dispatched["details"]["alerts_sent"] == 1
    assert len(sent_payloads) == 1

    low_rep = await db["reports"].find_one({"finding_id": "f-low"})
    high_rep = await db["reports"].find_one({"finding_id": "f-high"})
    assert low_rep["alerted_at"] is None
    assert high_rep["alerted_at"] is not None
