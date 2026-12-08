"""Safe single-request passive checks for high-signal exposed artifacts & robots.txt."""

from __future__ import annotations

import json
import re
from typing import Any

import httpx

from app.utils.js_intel import is_html_content, mask_secret

DEFAULT_USER_AGENT = "PhantomSwarm/1.0 (passive-osint)"
_MAX_PROBE_BODY_BYTES = 65_536
_MAX_ROBOTS_PATHS = 25

_SENSITIVE_ENV_KEYS: tuple[str, ...] = (
    "DB_PASSWORD",
    "APP_KEY",
    "AWS_SECRET",
    "AWS_ACCESS_KEY_ID",
    "SECRET_KEY",
    "DATABASE_URL",
    "API_KEY",
    "JWT_SECRET",
    "PRIVATE_KEY",
    "MONGO_URI",
)
_ENV_LINE_RE = re.compile(r"^\s*(?:export\s+)?([A-Z0-9_]{3,})\s*=\s*(.+?)\s*$")
_SENSITIVE_API_PATH_MARKERS: tuple[str, ...] = (
    "/internal",
    "/admin",
    "/debug",
    "/private",
    "/tokens",
    "/keys",
)
_INTERESTING_ROBOTS_MARKERS: tuple[str, ...] = (
    "/admin",
    "/internal",
    "/api",
    "/staging",
    "/graphql",
    "/debug",
    "/backup",
    "/private",
    "/secret",
    "/config",
)


async def _get_small_text(
    client: httpx.AsyncClient,
    url: str,
    timeout_seconds: float,
) -> tuple[int, str, str] | None:
    try:
        async with client.stream(
            "GET",
            url,
            timeout=httpx.Timeout(max(1.0, timeout_seconds)),
            headers={"User-Agent": DEFAULT_USER_AGENT},
            follow_redirects=False,
        ) as resp:
            if resp.status_code != 200:
                return resp.status_code, resp.headers.get("content-type", ""), ""
            chunks = bytearray()
            async for chunk in resp.aiter_bytes(chunk_size=16384):
                remaining = _MAX_PROBE_BODY_BYTES - len(chunks)
                if remaining <= 0:
                    break
                chunks.extend(chunk[:remaining])
            text = bytes(chunks).decode(resp.encoding or "utf-8", errors="replace")
            return resp.status_code, resp.headers.get("content-type", ""), text
    except Exception:
        return None


def _parse_env_matches(body: str) -> list[str]:
    redacted_lines: list[str] = []
    for line in body.splitlines():
        match = _ENV_LINE_RE.match(line)
        if not match:
            continue
        key, val = match.group(1), match.group(2).strip().strip("\"'")
        if not val:
            continue
        if any(key == p or key.startswith(p) for p in _SENSITIVE_ENV_KEYS):
            redacted_lines.append(f"{key}={mask_secret(val)}")
    return redacted_lines


