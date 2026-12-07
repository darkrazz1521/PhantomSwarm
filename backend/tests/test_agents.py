"""Unit tests for BaseAgent and Squad 1 passive OSINT agents."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import pytest

from app.agents.asset_deduplicator import AssetDeduplicatorAgent
from app.agents.base import BaseAgent
from app.agents.program_watcher import ProgramWatcherAgent
from app.agents.scope_parser import ScopeParserAgent
from app.agents.subdomain_collector import SubdomainCollectorAgent
from app.config import Settings
from tests.fakes import FakeMongoDatabase


class _SuccessAgent(BaseAgent):
    name = "dummy_ok"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        return {"count": 3, "summary": "done ok"}


class _FailingAgent(BaseAgent):
    name = "dummy_fail"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        raise ValueError("boom")


@pytest.mark.asyncio
async def test_base_agent_wraps_run_and_logs_success_and_error() -> None:
    db = FakeMongoDatabase()

    ok_res = await _SuccessAgent(db=db).execute({})
    assert ok_res["status"] == "success"
    assert ok_res["duration_ms"] >= 0
    assert ok_res["error"] is None

    fail_res = await _FailingAgent(db=db).execute({})
    assert fail_res["status"] == "error"
    assert "ValueError: boom" in (fail_res["error"] or "")

    logs = await db["agent_logs"].find({}).to_list(length=10)
    assert len(logs) == 2
    assert logs[0]["agent"] == "dummy_ok"
    assert logs[1]["agent"] == "dummy_fail"
    assert logs[1]["status"] == "error"


@pytest.mark.asyncio
async def test_program_watcher_upserts_up_to_10_and_rotates_unseen() -> None:
    db = FakeMongoDatabase()
    h1_feed = [
        {
            "handle": f"h1-prog-{i}",
            "name": f"H1 Program {i}",
            "url": f"https://hackerone.com/h1-prog-{i}",
            "offers_bounties": True,
            "targets": {
                "in_scope": [{"asset_identifier": f"*.h1{i}.example.com", "asset_type": "WILDCARD"}],
                "out_of_scope": [],
            },
        }
        for i in range(8)
    ]
    bc_feed = [
        {
            "name": f"BC Program {i}",
            "url": f"https://bugcrowd.com/bc-prog-{i}",
            "max_payout": 5000,
            "targets": {
                "in_scope": [{"target": f"*.bc{i}.example.org", "type": "website"}],
                "out_of_scope": [],
            },
        }
        for i in range(8)
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        if "hackerone_data.json" in str(request.url):
            return httpx.Response(200, content=json.dumps(h1_feed).encode())
        if "bugcrowd_data.json" in str(request.url):
            return httpx.Response(200, content=json.dumps(bc_feed).encode())
        return httpx.Response(404)

    settings = Settings(PROGRAMS_PER_TICK=10)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        agent = ProgramWatcherAgent(db=db, settings=settings, http_client=client)
        tick1 = await agent.execute({})
        assert tick1["status"] == "success"
        assert tick1["details"]["programs_selected"] == 10
        assert await db["programs"].count_documents({}) == 10

        # Second tick should pick the remaining 6 unseen programs + 4 oldest refreshed = 10 total.
        tick2 = await agent.execute({})
        assert tick2["status"] == "success"
        assert await db["programs"].count_documents({}) == 16


@pytest.mark.asyncio
async def test_scope_parser_and_subdomain_collector_and_deduplicator_pipeline() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)

    # Seed 3 programs so ScopeParser creates 3 root domains, then test 2-oldest selection.
    await db["programs"].insert_many(
        [
            {
                "program_id": "hackerone:alpha",
                "platform": "hackerone",
                "handle": "alpha",
                "name": "Alpha",
                "in_scope_raw": [{"asset_identifier": "*.alpha.com", "asset_type": "WILDCARD"}],
                "out_of_scope_raw": [{"asset_identifier": "staging.alpha.com", "asset_type": "URL"}],
                "scope_dirty": True,
                "scope_parsed_at": None,
                "updated_at": now,
            },
            {
                "program_id": "bugcrowd:beta",
                "platform": "bugcrowd",
                "handle": "beta",
                "name": "Beta",
                "in_scope_raw": [{"target": "https://*.beta.io", "type": "website"}],
                "out_of_scope_raw": [],
                "scope_dirty": True,
                "scope_parsed_at": None,
                "updated_at": now,
            },
        ]
    )

    scope_res = await ScopeParserAgent(db=db).execute({})
    assert scope_res["status"] == "success"
    assert await db["scope_domains"].count_documents({}) == 2

    # Add a third already-checked domain with a newer timestamp; collector must pick the 2 None-checked ones.
    await db["scope_domains"].insert_one(
        {
            "domain": "gamma.net",
            "program_id": "hackerone:gamma",
            "platform": "hackerone",
            "is_wildcard": True,
            "out_of_scope_patterns": [],
            "last_checked_at": now - timedelta(minutes=1),
            "check_count": 1,
            "updated_at": now,
        }
    )

    requested_urls: list[str] = []
    request_headers: list[dict[str, str]] = []

    def recon_handler(request: httpx.Request) -> httpx.Response:
        url_str = str(request.url)
        requested_urls.append(url_str)
        request_headers.append(dict(request.headers))

        if "api.hackertarget.com/hostsearch/?q=alpha.com" in url_str:
            return httpx.Response(
                200,
                text=(
                    "api.alpha.com,203.0.113.10\n"
                    "staging.alpha.com,203.0.113.11\n"
                    "unrelated.evil.com,203.0.113.12\n"
                    "error check your search parameter\n"
                ),
            )
        if "api.hackertarget.com/hostsearch/?q=beta.io" in url_str:
            # Simulate HackerTarget quota message -> 0 results -> must fall back to crt.sh.
            return httpx.Response(200, text="API count exceeded - Increase Quota with Membership")
        if "crt.sh" in url_str and "beta.io" in url_str:
            return httpx.Response(
                200,
                json=[{"common_name": "app.beta.io", "name_value": "app.beta.io\ndocs.beta.io"}],
            )
        return httpx.Response(404)

    # Pre-insert app.beta.io to verify deduplication skips existing assets.
    await db["assets"].create_index([("domain", 1)], unique=True)
    await db["assets"].insert_one(
        {
            "domain": "app.beta.io",
            "root_domain": "beta.io",
            "program_id": "bugcrowd:beta",
            "platform": "bugcrowd",
            "source": "crt.sh",
            "is_new": False,
            "status": "triaged",
        }
    )

    settings = Settings(DOMAINS_PER_TICK=2, CRT_SH_RATE_LIMIT_SECONDS=0.0, CRT_SH_TIMEOUT_SECONDS=15.0)
    ctx: dict[str, Any] = {}
    async with httpx.AsyncClient(transport=httpx.MockTransport(recon_handler)) as client:
        collector = SubdomainCollectorAgent(db=db, settings=settings, http_client=client)
        col_res = await collector.execute(ctx)

    assert col_res["status"] == "success"
    assert col_res["details"]["domains_checked"] == 2
    assert col_res["details"]["sources"] == {"hackertarget": 1, "crt.sh": 1}

    # alpha.com succeeded via HackerTarget so crt.sh must not be called for alpha.com.
    assert not any("crt.sh" in u and "alpha.com" in u for u in requested_urls)
    assert any("crt.sh/?q=%." in u or "crt.sh/?q=%25." in u for u in requested_urls)
    assert all("user-agent" in h for h in request_headers)

    # staging.alpha.com (out_of_scope) and unrelated.evil.com (third-party) must be excluded.
    by_domain = {item["domain"]: item for item in ctx["discovered_assets"]}
    assert set(by_domain.keys()) == {"api.alpha.com", "app.beta.io", "docs.beta.io"}
    assert by_domain["api.alpha.com"]["source"] == "hackertarget"
    assert by_domain["docs.beta.io"]["source"] == "crt.sh"

    dedup_res = await AssetDeduplicatorAgent(db=db, settings=settings).execute(ctx)
    assert dedup_res["status"] == "success"
    assert dedup_res["details"]["new_assets_inserted"] == 2
    assert dedup_res["details"]["existing_duplicates"] == 1

    new_docs = await db["assets"].find({"is_new": True}).to_list(length=10)
    persisted_by_domain = {d["domain"]: d for d in new_docs}
    assert set(persisted_by_domain.keys()) == {"api.alpha.com", "docs.beta.io"}
    assert persisted_by_domain["api.alpha.com"]["source"] == "hackertarget"
    assert persisted_by_domain["docs.beta.io"]["source"] == "crt.sh"
    assert all(d["status"] == "discovered" for d in new_docs)


@pytest.mark.asyncio
async def test_subdomain_collector_hackertarget_primary_and_crt_sh_fallback() -> None:
    db = FakeMongoDatabase()
    now = datetime.now(timezone.utc)
    await db["scope_domains"].insert_many(
        [
            {
                "domain": "primary.example.com",
                "program_id": "hackerone:primary",
                "platform": "hackerone",
                "out_of_scope_patterns": ["excluded.primary.example.com"],
                "last_checked_at": None,
                "check_count": 0,
                "updated_at": now,
            },
            {
                "domain": "fallback.example.org",
                "program_id": "bugcrowd:fallback",
                "platform": "bugcrowd",
                "out_of_scope_patterns": ["*.private.fallback.example.org"],
                "last_checked_at": None,
                "check_count": 0,
                "updated_at": now,
            },
        ]
    )

    calls: list[tuple[str, float | None, str | None]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        timeout_ext = request.extensions.get("timeout", {})
        read_timeout = timeout_ext.get("read") if isinstance(timeout_ext, dict) else None
        calls.append((url, read_timeout, request.headers.get("user-agent")))

        if "api.hackertarget.com/hostsearch/?q=primary.example.com" in url:
            return httpx.Response(
                200,
                text=(
                    "portal.primary.example.com,198.51.100.1\n"
                    "excluded.primary.example.com,198.51.100.2\n"
                    "API count exceeded\n"
                    "otherdomain.com,198.51.100.3\n"
                ),
            )
        if "api.hackertarget.com/hostsearch/?q=fallback.example.org" in url:
            raise httpx.ReadTimeout("hackertarget timeout", request=request)
        if "crt.sh" in url and "fallback.example.org" in url:
            return httpx.Response(
                200,
                json=[
                    {
                        "common_name": "*.fallback.example.org",
                        "name_value": (
                            "api.fallback.example.org\n"
                            "db.private.fallback.example.org\n"
                            "thirdparty.net"
                        ),
                    }
                ],
            )
        return httpx.Response(500)

    settings = Settings(
        DOMAINS_PER_TICK=2,
        HACKERTARGET_TIMEOUT_SECONDS=10.0,
        CRT_SH_TIMEOUT_SECONDS=15.0,
        CRT_SH_RATE_LIMIT_SECONDS=0.0,
    )
    ctx: dict[str, Any] = {}
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        res = await SubdomainCollectorAgent(db=db, settings=settings, http_client=client).execute(ctx)

    assert res["status"] == "success"
    assert res["details"]["sources"] == {"hackertarget": 1, "crt.sh": 1}

    results_by_domain = {r["domain"]: r for r in res["details"]["domain_results"]}
    assert results_by_domain["primary.example.com"]["source"] == "hackertarget"
    assert results_by_domain["primary.example.com"]["fallback_used"] is False
    assert results_by_domain["fallback.example.org"]["source"] == "crt.sh"
    assert results_by_domain["fallback.example.org"]["fallback_used"] is True

    assets_by_domain = {item["domain"]: item for item in ctx["discovered_assets"]}
    assert set(assets_by_domain.keys()) == {
        "portal.primary.example.com",
        "fallback.example.org",
        "api.fallback.example.org",
    }
    assert assets_by_domain["portal.primary.example.com"]["source"] == "hackertarget"
    assert assets_by_domain["api.fallback.example.org"]["source"] == "crt.sh"

    # Verify timeouts and User-Agent headers per source.
    ht_calls = [c for c in calls if "api.hackertarget.com" in c[0]]
    crt_calls = [c for c in calls if "crt.sh" in c[0]]
    assert len(ht_calls) == 2
    assert len(crt_calls) == 1
    assert all(c[1] == 10.0 and c[2] for c in ht_calls)
    assert crt_calls[0][1] == 15.0 and crt_calls[0][2]
