"""Edge-case tests for resilience, fail-closed auth, concurrency lock, and log pagination."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import pytest
from bson import ObjectId

from app.agents.asset_deduplicator import AssetDeduplicatorAgent
from app.agents.subdomain_collector import SubdomainCollectorAgent
from app.auth import create_access_token
from app.config import Settings
from app.main import app, get_runtime_settings
from tests.fakes import FakeMongoDatabase


@pytest.mark.asyncio
async def test_subdomain_collector_handles_timeout_and_continues() -> None:
    db = FakeMongoDatabase()
    await db["programs"].insert_many(
        [
            {"program_id": "hackerone:slow", "eligible_for_recon": True},
            {"program_id": "bugcrowd:fast", "eligible_for_recon": True},
        ]
    )
    await db["scope_domains"].insert_many(
        [
            {
                "domain": "slow.example.com",
                "program_id": "hackerone:slow",
                "platform": "hackerone",
                "out_of_scope_patterns": [],
                "last_checked_at": None,
                "check_count": 0,
                "updated_at": datetime.now(timezone.utc),
            },
            {
                "domain": "fast.example.org",
                "program_id": "bugcrowd:fast",
                "platform": "bugcrowd",
                "out_of_scope_patterns": [],
                "last_checked_at": None,
                "check_count": 0,
                "updated_at": datetime.now(timezone.utc),
            },
        ]
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if "slow.example.com" in str(request.url):
            raise httpx.ReadTimeout("crt.sh timed out", request=request)
        return httpx.Response(
            200,
            json=[{"common_name": "ok.fast.example.org", "name_value": "ok.fast.example.org"}],
        )

    settings = Settings(DOMAINS_PER_TICK=2, CRT_SH_RATE_LIMIT_SECONDS=0.0, CRT_SH_TIMEOUT_SECONDS=15.0)
    ctx: dict[str, Any] = {}
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        res = await SubdomainCollectorAgent(db=db, settings=settings, http_client=client).execute(ctx)

    assert res["status"] == "success"
    assert res["details"]["domains_checked"] == 2
    assert [item["domain"] for item in ctx["discovered_assets"]] == ["ok.fast.example.org"]

    slow_doc = (await db["scope_domains"].find({"domain": "slow.example.com"}).to_list(1))[0]
    assert slow_doc["last_status"] == "timeout"
    assert slow_doc["last_checked_at"] is not None
    assert slow_doc["check_count"] == 1


@pytest.mark.asyncio
async def test_asset_deduplicator_handles_duplicate_race_gracefully() -> None:
    db = FakeMongoDatabase()
    await db["assets"].create_index([("domain", 1)], unique=True)

    class RaceAssetsCollection:
        def __init__(self, inner: Any) -> None:
            self._inner = inner

        def find(self, *args: Any, **kwargs: Any) -> Any:
            # Simulate stale read returning no existing docs before insert_many hits duplicate key.
            return self._inner.find({"domain": "__never_matches__"}, *args[1:], **kwargs)

        async def insert_many(self, docs: list[dict[str, Any]], ordered: bool = False) -> Any:
            return await self._inner.insert_many(docs, ordered=ordered)

    await db["assets"].insert_one({"domain": "race.example.com", "is_new": True, "status": "discovered"})

    class RaceDB:
        def __getitem__(self, name: str) -> Any:
            if name == "assets":
                return RaceAssetsCollection(db["assets"])
            return db[name]

    ctx = {
        "discovered_assets": [
            {"domain": "race.example.com", "root_domain": "example.com", "program_id": "p1", "platform": "hackerone"},
            {"domain": "brandnew.example.com", "root_domain": "example.com", "program_id": "p1", "platform": "hackerone"},
        ]
    }
    res = await AssetDeduplicatorAgent(db=RaceDB()).execute(ctx)
    assert res["status"] == "success"
    assert res["details"]["new_assets_inserted"] == 1
    assert res["details"]["existing_duplicates"] == 1


@pytest.mark.asyncio
async def test_api_tick_unconfigured_secret_and_lock_and_overview_limit() -> None:
    db = FakeMongoDatabase()
    base_ts = datetime(2026, 1, 1, tzinfo=timezone.utc)
    await db["agent_logs"].insert_many(
        [
            {
                "_id": ObjectId(),
                "agent": "program_watcher",
                "status": "success",
                "duration_ms": 1.0,
                "timestamp": base_ts + timedelta(minutes=i),
                "summary": f"log-{i}",
            }
            for i in range(25)
        ]
    )

    app.state.db = db
    app.state.tick_lock = asyncio.Lock()
    try:
        # 1. Empty server CRON_SECRET must fail closed with 500.
        app.dependency_overrides[get_runtime_settings] = lambda: Settings(CRON_SECRET="")
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as api_client:
            resp_500 = await api_client.post("/api/tick", headers={"X-Cron-Secret": ""})
            assert resp_500.status_code == 500

            # 2. Active lock must return 409 Conflict.
            app.dependency_overrides[get_runtime_settings] = lambda: Settings(CRON_SECRET="valid-secret")
            async with app.state.tick_lock:
                resp_409 = await api_client.post(
                    "/api/tick",
                    headers={"X-Cron-Secret": "valid-secret"},
                )
                assert resp_409.status_code == 409

            # 3. Overview rejects unauthenticated and caps agent_logs at 20 sorted newest-first.
            ov_unauth = await api_client.get("/api/overview")
            assert ov_unauth.status_code == 401

            jwt_token = create_access_token("admin", "valid-secret", expire_hours=1)
            ov = await api_client.get(
                "/api/overview",
                headers={"Authorization": f"Bearer {jwt_token}"},
            )
            assert ov.status_code == 200
            logs = ov.json()["agent_logs"]
            assert len(logs) == 20
            assert logs[0]["summary"] == "log-24"
            assert logs[-1]["summary"] == "log-5"
    finally:
        app.dependency_overrides.clear()
        app.state.db = None
