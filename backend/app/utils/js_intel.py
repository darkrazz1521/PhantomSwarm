"""Passive JavaScript bundle, secret, API endpoint, source map, and open bucket hunter."""

from __future__ import annotations

import json
import math
import re
from typing import Any, Awaitable, Callable
from urllib.parse import urljoin, urlsplit

import httpx

DEFAULT_USER_AGENT = "PhantomSwarm/1.0 (passive-osint)"
_MAX_ENDPOINTS = 40
_MAX_SOURCE_MAPS = 2
_MAX_BUCKETS = 3

_SCRIPT_SRC_RE = re.compile(
    r"""<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']""",
    re.IGNORECASE,
)
_SOURCEMAP_RE = re.compile(
    r"""(?://|/\*)[@#]\s*sourceMappingURL=([^\s*]+)""",
    re.IGNORECASE,
)
_ENDPOINT_RE = re.compile(
    r"""["']((?:https?://[^"'\s<>]+)?/(?:api|v[1-9]\d*|graphql|internal|admin|auth)(?:/[A-Za-z0-9_.\-{}:]+)*/?)["']""",
    re.IGNORECASE,
)
_STATIC_EXT_RE = re.compile(
    r"""\.(?:png|jpe?g|gif|svg|webp|ico|css|woff2?|ttf|eot|mp4|webm|pdf)(?:$|\?)""",
    re.IGNORECASE,
)

_S3_URL_RE = re.compile(
    r"""https?://(?:[a-z0-9.-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com|s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com/[a-z0-9._-]+)""",
    re.IGNORECASE,
)
_GCS_URL_RE = re.compile(
    r"""https?://storage\.googleapis\.com/[a-z0-9._-]+""",
    re.IGNORECASE,
)
_AZURE_BLOB_URL_RE = re.compile(
    r"""https?://[a-z0-9-]+\.blob\.core\.windows\.net(?:/[a-z0-9._-]+)?""",
    re.IGNORECASE,
)
_FIREBASE_URL_RE = re.compile(
    r"""https://[a-z0-9-]+\.firebaseio\.com""",
    re.IGNORECASE,
)

_SKIP_SCRIPT_DOMAINS: tuple[str, ...] = (
    "google-analytics.com",
    "googletagmanager.com",
    "intercom.io",
    "intercomcdn.com",
    "hotjar.com",
    "cloudflareinsights.com",
    "sentry-cdn.com",
    "segment.com",
    "segment.io",
    "mixpanel.com",
    "doubleclick.net",
    "connect.facebook.net",
    "facebook.net",
    "hs-scripts.com",
    "hubspot.com",
    "cookielaw.org",
    "cdn.cookielaw.org",
    "polyfill.io",
    "cdnjs.cloudflare.com",
)

_PLACEHOLDER_MARKERS: tuple[str, ...] = (
    "example",
    "your_",
    "your-",
    "placeholder",
    "test",
    "123456",
    "xxxxxx",
    "dummy",
    "sample",
    "changeme",
    "replace_me",
    "fake",
    "mock",
)

_SECRET_SPECS: tuple[tuple[str, re.Pattern[str], float], ...] = (
    ("aws_access_key", re.compile(r"\b(AKIA[0-9A-Z]{16})\b"), 2.8),
    ("stripe_live_secret", re.compile(r"\b(sk_live_[0-9A-Za-z]{16,})\b"), 3.0),
    ("slack_token", re.compile(r"\b(xox[baprs]-[0-9A-Za-z-]{10,})\b"), 2.8),
    (
        "slack_webhook",
        re.compile(r"(https://hooks\.slack\.com/services/T[0-9A-Za-z_]+/B[0-9A-Za-z_]+/[0-9A-Za-z_]+)"),
        3.0,
    ),
    (
        "github_pat",
        re.compile(r"\b((?:ghp_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{22,}))\b"),
        3.0,
    ),
    (
        "private_key",
        re.compile(r"(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)"),
        0.0,
    ),
    (
        "sendgrid_api_key",
        re.compile(r"\b(SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})\b"),
        3.2,
    ),
)


def is_html_content(content_type: str, body: str) -> bool:
    """Return True when HTTP response looks like HTML/SPA shell rather than raw asset/data."""
    ct_low = str(content_type or "").lower()
    if "html" in ct_low:
        return True
    head = str(body or "").lstrip()[:256].lower()
    return head.startswith("<!doctype") or head.startswith("<html") or "<html" in head


