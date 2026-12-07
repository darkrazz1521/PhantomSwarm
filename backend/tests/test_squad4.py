"""Unit tests for Squad 4 reporting, scoring, remediation, and Telegram dispatch agents."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import pytest

from app.agents.remediation_advisor import (
    RemediationAdvisorAgent,
    _safe_remediation_context,
    deterministic_remediation,
)
from app.agents.report_formatter import ReportFormatterAgent, build_markdown_report
from app.agents.severity_estimator import (
    SeverityEstimatorAgent,
    estimate_cvss,
    estimate_cvss_details,
)
from app.agents.telegram_dispatcher import TelegramDispatcherAgent, format_telegram_alert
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


def test_severity_estimator_preserves_source_cvss_and_caps_unconfirmed_cves() -> None:
    confirmed = estimate_cvss_details(
        {"finding_type": "cve_match", "severity": "high", "asset_domain": "api.example.com", "evidence": {"cve_cvss_score": 9.8, "cve_cvss_vector": "CVSS:3.1/AV:N"}}
    )
    assert confirmed[:4] == (9.8, "critical", "high", "CVSS:3.1/AV:N")
    assert confirmed[4:] == ("source_advisory_cvss", "confirmed")

    unconfirmed = estimate_cvss_details(
        {"finding_type": "cve_match", "severity": "critical", "evidence": {"cve_cvss_score": 9.8, "requires_manual_version_validation": True}},
        unconfirmed_cve_cap=6.4,
    )
    assert unconfirmed[0] == 6.4
    assert unconfirmed[1:3] == ("medium", "medium")
    assert unconfirmed[-1] == "unconfirmed_version"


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

    # 1. Severity-first ordering runs high (web.example.com) before older medium (api.example.com).
    det_settings = Settings(LLM_API_KEY="", MAX_REMEDIATION_FINDINGS_PER_TICK=1)
    res_det = await RemediationAdvisorAgent(db=db, settings=det_settings).execute({})
    assert res_det["status"] == "success"
    assert res_det["details"]["findings_remediated"] == 1
    assert res_det["details"]["mode"] == "deterministic"

    f1 = await db["findings"].find_one({"asset_domain": "web.example.com"})
    assert "Upgrade Next.js" in f1["remediation"]

    # 2. Groq mode remediates remaining medium finding (api.example.com)
    groq_calls: list[dict[str, Any]] = []

    def groq_handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://api.groq.com/openai/v1/chat/completions"
        groq_calls.append(json.loads(request.content.decode()))
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "1. Restrict CORS origin allowlist."}}]},
        )

    llm_settings = Settings(LLM_API_KEY="groq-secret", MAX_REMEDIATION_FINDINGS_PER_TICK=5)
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
    f2 = await db["findings"].find_one({"asset_domain": "api.example.com"})
    assert "Restrict CORS" in f2["remediation"]


def test_remediation_advisor_redacts_prompt_context_and_handles_new_posture_type() -> None:
    safe = _safe_remediation_context(
        {"Authorization": "Bearer never-send", "detail": "token=hidden", "nested": {"set-cookie": "secret", "ok": "value"}},
        100,
    )
    assert "Authorization" not in safe
    assert safe["detail"] == "[REDACTED]"
    assert "set-cookie" not in safe["nested"]
    advice = deterministic_remediation({"finding_type": "missing_x_content_type_options"})
    assert "nosniff" in advice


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


def test_report_formatter_sanitizes_markdown_and_labels_unconfirmed_scores() -> None:
    markdown = build_markdown_report(
        {
            "title": "Injected\n# heading", "asset_domain": "api.example.com", "program_id": "test",
            "finding_type": "cve_match", "severity": "high", "cvss_score": 6.4,
            "score_method": "source_advisory_cvss", "score_confidence": "unconfirmed_version",
            "llm_reasoning": "token=never-share", "remediation": "1. Verify first.",
            "evidence": {"authorization": "secret", "note": "```unsafe```", "token": "hidden"},
        }
    )
    assert "\n# heading" not in markdown
    assert "Source advisory CVSS v3.1 score" in markdown
    assert "Pre-submission gate" in markdown
    assert "authorization" not in markdown.lower()
    assert "unsafe```" not in markdown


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


def test_telegram_alert_formatting_escapes_html_and_limits_size() -> None:
    message = format_telegram_alert(
        {"severity": "high", "title": "<b>unsafe</b>\nnext", "asset_domain": "a.example.com", "program_id": "p", "priority": "high"},
        max_chars=256,
    )
    assert "&lt;b&gt;unsafe&lt;/b&gt; next" in message
    assert len(message) <= 256


@pytest.mark.asyncio
async def test_squad4_pipeline_prioritizes_high_over_older_low_findings() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["findings"].insert_many(
        [
            {
                "asset_domain": "old.example.com",
                "program_id": "p1",
                "dedup_key": "posture:missing_hsts",
                "finding_type": "missing_hsts",
                "title": "Old Low HSTS",
                "severity": "low",
                "status": "triaged",
                "cvss_score": None,
                "remediation": None,
                "report_generated_at": None,
                "evidence": {},
                "created_at": now - timedelta(hours=1),
            },
            {
                "asset_domain": "api.example.com",
                "program_id": "p1",
                "dedup_key": "posture:wildcard_cors",
                "finding_type": "wildcard_cors",
                "title": "New High Wildcard CORS",
                "severity": "high",
                "status": "triaged",
                "cvss_score": None,
                "remediation": None,
                "report_generated_at": None,
                "evidence": {"allow_credentials": True},
                "created_at": now,
            },
        ]
    )

    cap_one = Settings(
        LLM_API_KEY="",
        MAX_SEVERITY_FINDINGS_PER_TICK=1,
        MAX_REMEDIATION_FINDINGS_PER_TICK=1,
        MAX_REPORTS_PER_TICK=1,
    )
    await SeverityEstimatorAgent(db=db, settings=cap_one).execute({})
    await RemediationAdvisorAgent(db=db, settings=cap_one).execute({})
    await ReportFormatterAgent(db=db, settings=cap_one).execute({})

    high_finding = await db["findings"].find_one({"finding_type": "wildcard_cors"})
    low_finding = await db["findings"].find_one({"finding_type": "missing_hsts"})
    assert high_finding["cvss_score"] is not None
    assert high_finding["remediation"] is not None
    assert high_finding["report_generated_at"] is not None
    assert low_finding["cvss_score"] is None
    assert low_finding["report_generated_at"] is None

    # Verify needs_version_check cap of 6.4 applies in severity estimator.
    capped_score, _, _, _, _, conf = estimate_cvss_details(
        {
            "finding_type": "cve_match",
            "severity": "critical",
            "needs_version_check": True,
            "evidence": {"cve_cvss_score": 9.8, "needs_version_check": True},
        }
    )
    assert capped_score == 6.4
    assert conf == "unconfirmed_version"
