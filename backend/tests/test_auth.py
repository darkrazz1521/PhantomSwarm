"""Unit and API tests for JWT signing, login, Bearer protection, and dual-auth /api/tick."""

from __future__ import annotations

import asyncio
import base64
import json
import time

import httpx
import pytest

from app.auth import create_access_token, verify_access_token, verify_admin_credentials
from app.config import Settings
from app.main import app, get_runtime_settings
from tests.fakes import FakeMongoDatabase


def test_jwt_create_verify_and_tamper_rejection() -> None:
    secret = "signing-secret-123"
    token = create_access_token("admin", secret, expire_hours=24)
    payload = verify_access_token(token, secret)
    assert payload["sub"] == "admin"
    assert payload["exp"] > int(time.time())

    # Tampered signature
    header, body, sig = token.split(".")
    bad_sig = ("A" if sig[0] != "A" else "B") + sig[1:]
    with pytest.raises(ValueError, match="signature"):
        verify_access_token(f"{header}.{body}.{bad_sig}", secret)

    # alg=none forgery attempt
    fake_header = base64.urlsafe_b64encode(b'{"alg":"none","typ":"JWT"}').rstrip(b"=").decode()
    with pytest.raises(ValueError, match="Unsupported"):
        verify_access_token(f"{fake_header}.{body}.", secret)

    # Expired token
    expired_payload = (
        base64.urlsafe_b64encode(
            json.dumps({"sub": "admin", "iat": 100, "exp": int(time.time()) - 10}).encode()
        )
        .rstrip(b"=")
        .decode()
    )
    import hashlib
    import hmac

    sig_input = f"{header}.{expired_payload}"
    expired_sig = (
        base64.urlsafe_b64encode(
            hmac.new(secret.encode(), sig_input.encode(), hashlib.sha256).digest()
        )
        .rstrip(b"=")
        .decode()
    )
    with pytest.raises(ValueError, match="expired"):
        verify_access_token(f"{sig_input}.{expired_sig}", secret)


def test_verify_admin_credentials_fail_closed() -> None:
    empty_pw_settings = Settings(ADMIN_USERNAME="admin", ADMIN_PASSWORD="")
    assert verify_admin_credentials("admin", "", empty_pw_settings) is False

    cfg = Settings(ADMIN_USERNAME="admin", ADMIN_PASSWORD="s3cr3t-password")
    assert verify_admin_credentials("admin", "s3cr3t-password", cfg) is True
    assert verify_admin_credentials("admin", "wrong", cfg) is False
    assert verify_admin_credentials("other", "s3cr3t-password", cfg) is False


@pytest.mark.asyncio
async def test_login_endpoint_bearer_protection_and_tick_dual_auth() -> None:
    db = FakeMongoDatabase()
    app.state.db = db
    app.state.tick_lock = asyncio.Lock()

    try:
        # 1. Fail-closed login when ADMIN_PASSWORD is empty
        app.dependency_overrides[get_runtime_settings] = lambda: Settings(
            CRON_SECRET="cron-secret-key",
            ADMIN_USERNAME="admin",
            ADMIN_PASSWORD="",
        )
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as api_client:
            fail_closed = await api_client.post(
                "/api/auth/login",
                json={"username": "admin", "password": ""},
            )
            assert fail_closed.status_code == 401

            # 2. Configure valid admin password
            app.dependency_overrides[get_runtime_settings] = lambda: Settings(
                CRON_SECRET="cron-secret-key",
                ADMIN_USERNAME="admin",
                ADMIN_PASSWORD="strong-admin-password",
                CRT_SH_RATE_LIMIT_SECONDS=0.0,
            )

            bad_login = await api_client.post(
                "/api/auth/login",
                json={"username": "admin", "password": "wrong-password"},
            )
            assert bad_login.status_code == 401

            good_login = await api_client.post(
                "/api/auth/login",
                json={"username": "admin", "password": "strong-admin-password"},
            )
            assert good_login.status_code == 200
            login_data = good_login.json()
            assert login_data["token_type"] == "bearer"
            assert login_data["username"] == "admin"
            token = login_data["access_token"]
            bearer_headers = {"Authorization": f"Bearer {token}"}

            # Public health stays accessible
            health_resp = await api_client.get("/api/health")
            assert health_resp.status_code == 200

            # Dashboard endpoints reject missing Bearer token and reject raw X-Cron-Secret
            for method, path in (
                ("GET", "/api/overview"),
                ("GET", "/api/agents"),
                ("GET", "/api/assets"),
                ("GET", "/api/findings"),
                ("GET", "/api/reports"),
                ("GET", "/api/programs"),
            ):
                r_unauth = await api_client.request(method, path)
                assert r_unauth.status_code == 401
                r_cron_only = await api_client.request(
                    method,
                    path,
                    headers={"X-Cron-Secret": "cron-secret-key"},
                )
                assert r_cron_only.status_code == 401
                r_ok = await api_client.request(method, path, headers=bearer_headers)
                assert r_ok.status_code == 200

            # PATCH routes reject missing Bearer and reject raw X-Cron-Secret
            patch_no_auth = await api_client.patch(
                "/api/agents/program_watcher",
                json={"enabled": False},
            )
            assert patch_no_auth.status_code == 401

            patch_cron_only = await api_client.patch(
                "/api/agents/program_watcher",
                headers={"X-Cron-Secret": "cron-secret-key"},
                json={"enabled": False},
            )
            assert patch_cron_only.status_code == 401

            patch_bearer = await api_client.patch(
                "/api/agents/program_watcher",
                headers=bearer_headers,
                json={"enabled": False},
            )
            assert patch_bearer.status_code == 200
            assert patch_bearer.json()["enabled"] is False

            # Dual-auth on /api/tick: accepts BOTH Bearer token AND X-Cron-Secret
            def empty_mock(request: httpx.Request) -> httpx.Response:
                if "hackerone_data.json" in str(request.url) or "bugcrowd_data.json" in str(request.url):
                    return httpx.Response(200, json=[])
                if "api.github.com" in str(request.url):
                    return httpx.Response(200, json=[])
                return httpx.Response(200, json=[])

            async with httpx.AsyncClient(transport=httpx.MockTransport(empty_mock)) as outbound:
                app.state.http_client = outbound

                tick_unauth = await api_client.post("/api/tick")
                assert tick_unauth.status_code == 401

                tick_bearer = await api_client.post("/api/tick", headers=bearer_headers)
                assert tick_bearer.status_code == 200

                tick_cron = await api_client.post(
                    "/api/tick",
                    headers={"X-Cron-Secret": "cron-secret-key"},
                )
                assert tick_cron.status_code == 200
    finally:
        app.dependency_overrides.clear()
        app.state.db = None
        app.state.http_client = None
