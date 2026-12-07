"""Unit and API tests for real-time SwarmLiveTracker events, SSE/live endpoints, and gpt-oss parsing."""

from __future__ import annotations

import asyncio
import json

import httpx
import pytest

from app.agents.false_positive_killer import _parse_llm_triage_json
from app.auth import create_access_token
from app.config import Settings
from app.db import ensure_indexes
from app.main import app, get_runtime_settings
from app.orchestrator import AGENT_REGISTRY, SwarmLiveTracker, SwarmOrchestrator
from tests.fakes import FakeMongoDatabase


def _mock_pipeline_transport() -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "hackerone_data.json" in url:
            return httpx.Response(
                200,
                json=[
                    {
                        "handle": "acme",
                        "name": "Acme Corp",
                        "url": "https://hackerone.com/acme",
                        "offers_bounties": True,
                        "targets": {
                            "in_scope": [
                                {"asset_identifier": "*.acme.test", "asset_type": "WILDCARD"}
                            ],
                            "out_of_scope": [],
                        },
                    }
                ],
            )
        if "bugcrowd_data.json" in url:
            return httpx.Response(200, json=[])
        if "api.hackertarget.com" in url:
            return httpx.Response(200, text="app.acme.test,203.0.113.10\n")
        if "crt.sh" in url:
            return httpx.Response(200, json=[])
        if url.startswith("https://app.acme.test"):
            return httpx.Response(200, headers={"Server": "nginx"}, text="<title>App</title>")
        if "web.archive.org/cdx" in url:
            return httpx.Response(200, json=[["original"], ["https://app.acme.test/login"]])
        if "api.github.com/advisories" in url:
            return httpx.Response(200, json=[])
        return httpx.Response(404)

    return httpx.MockTransport(handler)


@pytest.mark.asyncio
async def test_orchestrator_emits_sequential_events_and_metric_labels() -> None:
    db = FakeMongoDatabase()
    await ensure_indexes(db)
    await db["swarm_state"].insert_one(
        {"_id": "swarm_config", "disabled_agents": ["telegram_dispatcher"]}
    )

    tracker = SwarmLiveTracker()
    _, queue = tracker.subscribe()
    settings = Settings(
        CRT_SH_RATE_LIMIT_SECONDS=0.0,
        HTTP_ENFORCE_DNS_SAFETY=False,
        LLM_API_KEY="",
        TELEGRAM_BOT_TOKEN="",
        TELEGRAM_CHAT_ID="",
    )

    async with httpx.AsyncClient(transport=_mock_pipeline_transport()) as client:
        orchestrator = SwarmOrchestrator(
            db=db,
            settings=settings,
            http_client=client,
            tracker=tracker,
            run_id="run-test-seq",
        )
        summary = await orchestrator.run()

    assert summary["run_id"] == "run-test-seq"
    assert summary["status"] == "ok"

    emitted = []
    while not queue.empty():
        emitted.append(queue.get_nowait())

    assert emitted[0]["event"] == "tick_started"
    assert emitted[0]["data"]["total_agents"] == 16
    assert emitted[-1]["event"] == "tick_finished"
    assert emitted[-1]["data"]["run_id"] == "run-test-seq"

    started_events = [e["data"] for e in emitted if e["event"] == "agent_started"]
    completed_events = [e["data"] for e in emitted if e["event"] == "agent_completed"]
    expected_names = [cls.name for cls, _ in AGENT_REGISTRY]

    assert [e["agent"] for e in started_events] == expected_names
    assert [e["agent"] for e in completed_events] == expected_names
    assert [e["step_index"] for e in completed_events] == list(range(1, 17))
    assert started_events[0]["prev_agent"] is None
    assert started_events[1]["prev_agent"] == expected_names[0]
    assert completed_events[0]["next_agent"] == expected_names[1]
    assert completed_events[-1]["next_agent"] is None

    by_agent = {e["agent"]: e for e in completed_events}
    assert by_agent["program_watcher"]["metric_label"] == "+1 programs"
    assert by_agent["subdomain_collector"]["metric_label"] == "+1 subdomains"
    assert by_agent["telegram_dispatcher"]["status"] == "skipped"
    assert by_agent["telegram_dispatcher"]["metric_label"] == "skipped"

    live_doc = await db["swarm_state"].find_one({"_id": "live_run"})
    assert live_doc is not None
    assert live_doc["is_running"] is False
    assert len(live_doc["last_completed_trace"]) == len(emitted)