def _shannon_entropy(text: str) -> float:
    if not text:
        return 0.0
    freq: dict[str, int] = {}
    for ch in text:
        freq[ch] = freq.get(ch, 0) + 1
    length = len(text)
    return -sum((count / length) * math.log2(count / length) for count in freq.values())


def _is_placeholder(value: str) -> bool:
    low = value.lower()
    if low.startswith(("pk_live_", "pk_test_", "sk_test_")):
        return True
    return any(marker in low for marker in _PLACEHOLDER_MARKERS)


def mask_secret(raw: str) -> str:
    """Mask middle characters so raw secrets are never persisted or sent to LLMs."""
    text = str(raw or "")
    if "-----BEGIN" in text:
        return "-----BEGIN ... PRIVATE KEY----- [REDACTED]"
    if text.startswith("https://hooks.slack.com/services/"):
        parts = text.rsplit("/", 1)
        tail = parts[-1][-4:] if len(parts[-1]) > 4 else "****"
        return f"https://hooks.slack.com/services/****{tail}"
    if len(text) <= 8:
        return f"{text[:2]}****" if len(text) > 2 else "****"
    for known_prefix in ("github_pat_", "sk_live_", "xoxb-", "xoxa-", "xoxp-", "xoxr-", "xoxs-", "ghp_", "SG."):
        if text.startswith(known_prefix) and len(text) > len(known_prefix) + 4:
            return f"{known_prefix}****{text[-4:]}"
    return f"{text[:4]}****{text[-4:]}"


def extract_script_urls(
    html_text: str,
    base_url: str,
    domain: str,
    max_files: int = 4,
) -> list[str]:
    """Extract up to `max_files` same-origin/app-CDN JS script URLs, skipping analytics."""
    if not html_text or max_files <= 0:
        return []
    found: list[str] = []
    seen: set[str] = set()
    root = domain.lower().rstrip(".")

    for raw_src in _SCRIPT_SRC_RE.findall(html_text):
        cleaned = raw_src.strip()
        if not cleaned or cleaned.startswith(("data:", "javascript:", "blob:")):
            continue
        abs_url = urljoin(base_url, cleaned)
        parsed = urlsplit(abs_url)
        if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
            continue
        host = parsed.hostname.lower().rstrip(".")
        if any(host == skip or host.endswith(f".{skip}") for skip in _SKIP_SCRIPT_DOMAINS):
            continue
        # Allow same-domain or CDN/asset scripts; prioritize .js / script paths.
        is_same_scope = host == root or host.endswith(f".{root}")
        is_likely_js = parsed.path.lower().endswith((".js", ".mjs")) or "/_next/" in parsed.path or "/static/" in parsed.path or "/assets/" in parsed.path
        if not (is_same_scope or is_likely_js):
            continue
        norm_url = abs_url.split("#", 1)[0]
        if norm_url not in seen:
            seen.add(norm_url)
            found.append(norm_url)
            if len(found) >= max_files:
                break
    return found