async def run_artifact_probes(
    client: httpx.AsyncClient,
    base_url: str,
    *,
    timeout_seconds: float = 5.0,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Run strictly bounded single-request artifact checks on a reachable root origin."""
    root = base_url.rstrip("/")
    exposed: list[dict[str, Any]] = []
    api_docs_urls: list[str] = []
    robots_paths: list[str] = []

    # 1. /.git/HEAD
    git_res = await _get_small_text(client, f"{root}/.git/HEAD", timeout_seconds)
    if git_res and git_res[0] == 200 and not is_html_content(git_res[1], git_res[2]):
        stripped = git_res[2].lstrip()
        if stripped.startswith("ref: refs/"):
            exposed.append(
                {
                    "finding_type": "exposed_git_repository",
                    "severity": "high",
                    "title": "Exposed .git/HEAD metadata",
                    "url": f"{root}/.git/HEAD",
                    "snippet": stripped.splitlines()[0][:120],
                    "repro_cmd": f"curl -sL '{root}/.git/HEAD'",
                }
            )

    # 2. /.env
    env_res = await _get_small_text(client, f"{root}/.env", timeout_seconds)
    if env_res and env_res[0] == 200 and not is_html_content(env_res[1], env_res[2]):
        matched_env = _parse_env_matches(env_res[2])
        if len(matched_env) >= 2:
            exposed.append(
                {
                    "finding_type": "exposed_env_file",
                    "severity": "high",
                    "title": "Exposed .env configuration file",
                    "url": f"{root}/.env",
                    "matched_keys": matched_env[:15],
                    "repro_cmd": f"curl -iL '{root}/.env'",
                }
            )

    # 3. /actuator/env
    act_res = await _get_small_text(client, f"{root}/actuator/env", timeout_seconds)
    if act_res and act_res[0] == 200 and not is_html_content(act_res[1], act_res[2]):
        try:
            parsed = json.loads(act_res[2])
        except (TypeError, ValueError, json.JSONDecodeError):
            parsed = None
        if isinstance(parsed, dict) and "propertySources" in parsed:
            sources = [
                str(ps.get("name") or "unknown")[:80]
                for ps in (parsed.get("propertySources") or [])[:10]
                if isinstance(ps, dict)
            ]
            exposed.append(
                {
                    "finding_type": "exposed_actuator_env",
                    "severity": "high",
                    "title": "Exposed Spring Boot /actuator/env endpoint",
                    "url": f"{root}/actuator/env",
                    "property_source_names": sources,
                    "repro_cmd": f"curl -sL '{root}/actuator/env'",
                }
            )

    # 4. /swagger.json or /v3/api-docs (stop after first hit)
    for docs_path in ("/swagger.json", "/v3/api-docs"):
        docs_url = f"{root}{docs_path}"
        docs_res = await _get_small_text(client, docs_url, timeout_seconds)
        if not (docs_res and docs_res[0] == 200 and not is_html_content(docs_res[1], docs_res[2])):
            continue
        try:
            spec = json.loads(docs_res[2])
        except (TypeError, ValueError, json.JSONDecodeError):
            spec = None
        if isinstance(spec, dict) and ("openapi" in spec or "swagger" in spec) and isinstance(spec.get("paths"), dict):
            api_docs_urls.append(docs_url)
            has_global_sec = bool(spec.get("security"))
            sensitive_paths = [
                str(path_key)[:120]
                for path_key in spec["paths"].keys()
                if any(marker in str(path_key).lower() for marker in _SENSITIVE_API_PATH_MARKERS)
            ]
            if sensitive_paths and not has_global_sec:
                exposed.append(
                    {
                        "finding_type": "exposed_api_docs",
                        "severity": "medium",
                        "title": "Unauthenticated API specification exposing sensitive/internal paths",
                        "url": docs_url,
                        "sensitive_paths": sensitive_paths[:10],
                        "repro_cmd": f"curl -sL '{docs_url}'",
                    }
                )
            break

    # 5. /graphql introspection
    gql_url = f"{root}/graphql?query=%7B__schema%7BqueryType%7Bname%7D%7D%7D"
    gql_res = await _get_small_text(client, gql_url, timeout_seconds)
    if gql_res and gql_res[0] == 200 and not is_html_content(gql_res[1], gql_res[2]):
        try:
            gql_json = json.loads(gql_res[2])
        except (TypeError, ValueError, json.JSONDecodeError):
            gql_json = None
        if isinstance(gql_json, dict) and (
            "__schema" in gql_json
            or (isinstance(gql_json.get("data"), dict) and "__schema" in gql_json["data"])
        ):
            exposed.append(
                {
                    "finding_type": "graphql_introspection_enabled",
                    "severity": "medium",
                    "title": "GraphQL introspection enabled",
                    "url": gql_url,
                    "repro_cmd": f"curl -sL '{gql_url}'",
                }
            )

    # 6. /robots.txt (recon intel only, never noisy findings)
    robots_res = await _get_small_text(client, f"{root}/robots.txt", timeout_seconds)
    if robots_res and robots_res[0] == 200 and not is_html_content(robots_res[1], robots_res[2]):
        seen_paths: set[str] = set()
        for line in robots_res[2].splitlines():
            clean = line.strip()
            if not clean.lower().startswith("disallow:"):
                continue
            path_part = clean.split(":", 1)[1].strip()
            if not path_part or path_part == "/":
                continue
            low_path = path_part.lower()
            if any(marker in low_path for marker in _INTERESTING_ROBOTS_MARKERS):
                if path_part not in seen_paths:
                    seen_paths.add(path_part)
                    robots_paths.append(path_part[:150])
                    if len(robots_paths) >= _MAX_ROBOTS_PATHS:
                        break

    artifact_probes = {
        "exposed": exposed,
        "checked": True,
    }
    recon_intel = {
        "api_docs_urls": api_docs_urls,
        "robots_interesting_paths": robots_paths,
    }
    return artifact_probes, recon_intel
