"""Unit tests for Squad 2 surface intel agents."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import pytest

from app.agents.archive_url_collector import ArchiveUrlCollectorAgent
from app.agents.change_detector import ChangeDetectorAgent
from app.agents.http_metadata_reader import HttpMetadataReaderAgent
from app.agents.tech_fingerprinter import (
    TechFingerprinterAgent,
    fingerprint_asset_metadata,
    fingerprint_details,
)
from app.config import Settings
from tests.fakes import FakeMongoDatabase


@pytest.mark.asyncio
async def test_http_metadata_reader_probes_max_5_falls_back_to_http_and_caps_100kb() -> None:
    db = FakeMongoDatabase()
    base_ts = datetime(2026, 1, 1, tzinfo=timezone.utc)
    await db["assets"].insert_many(
        [
            {
                "domain": f"s{i}.example.com",
                "status": "discovered",
                "discovered_at": base_ts + timedelta(minutes=i),
            }
            for i in range(6)
        ]
    )

    large_body = (
        "<html><head><title>  Big   App  </title>"
        '<meta name="generator" content="WordPress 6.5">'
        "</head><body>"
        + ("A" * 150000)
        + "</body></html>"
    )
    probed_urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        probed_urls.append(url)
        if url.startswith("https://s0.example.com"):
            return httpx.Response(
                200,
                headers={"Server": "nginx/1.25", "X-Powered-By": "Next.js"},
                text=large_body,
            )
        if url.startswith("https://s1.example.com"):
            raise httpx.ConnectError("TLS handshake failed", request=request)
        if url.startswith("http://s1.example.com"):
            return httpx.Response(
                403,
                headers={"Server": "cloudflare", "CF-RAY": "12345-DFW"},
                text="<html><head><title>Blocked</title></head></html>",
            )
        if "s2.example.com" in url:
            raise httpx.ReadTimeout("timed out", request=request)
        return httpx.Response(200, headers={"Server": "Apache"}, text="<title>OK</title>")

    settings = Settings(MAX_ASSETS_PER_TICK=5, HTTP_PROBE_TIMEOUT_SECONDS=8.0, MAX_PROBE_BYTES=102400, HTTP_ENFORCE_DNS_SAFETY=False)
    ctx: dict[str, Any] = {}
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        res = await HttpMetadataReaderAgent(db=db, settings=settings, http_client=client).execute(ctx)

    assert res["status"] == "success"
    assert res["details"]["assets_probed"] == 5
    assert res["details"]["assets_reachable"] == 4
    assert res["details"]["assets_failed"] == 1
    assert len(ctx["inspected_domains"]) == 5

    # 6th asset must remain discovered due to MAX_ASSETS_PER_TICK=5.
    s5 = (await db["assets"].find({"domain": "s5.example.com"}).to_list(1))[0]
    assert s5["status"] == "discovered"

    s0 = (await db["assets"].find({"domain": "s0.example.com"}).to_list(1))[0]
    assert s0["status"] == "inspected"
    assert s0["http_status"] == 200
    assert s0["title"] == "Big App"
    assert s0["headers"]["server"] == "nginx/1.25"
    assert s0["meta_tags"]["generator"] == "WordPress 6.5"
    assert len(s0["body_excerpt"].encode("utf-8")) <= 16384

    # s1 fell back from https to http on ConnectError and kept 403.
    s1 = (await db["assets"].find({"domain": "s1.example.com"}).to_list(1))[0]
    assert s1["http_status"] == 403
    assert s1["scheme_used"] == "http"

    # s2 timed out on both https and http, remains retryable.
    s2 = (await db["assets"].find({"domain": "s2.example.com"}).to_list(1))[0]
    assert s2["status"] == "retry_pending"
    assert s2["http_status"] is None


@pytest.mark.asyncio
async def test_tech_fingerprinter_detects_supported_technologies() -> None:
    assert fingerprint_asset_metadata(
        headers={"server": "nginx", "x-powered-by": "Express"},
        meta_tags={"generator": "Next.js 14"},
        body_excerpt='<div data-reactroot=""><script src="/_next/static/main.js"></script></div>',
    ) == ["Express", "Next.js", "Nginx", "React"]

    assert fingerprint_asset_metadata(
        headers={"server": "AmazonS3", "x-amz-request-id": "abc", "x-amz-cf-id": "xyz"},
        meta_tags={"generator": "WordPress 6.4"},
        body_excerpt='<link rel="stylesheet" href="/wp-content/themes/a/style.css">',
    ) == ["AWS CloudFront", "AWS S3", "WordPress"]

    assert fingerprint_asset_metadata(
        headers={"server": "Apache/2.4.58", "cf-ray": "9999"},
    ) == ["Apache", "Cloudflare"]

    db = FakeMongoDatabase()
    await db["assets"].insert_one(
        {
            "domain": "app.example.com",
            "status": "inspected",
            "headers": {"server": "cloudflare", "x-powered-by": "Express"},
            "meta_tags": {},
            "body_excerpt": "",
            "tech_fingerprinted_at": None,
        }
    )

    res = await TechFingerprinterAgent(db=db).execute({})
    assert res["status"] == "success"
    assert res["details"]["assets_fingerprinted"] == 1
    doc = (await db["assets"].find({"domain": "app.example.com"}).to_list(1))[0]
    assert doc["tech_stack"] == ["Cloudflare", "Express"]
    assert doc["fingerprint_status"] == "ok"
    assert doc["fingerprint_rules_version"] == "3"

    details = fingerprint_details({"server": "nginx/1.25.4", "cf-ray": "edge"})
    assert {item["name"] for item in details} == {"Cloudflare", "Nginx"}
    nginx = next(item for item in details if item["name"] == "Nginx")
    assert nginx["version"] == "1.25.4"
    assert nginx["category"] == "application"


@pytest.mark.asyncio
async def test_archive_url_collector_queries_up_to_2_and_parses_cdx() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["assets"].insert_many(
        [
            {"domain": "a.example.com", "status": "inspected", "inspected_at": now - timedelta(minutes=3), "archive_checked_at": None},
            {"domain": "b.example.com", "status": "inspected", "inspected_at": now - timedelta(minutes=2), "archive_checked_at": None},
            {"domain": "c.example.com", "status": "inspected", "inspected_at": now - timedelta(minutes=1), "archive_checked_at": None},
        ]
    )

    requested: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        requested.append(url)
        if "a.example.com" in url:
            return httpx.Response(
                200,
                json=[
                    ["original"],
                    ["https://a.example.com/admin"],
                    ["https://a.example.com/api/v1/users?active=1"],
                    ["https://a.example.com/admin"],  # duplicate should collapse
                ],
            )
        if "b.example.com" in url:
            return httpx.Response(200, json=[])
        return httpx.Response(500)

    settings = Settings(ARCHIVE_ASSETS_PER_TICK=2, WAYBACK_LIMIT=50, WAYBACK_TIMEOUT_SECONDS=10.0)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        res = await ArchiveUrlCollectorAgent(db=db, settings=settings, http_client=client).execute({})

    assert res["status"] == "success"
    assert res["details"]["assets_checked"] == 2
    assert len(requested) == 2
    assert all("limit=50" in u and "collapse=urlkey" in u for u in requested)

    a_doc = (await db["assets"].find({"domain": "a.example.com"}).to_list(1))[0]
    assert a_doc["archived_urls_count"] == 2
    assert a_doc["archived_sample_paths"] == ["/admin", "/api/v1/users?active=1"]
    assert a_doc["archive_status"] == "ok"

    c_doc = (await db["assets"].find({"domain": "c.example.com"}).to_list(1))[0]
    assert c_doc["archive_checked_at"] is None


@pytest.mark.asyncio
async def test_archive_url_collector_redacts_secrets_and_obeys_refresh_and_retry_schedule() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["assets"].insert_many(
        [
            {"domain": "fresh.example.com", "status": "inspected", "inspected_at": now, "archive_status": "ok", "archive_checked_at": now},
            {"domain": "retry-later.example.com", "status": "inspected", "inspected_at": now, "archive_next_retry_at": now + timedelta(hours=1)},
            {"domain": "archive.example.com", "status": "inspected", "inspected_at": now - timedelta(days=8)},
        ]
    )

    def handler(request: httpx.Request) -> httpx.Response:
        assert "archive.example.com" in str(request.url)
        return httpx.Response(200, json=[
            ["original"],
            ["https://archive.example.com/reset?token=super-secret&next=home"],
            ["ftp://archive.example.com/not-web"],
            ["https://unrelated.example.net/outside"],
        ])

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await ArchiveUrlCollectorAgent(
            db=db,
            settings=Settings(ARCHIVE_ASSETS_PER_TICK=3, WAYBACK_MAX_RETRIES=0),
            http_client=client,
        ).execute({})

    assert result["details"]["assets_checked"] == 1
    doc = (await db["assets"].find({"domain": "archive.example.com"}).to_list(1))[0]
    assert doc["archived_urls_count"] == 1
    assert doc["archived_sample_paths"] == ["/reset?token=%5Bredacted%5D&next=home"]
    assert doc["archive_lease_until"] is None


@pytest.mark.asyncio
async def test_change_detector_initializes_snapshot_and_flags_changes() -> None:
    db = FakeMongoDatabase()
    await db["assets"].insert_many(
        [
            {
                "domain": "new.example.com",
                "status": "inspected",
                "http_status": 200,
                "tech_stack": ["Nginx"],
            },
            {
                "domain": "unchanged.example.com",
                "status": "inspected",
                "http_status": 200,
                "tech_stack": ["Cloudflare"],
                "previous_snapshot": {"http_status": 200, "tech_stack": ["Cloudflare"]},
            },
            {
                "domain": "drifted.example.com",
                "status": "inspected",
                "http_status": 403,
                "tech_stack": ["Cloudflare", "Nginx"],
                "previous_snapshot": {"http_status": 200, "tech_stack": ["Nginx"]},
            },
        ]
    )

    res = await ChangeDetectorAgent(db=db).execute({})
    assert res["status"] == "success"
    assert res["details"]["assets_changed"] == 1
    assert res["details"]["changed_domains"] == ["drifted.example.com"]

    new_doc = (await db["assets"].find({"domain": "new.example.com"}).to_list(1))[0]
    assert new_doc["has_changes"] is False
    assert new_doc["previous_snapshot"]["http_status"] == 200

    unchanged = (await db["assets"].find({"domain": "unchanged.example.com"}).to_list(1))[0]
    assert unchanged["has_changes"] is False

    drifted = (await db["assets"].find({"domain": "drifted.example.com"}).to_list(1))[0]
    assert drifted["has_changes"] is True
    assert len(drifted["changes_detected"]) == 2
    assert drifted["previous_snapshot"]["http_status"] == 403
    assert drifted["previous_snapshot"]["tech_stack"] == ["cloudflare", "nginx"]


@pytest.mark.asyncio
async def test_change_detector_tracks_structured_drift_and_debounces_when_configured() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["assets"].insert_one(
        {
            "domain": "app.example.com", "status": "inspected", "http_status": 200,
            "title": "New portal", "final_url": "https://app.example.com/login?token=hidden",
            "headers": {"strict-transport-security": "max-age=1"}, "tech_stack": ["Nginx"],
            "previous_snapshot": {"http_status": 200, "title": "Old portal", "final_url": "https://app.example.com/", "tech_stack": ["nginx"], "security_headers": {}},
            "inspected_at": now,
        }
    )
    settings = Settings(CHANGE_CONFIRMATIONS=2, CHANGE_CHECK_INTERVAL_MINUTES=1)
    first = await ChangeDetectorAgent(db=db, settings=settings).execute({"inspected_domains": ["app.example.com"]})
    assert first["details"]["changes_pending_confirmation"] == 1
    interim = (await db["assets"].find({"domain": "app.example.com"}).to_list(1))[0]
    assert interim["has_changes"] is False
    assert interim["previous_snapshot"]["title"] == "Old portal"

    second = await ChangeDetectorAgent(db=db, settings=settings).execute({"inspected_domains": ["app.example.com"]})
    assert second["details"]["assets_changed"] == 1
    updated = (await db["assets"].find({"domain": "app.example.com"}).to_list(1))[0]
    assert updated["has_changes"] is True
    assert {event["field"] for event in updated["change_events"]} >= {"title", "final_url", "security_headers"}
    assert updated["previous_snapshot"]["final_url"] == "https://app.example.com/login"
    assert len(updated["change_history"]) == 1


def test_tech_fingerprinter_extracts_versions_and_avoids_header_bleed() -> None:
    # Regression test: X-Powered-By: Next.js + Content-Length: 64 must NOT produce version="64".
    next_details = fingerprint_details(
        headers={"x-powered-by": "Next.js", "content-length": "64", "x-served-by": "cache-nyc1", "x-timer": "S1"},
        body_excerpt='<script>self.__next_f.push([1,"a"])</script><img src="https://images.ctfassets.net/hero.png">',
    )
    by_name = {item["name"]: item for item in next_details}
    assert {"Fastly", "Next.js", "Contentful"} <= set(by_name.keys())
    assert by_name["Next.js"]["version"] is None
    assert by_name["Fastly"]["category"] == "edge"

    # Script URL ?ver= and <meta name="generator"> extraction from body HTML & meta_tags.
    wp_details = fingerprint_details(
        headers={"server": "openresty/1.25.3.1"},
        meta_tags={},
        body_excerpt=(
            '<meta name="generator" content="WordPress 6.4.3">'
            '<script src="/wp-includes/js/jquery/jquery.min.js?ver=3.7.1"></script>'
        ),
    )
    wp_by_name = {item["name"]: item for item in wp_details}
    assert wp_by_name["OpenResty"]["version"] == "1.25.3.1"
    assert wp_by_name["WordPress"]["version"] == "6.4.3"
    assert wp_by_name["jQuery"]["version"] == "3.7.1"
    assert Settings(_env_file=None).MAX_ASSETS_PER_TICK == 10