def scan_js_text(
    js_text: str,
    js_url: str,
) -> dict[str, Any]:
    """Scan a JS bundle string for secrets (redacted), endpoints, cloud buckets, and map hints."""
    secrets: list[dict[str, Any]] = []
    seen_secrets: set[tuple[str, str]] = set()
    lines = js_text.splitlines()

    for line_idx, line in enumerate(lines, start=1):
        if len(line) > 4000:
            # Minified single-line bundles can exceed 4KB per line; scan sliced windows.
            windows = [line[pos : pos + 2000] for pos in range(0, len(line), 1800)]
        else:
            windows = [line]

        for window in windows:
            for secret_type, pattern, min_entropy in _SECRET_SPECS:
                for match in pattern.finditer(window):
                    raw_val = match.group(1)
                    if _is_placeholder(raw_val):
                        continue
                    if min_entropy > 0:
                        core = raw_val.split("_", 2)[-1] if raw_val.startswith(("sk_live_", "github_pat_")) else raw_val
                        if _shannon_entropy(core) < min_entropy:
                            continue
                    masked = mask_secret(raw_val)
                    key = (secret_type, masked)
                    if key in seen_secrets:
                        continue
                    seen_secrets.add(key)

                    start = max(0, match.start() - 45)
                    end = min(len(window), match.end() + 45)
                    snippet = window[start:end].replace(raw_val, masked).strip()[:180]
                    prefix = masked.split("****", 1)[0].strip()
                    if secret_type == "private_key":
                        prefix = "BEGIN"
                    secrets.append(
                        {
                            "type": secret_type,
                            "masked_value": masked,
                            "js_url": js_url,
                            "line": line_idx,
                            "context": snippet,
                            "repro_cmd": f"curl -sL '{js_url}' | grep -n '{prefix}'",
                        }
                    )

    endpoints: list[str] = []
    seen_endpoints: set[str] = set()
    for match in _ENDPOINT_RE.finditer(js_text):
        ep = match.group(1).strip()
        if not ep or _STATIC_EXT_RE.search(ep) or len(ep) > 200:
            continue
        if ep not in seen_endpoints:
            seen_endpoints.add(ep)
            endpoints.append(ep)
            if len(endpoints) >= _MAX_ENDPOINTS:
                break

    buckets: list[str] = []
    seen_buckets: set[str] = set()
    for regex in (_S3_URL_RE, _GCS_URL_RE, _AZURE_BLOB_URL_RE, _FIREBASE_URL_RE):
        for m in regex.finditer(js_text):
            url = m.group(0).rstrip("/.,;\"'")
            if url not in seen_buckets:
                seen_buckets.add(url)
                buckets.append(url)

    source_maps: list[str] = []
    for raw_map in _SOURCEMAP_RE.findall(js_text[-4096:]):
        cleaned_map = raw_map.strip().strip("\"'")
        if not cleaned_map or cleaned_map.startswith("data:"):
            continue
        map_url = urljoin(js_url, cleaned_map)
        if map_url not in source_maps:
            source_maps.append(map_url)

    return {
        "secret_candidates": secrets,
        "hidden_endpoints": endpoints,
        "cloud_buckets": buckets,
        "source_map_candidates": source_maps,
    }


async def _fetch_limited_js(
    client: httpx.AsyncClient,
    url: str,
    max_bytes: int,
    timeout_seconds: float,
) -> str | None:
    try:
        async with client.stream(
            "GET",
            url,
            timeout=httpx.Timeout(max(1.0, timeout_seconds)),
            headers={"User-Agent": DEFAULT_USER_AGENT},
            follow_redirects=True,
        ) as resp:
            if resp.status_code != 200:
                return None
            chunks = bytearray()
            async for chunk in resp.aiter_bytes(chunk_size=16384):
                remaining = max_bytes - len(chunks)
                if remaining <= 0:
                    break
                chunks.extend(chunk[:remaining])
            text = bytes(chunks).decode(resp.encoding or "utf-8", errors="replace")
            ct = resp.headers.get("content-type", "")
            if is_html_content(ct, text):
                return None
            return text
    except Exception:
        return None


async def _verify_source_map(
    client: httpx.AsyncClient,
    map_url: str,
    timeout_seconds: float,
) -> bool:
    try:
        resp = await client.head(
            map_url,
            timeout=httpx.Timeout(max(1.0, timeout_seconds)),
            headers={"User-Agent": DEFAULT_USER_AGENT},
            follow_redirects=True,
        )
        if resp.status_code != 200:
            return False
        ct = resp.headers.get("content-type", "").lower()
        return "html" not in ct
    except Exception:
        return False


async def _verify_open_bucket(
    client: httpx.AsyncClient,
    bucket_url: str,
    timeout_seconds: float,
) -> dict[str, Any] | None:
    """Strictly verify publicly listable cloud buckets or readable Firebase RTDB."""
    low = bucket_url.lower()
    is_firebase = ".firebaseio.com" in low
    is_azure = ".blob.core.windows.net" in low
    probe_url = (
        f"{bucket_url.rstrip('/')}/.json?shallow=true"
        if is_firebase
        else (
            f"{bucket_url.rstrip('/')}?restype=container&comp=list"
            if is_azure and "comp=list" not in low
            else bucket_url
        )
    )
    try:
        async with client.stream(
            "GET",
            probe_url,
            timeout=httpx.Timeout(max(1.0, timeout_seconds)),
            headers={"User-Agent": DEFAULT_USER_AGENT},
            follow_redirects=True,
        ) as resp:
            if resp.status_code != 200:
                return None
            chunks = bytearray()
            async for chunk in resp.aiter_bytes(chunk_size=16384):
                if len(chunks) >= 32768:
                    break
                chunks.extend(chunk[: 32768 - len(chunks)])
            body = bytes(chunks).decode(resp.encoding or "utf-8", errors="replace")
    except Exception:
        return None

    if is_firebase:
        try:
            parsed = json.loads(body)
        except (TypeError, ValueError, json.JSONDecodeError):
            return None
        if not parsed:
            return None
        serialized = body.lower()
        if "permission denied" in serialized or (isinstance(parsed, dict) and "error" in parsed):
            return None
        return {
            "url": bucket_url,
            "provider": "Firebase RTDB",
            "repro_cmd": f"curl -sL '{probe_url}'",
        }

    if is_azure:
        if "<EnumerationResults" in body:
            return {
                "url": bucket_url,
                "provider": "Azure Blob",
                "repro_cmd": f"curl -sL '{probe_url}'",
            }
        return None

    if "<ListBucketResult" in body:
        provider = "GCS" if "storage.googleapis.com" in low else "AWS S3"
        return {
            "url": bucket_url,
            "provider": provider,
            "repro_cmd": f"curl -sL '{probe_url}'",
        }
    return None