@pytest.mark.asyncio
async def test_live_tick_endpoints_start_poll_sse_and_concurrent_guard() -> None:
    db = FakeMongoDatabase()
    await ensure_indexes(db)

    secret = "live-secret-123"
    token = create_access_token("admin", secret, expire_hours=2)
    auth_headers = {"Authorization": f"Bearer {token}"}

    test_settings = Settings(
        CRON_SECRET=secret,
        ADMIN_USERNAME="admin",
        ADMIN_PASSWORD="password",
        CRT_SH_RATE_LIMIT_SECONDS=0.0,
        LLM_API_KEY="",
    )

    tracker = SwarmLiveTracker()
    app.dependency_overrides[get_runtime_settings] = lambda: test_settings
    app.state.db = db
    app.state.tick_lock = asyncio.Lock()
    app.state.live_tracker = tracker

    try:
        async with httpx.AsyncClient(transport=_mock_pipeline_transport()) as outbound:
            app.state.http_client = outbound
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://testserver",
            ) as api_client:
                # 1. Endpoints reject missing Bearer token
                assert (await api_client.post("/api/tick/start")).status_code == 401
                assert (await api_client.get("/api/tick/live")).status_code == 401
                assert (await api_client.get("/api/tick/stream")).status_code == 401

                # 2. Verify initial SSE stream snapshot & proxy headers
                sse_resp = await api_client.get(
                    "/api/tick/stream?once=true", headers=auth_headers
                )
                assert sse_resp.status_code == 200
                assert sse_resp.headers["content-type"].startswith("text/event-stream")
                assert sse_resp.headers.get("cache-control") == "no-cache"
                assert sse_resp.headers.get("x-accel-buffering") == "no"

                lines = sse_resp.text.splitlines()
                event_line = next((ln for ln in lines if ln.startswith("event:")), "")
                data_line = next((ln for ln in lines if ln.startswith("data:")), "")
                assert event_line == "event: snapshot"
                snap_payload = json.loads(data_line.removeprefix("data:").strip())
                assert snap_payload["is_running"] is False

                # 3. Trigger async /api/tick/start and test duplicate 409 lock guard
                start_resp = await api_client.post("/api/tick/start", headers=auth_headers)
                assert start_resp.status_code == 200
                start_body = start_resp.json()
                assert start_body["status"] == "started"
                run_id = start_body["run_id"]

                # Immediately launching a second run while tick_lock is held must return 409
                dup_resp = await api_client.post("/api/tick/start", headers=auth_headers)
                assert dup_resp.status_code == 409

                # Wait briefly for background task to complete all 16 fake-mocked steps
                task = getattr(app.state, "tick_task", None)
                if task is not None:
                    await task

                live_resp = await api_client.get("/api/tick/live", headers=auth_headers)
                assert live_resp.status_code == 200
                live_body = live_resp.json()
                assert live_body["is_running"] is False
                assert live_body["run_id"] == run_id
                assert len(live_body["last_completed_trace"]) == 34  # 1 start + 16*2 + 1 finish
    finally:
        app.dependency_overrides.clear()
        app.state.db = None
        app.state.http_client = None


def test_gpt_oss_think_block_stripping_and_json_parsing() -> None:
    raw_content = (
        "<think>Evaluate CORS header and domain tier carefully.</think>\n"
        "```json\n"
        '{"keep": true, "priority": "high", "reasoning": "Wildcard CORS exposed on api host."}\n'
        "```"
    )
    keep, priority, reasoning = _parse_llm_triage_json(raw_content)
    assert keep is True
    assert priority == "high"
    assert "Wildcard CORS" in reasoning
