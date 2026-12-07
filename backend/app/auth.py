"""Lightweight stateless HMAC-SHA256 JWT and credential helpers using stdlib only."""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import time
from typing import Any

from app.config import Settings


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    if not segment or not isinstance(segment, str):
        raise ValueError("Empty base64url segment")
    padded = segment + ("=" * (-len(segment) % 4))
    try:
        return base64.urlsafe_b64decode(padded.encode("ascii"))
    except (ValueError, binascii.Error) as exc:
        raise ValueError("Malformed base64url encoding") from exc


def verify_admin_credentials(username: str, password: str, settings: Settings) -> bool:
    """Verify single-admin credentials in constant time; fail closed if unconfigured."""
    if not settings.ADMIN_PASSWORD or not settings.ADMIN_USERNAME:
        return False
    if not isinstance(username, str) or not isinstance(password, str):
        return False

    user_ok = hmac.compare_digest(
        username.encode("utf-8"),
        settings.ADMIN_USERNAME.encode("utf-8"),
    )
    pass_ok = hmac.compare_digest(
        password.encode("utf-8"),
        settings.ADMIN_PASSWORD.encode("utf-8"),
    )
    return bool(user_ok & pass_ok)


def create_access_token(
    username: str,
    secret: str,
    expire_hours: int = 168,
) -> str:
    """Issue an HS256 JWT signed with the provided secret."""
    if not secret:
        raise ValueError("JWT signing secret is not configured")

    now = int(time.time())
    ttl_seconds = max(1, int(expire_hours)) * 3600

    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": username,
        "iat": now,
        "exp": now + ttl_seconds,
    }

    header_b64 = _b64url_encode(
        json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    payload_b64 = _b64url_encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    signing_input = f"{header_b64}.{payload_b64}"

    signature = hmac.new(
        secret.encode("utf-8"),
        signing_input.encode("ascii"),
        hashlib.sha256,
    ).digest()
    sig_b64 = _b64url_encode(signature)
    return f"{signing_input}.{sig_b64}"


def verify_access_token(token: str, secret: str) -> dict[str, Any]:
    """Validate HS256 JWT signature, header, subject, and expiration."""
    if not token or not secret:
        raise ValueError("Missing token or signing secret")

    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid JWT structure")

    header_b64, payload_b64, sig_b64 = parts

    try:
        header = json.loads(_b64url_decode(header_b64).decode("utf-8"))
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except Exception as exc:
        raise ValueError("Invalid JWT JSON payload") from exc

    if not isinstance(header, dict) or header.get("alg") != "HS256" or header.get("typ") != "JWT":
        raise ValueError("Unsupported JWT header")

    signing_input = f"{header_b64}.{payload_b64}"
    expected_sig = hmac.new(
        secret.encode("utf-8"),
        signing_input.encode("ascii"),
        hashlib.sha256,
    ).digest()
    expected_b64 = _b64url_encode(expected_sig)

    if not hmac.compare_digest(expected_b64, sig_b64):
        raise ValueError("Invalid JWT signature")

    if not isinstance(payload, dict):
        raise ValueError("Malformed JWT claims")

    sub = payload.get("sub")
    exp = payload.get("exp")
    if not isinstance(sub, str) or not sub:
        raise ValueError("Missing JWT subject")
    if not isinstance(exp, (int, float)) or int(time.time()) >= int(exp):
        raise ValueError("JWT token expired")

    return payload