async def collect_js_intel(
    client: httpx.AsyncClient,
    *,
    html_text: str,
    base_url: str,
    domain: str,
    max_js_files: int = 4,
    max_js_bytes: int = 524_288,
    probe_timeout: float = 5.0,
    is_safe_host_cb: Callable[[str], Awaitable[bool]] | None = None,
) -> dict[str, Any]:
    """Harvest scripts, redacted secrets, endpoints, source maps, and open buckets."""
    script_urls = extract_script_urls(html_text, base_url, domain, max_files=max_js_files)

    scripts_scanned: list[str] = []
    all_secrets: list[dict[str, Any]] = []
    seen_secret_keys: set[tuple[str, str]] = set()
    all_endpoints: list[str] = []
    seen_endpoints: set[str] = set()
    all_buckets: list[str] = []
    seen_buckets: set[str] = set()
    map_candidates: list[str] = []

    for script_url in script_urls:
        host = urlsplit(script_url).hostname or ""
        if is_safe_host_cb is not None and not await is_safe_host_cb(host):
            continue
        js_body = await _fetch_limited_js(client, script_url, max_bytes=max_js_bytes, timeout_seconds=probe_timeout)
        if not js_body:
            continue
        scripts_scanned.append(script_url)
        scan_res = scan_js_text(js_body, script_url)

        for s in scan_res["secret_candidates"]:
            k = (s["type"], s["masked_value"])
            if k not in seen_secret_keys:
                seen_secret_keys.add(k)
                all_secrets.append(s)

        for ep in scan_res["hidden_endpoints"]:
            if ep not in seen_endpoints and len(all_endpoints) < _MAX_ENDPOINTS:
                seen_endpoints.add(ep)
                all_endpoints.append(ep)

        for b in scan_res["cloud_buckets"]:
            if b not in seen_buckets:
                seen_buckets.add(b)
                all_buckets.append(b)

        for m in scan_res["source_map_candidates"]:
            if m not in map_candidates:
                map_candidates.append(m)

    # Also catch any inline <script> cloud bucket URLs from HTML directly if under cap.
    for regex in (_S3_URL_RE, _GCS_URL_RE, _AZURE_BLOB_URL_RE, _FIREBASE_URL_RE):
        for m in regex.finditer(html_text):
            url = m.group(0).rstrip("/.,;\"'")
            if url not in seen_buckets:
                seen_buckets.add(url)
                all_buckets.append(url)

    exposed_source_maps: list[str] = []
    for map_url in map_candidates[:_MAX_SOURCE_MAPS]:
        host = urlsplit(map_url).hostname or ""
        if is_safe_host_cb is not None and not await is_safe_host_cb(host):
            continue
        if await _verify_source_map(client, map_url, timeout_seconds=probe_timeout):
            exposed_source_maps.append(map_url)

    open_buckets: list[dict[str, Any]] = []
    for bucket_url in all_buckets[:_MAX_BUCKETS]:
        host = urlsplit(bucket_url).hostname or ""
        if is_safe_host_cb is not None and not await is_safe_host_cb(host):
            continue
        hit = await _verify_open_bucket(client, bucket_url, timeout_seconds=probe_timeout)
        if hit is not None:
            open_buckets.append(hit)

    return {
        "scripts_scanned": scripts_scanned,
        "exposed_source_maps": exposed_source_maps,
        "hidden_endpoints": all_endpoints,
        "cloud_buckets": all_buckets,
        "open_buckets": open_buckets,
        "secret_candidates": all_secrets,
    }
