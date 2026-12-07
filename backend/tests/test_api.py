"""End-to-end API tests for FastAPI endpoints, agent toggles, and Squad 1 -> 2 -> 3 -> 4."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app.config import Settings
from app.db import ensure_indexes
from app.main import app, get_runtime_settings
from tests.fakes import FakeMongoDatabase


def _build_full_pipeline_mock(h1_payload: list[dict]) -> httpx.MockTransport:
    def mock_http(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "hackerone_data.json" in url:
            return httpx.Response(200, content=json.dumps(h1_payload).encode())
        if "bugcrowd_data.json" in url:
            return httpx.Response(200, content=b"[]")
        if "api.hackertarget.com" in url:
            return httpx.Response(
                200,
                text="api.acme.test,203.0.113.5\nblocked.acme.test,203.0.113.6",
            )
        if "crt.sh" in url:
            return httpx.Response(200, json=[])
        if url.startswith("https://api.acme.test"):
            return httpx.Response(
                200,
                headers={"Server": "nginx", "X-Powered-By": "Next.js"},
                text="<html><head><title>Acme API</title></head><body>ok</body></html>",
            )
        if "web.archive.org/cdx" in url:
            return httpx.Response(200, json=[["original"], ["https://api.acme.test/v1/health"]])
        if "api.github.com/advisories" in url:
            return httpx.Response(
                200,
                json=[
                    {
                        "ghsa_id": "GHSA-1111-2222-3333",
                        "cve_id": "CVE-2026-9999",
                        "severity": "high",
                        "summary": "Next.js high issue",
                        "published_at": "2026-12-01T00:00:00Z",
                        "vulnerabilities": [{"package": {"ecosystem": "npm", "name": "next"}}],
                    }
                ],
            )
        return httpx.Response(404)

    return httpx.MockTransport(mock_http)


@pytest.mark.asyncio
async def test_api_health_tick_auth_and_overview() -> None:
    db = FakeMongoDatabase()
    await ensure_indexes(db)

    h1_payload = [
        {
            "handle": "acme",
            "name": "Acme Corp",
            "url": "https://hackerone.com/acme",
            "offers_bounties": True,
            "targets": {
                "in_scope": [{"asset_identifier": "*.acme.test", "asset_type": "WILDCARD"}],
                "out_of_scope": [{"asset_identifier": "blocked.acme.test", "asset_type": "URL"}],
            },
        }
    ]

    test_settings = Settings(
        CRON_SECRET="super-secret-token",
        ADMIN_USERNAME="admin",
        ADMIN_PASSWORD="admin-password",
        CRT_SH_RATE_LIMIT_SECONDS=0.0,
        HTTP_ENFORCE_DNS_SAFETY=False,
        ENABLE_LOW_VALUE_HEADER_FINDINGS=True,
        LLM_API_KEY="",
        TELEGRAM_BOT_TOKEN="",
        TELEGRAM_CHAT_ID="",
    )
    app.dependency_overrides[get_runtime_settings] = lambda: test_settings
    app.state.db = db
    app.state.tick_lock = asyncio.Lock()

    try:
        async with httpx.AsyncClient(transport=_build_full_pipeline_mock(h1_payload)) as outbound:
            app.state.http_client = outbound

            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://testserver",
            ) as api_client:
                health_resp = await api_client.get("/api/health")
                assert health_resp.status_code == 200
                assert health_resp.json() == {"status": "ok", "db": "connected"}

                head_resp = await api_client.head("/api/health")
                assert head_resp.status_code == 200
                assert head_resp.content == b""

                unauth_resp = await api_client.post("/api/tick")
                assert unauth_resp.status_code == 401

                wrong_resp = await api_client.post(
                    "/api/tick",
                    headers={"X-Cron-Secret": "wrong-secret"},
                )
                assert wrong_resp.status_code == 401

                tick_resp = await api_client.post(
                    "/api/tick",
                    headers={"X-Cron-Secret": "super-secret-token"},
                )
                assert tick_resp.status_code == 200
                tick_json = tick_resp.json()
                assert tick_json["status"] == "ok"
                assert tick_json["squads"] == ["squad_1", "squad_2", "squad_3", "squad_4"]
                assert tick_json["total_agents"] == 16
                assert len(tick_json["agents"]) == 16
                assert tick_json["agents"]["report_formatter"]["details"]["reports_inserted"] == 5
                assert tick_json["agents"]["telegram_dispatcher"]["details"]["skipped"] is True

                login_resp = await api_client.post(
                    "/api/auth/login",
                    json={"username": "admin", "password": "admin-password"},
                )
                assert login_resp.status_code == 200
                bearer_headers = {"Authorization": f"Bearer {login_resp.json()['access_token']}"}

                overview_resp = await api_client.get("/api/overview", headers=bearer_headers)
                assert overview_resp.status_code == 200
                overview = overview_resp.json()
                assert overview["programs_count"] == 1
                assert overview["total_assets"] == 1
                assert overview["new_assets"] == 1
                assert overview["in_scope_domains_count"] == 1
                assert overview["cves_count"] == 1
                assert overview["raw_findings_count"] == 0
                assert overview["triaged_findings_count"] == 5
                assert overview["reports_count"] == 5
                assert overview["active_agents_count"] == 16
                assert overview["total_agents_count"] == 16
                assert len(overview["agent_logs"]) == 16
                assert all("id" in entry and "_id" not in entry for entry in overview["agent_logs"])
    finally:
        app.dependency_overrides.clear()
        app.state.db = None
        app.state.http_client = None


@pytest.mark.asyncio
async def test_api_dashboard_programs_reports_findings_and_agent_toggles() -> None:
    db = FakeMongoDatabase()
    base_ts = datetime(2026, 2, 1, tzinfo=timezone.utc)

    await db["programs"].insert_one(
        {
            "program_id": "hackerone:acme",
            "platform": "hackerone",
            "handle": "acme",
            "name": "Acme",
            "url": "https://hackerone.com/acme",
            "offers_bounties": True,
            "in_scope_raw": [{"asset_identifier": "*.acme.test"}],
            "out_of_scope_raw": [],
            "in_scope_domains": ["acme.test"],
            "out_of_scope_patterns": [],
            "updated_at": base_ts,
        }
    )
    await db["scope_domains"].insert_one(
        {"domain": "acme.test", "program_id": "hackerone:acme"}
    )
    await db["assets"].insert_many(
        [
            {
                "domain": f"a{i}.example.com",
                "status": "inspected",
                "body_excerpt": "<html>secret-internal-snippet</html>",
                "discovered_at": base_ts + timedelta(minutes=i),
            }
            for i in range(3)
        ]
    )
    await db["findings"].insert_many(
        [
            {
                "asset_domain": "a0.example.com",
                "dedup_key": "posture:missing_hsts",
                "finding_type": "missing_hsts",
                "status": "raw",
                "created_at": base_ts,
            },
            {
                "asset_domain": "a1.example.com",
                "dedup_key": "cve:CVE-2026-1",
                "finding_type": "cve_match",
                "status": "triaged",
                "created_at": base_ts + timedelta(minutes=1),
            },
        ]
    )
    await db["reports"].insert_one(
        {
            "finding_id": "findings_2",
            "asset_domain": "a1.example.com",
            "program_id": "hackerone:acme",
            "title": "Next.js CVE",
            "severity": "high",
            "cvss_score": 8.7,
            "priority": "high",
            "remediation": "Upgrade Next.js",
            "markdown_report": "# Next.js CVE\n\n## Summary\nDetails",
            "status": "draft",
            "alerted_at": None,
            "created_at": base_ts,
        }
    )

    test_settings = Settings(
        CRON_SECRET="secret-xyz",
        ADMIN_USERNAME="admin",
        ADMIN_PASSWORD="secret-password",
        CRT_SH_RATE_LIMIT_SECONDS=0.0,
    )
    app.dependency_overrides[get_runtime_settings] = lambda: test_settings
    app.state.db = db
    app.state.tick_lock = asyncio.Lock()

    try:
        async with httpx.AsyncClient(
            transport=_build_full_pipeline_mock([]),
        ) as outbound:
            app.state.http_client = outbound

            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://testserver",
            ) as api_client:
                login_resp = await api_client.post(
                    "/api/auth/login",
                    json={"username": "admin", "password": "secret-password"},
                )
                assert login_resp.status_code == 200
                bearer_headers = {"Authorization": f"Bearer {login_resp.json()['access_token']}"}

                # CORS headers
                cors_resp = await api_client.get(
                    "/api/programs",
                    headers={
                        "Origin": "https://dashboard.example.com",
                        **bearer_headers,
                    },
                )
                assert cors_resp.status_code == 200
                assert cors_resp.headers.get("access-control-allow-origin") == "*"

                # Programs endpoint
                programs_data = cors_resp.json()
                assert programs_data["total"] == 1
                assert programs_data["items"][0]["domain_count"] == 1
                assert "in_scope_raw" not in programs_data["items"][0]

                # Assets pagination
                assets_p1 = await api_client.get(
                    "/api/assets?page=1&limit=2",
                    headers=bearer_headers,
                )
                assert assets_p1.status_code == 200
                assert assets_p1.json()["total"] == 3
                assert [item["domain"] for item in assets_p1.json()["items"]] == [
                    "a2.example.com",
                    "a1.example.com",
                ]
                assert all("body_excerpt" not in item for item in assets_p1.json()["items"])

                # Findings filter + PATCH status
                triaged_resp = await api_client.get(
                    "/api/findings?status=triaged",
                    headers=bearer_headers,
                )
                assert triaged_resp.status_code == 200
                finding_id = triaged_resp.json()["items"][0]["id"]

                unauth_patch = await api_client.patch(
                    f"/api/findings/{finding_id}",
                    json={"status": "verified"},
                )
                assert unauth_patch.status_code == 401

                patch_finding = await api_client.patch(
                    f"/api/findings/{finding_id}",
                    headers=bearer_headers,
                    json={"status": "verified"},
                )
                assert patch_finding.status_code == 200
                assert patch_finding.json()["status"] == "verified"

                # Reports list, detail, and PATCH status
                reports_list = await api_client.get(
                    "/api/reports?status=draft",
                    headers=bearer_headers,
                )
                assert reports_list.status_code == 200
                assert reports_list.json()["total"] == 1
                rep_id = reports_list.json()["items"][0]["id"]

                rep_detail = await api_client.get(
                    f"/api/reports/{rep_id}",
                    headers=bearer_headers,
                )
                assert rep_detail.status_code == 200
                assert "## Summary" in rep_detail.json()["markdown_report"]

                patch_rep = await api_client.patch(
                    f"/api/reports/{rep_id}",
                    headers=bearer_headers,
                    json={"status": "submitted"},
                )
                assert patch_rep.status_code == 200
                assert patch_rep.json()["status"] == "submitted"

                # Agents listing & toggle -> tick skips disabled agent
                agents_resp = await api_client.get("/api/agents", headers=bearer_headers)
                assert agents_resp.status_code == 200
                assert agents_resp.json()["total_agents"] == 16
                assert agents_resp.json()["active_agents"] == 16

                disable_resp = await api_client.patch(
                    "/api/agents/archive_url_collector",
                    headers=bearer_headers,
                    json={"enabled": False},
                )
                assert disable_resp.status_code == 200
                assert disable_resp.json()["enabled"] is False
                assert "archive_url_collector" in disable_resp.json()["disabled_agents"]

                tick_resp = await api_client.post(
                    "/api/tick",
                    headers=bearer_headers,
                )
                assert tick_resp.status_code == 200
                assert tick_resp.json()["agents"]["archive_url_collector"]["status"] == "skipped"

                agents_after = await api_client.get("/api/agents", headers=bearer_headers)
                assert agents_after.json()["active_agents"] == 15
                sq2 = {a["name"]: a for a in agents_after.json()["squads"]["squad_2"]}
                assert sq2["archive_url_collector"]["enabled"] is False
                assert sq2["archive_url_collector"]["last_status"] == "skipped"

                # Re-enable agent
                enable_resp = await api_client.patch(
                    "/api/agents/archive_url_collector",
                    headers=bearer_headers,
                    json={"enabled": True},
                )
                assert enable_resp.status_code == 200
                assert enable_resp.json()["disabled_agents"] == []

                # Unknown agent -> 404
                unknown_agent = await api_client.patch(
                    "/api/agents/nonexistent_agent",
                    headers=bearer_headers,
                    json={"enabled": False},
                )
                assert unknown_agent.status_code == 404
    finally:
        app.dependency_overrides.clear()
        app.state.db = None
        app.state.http_client = None


@pytest.mark.asyncio
async def test_api_health_returns_503_when_db_down() -> None:
    db = FakeMongoDatabase(ping_ok=False)
    app.state.db = db
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as api_client:
            resp = await api_client.get("/api/health")
            assert resp.status_code == 503
            assert resp.json()["db"] == "disconnected"

            head_resp = await api_client.head("/api/health")
            assert head_resp.status_code == 503
            assert head_resp.content == b""
    finally:
        app.state.db = None
