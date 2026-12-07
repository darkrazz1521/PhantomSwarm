"""Shared domain parsing, validation, and out-of-scope matching helpers."""

from __future__ import annotations

import ipaddress
import re
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

_LABEL_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
_TLD_RE = re.compile(r"^(?:[a-z]{2,63}|xn--[a-z0-9]{2,59})$")

# Asset types explicitly unrelated to web/DNS domains.
NON_DOMAIN_ASSET_TYPES: frozenset[str] = frozenset(
    {
        "CIDR",
        "IP_ADDRESS",
        "GOOGLE_PLAY_APP_ID",
        "APPLE_STORE_APP_ID",
        "WINDOWS_APP_STORE_APP_ID",
        "TESTFLIGHT",
        "OTHER_APK",
        "OTHER_IPA",
        "ANDROID",
        "IOS",
        "SOURCE_CODE",
        "DOWNLOADABLE_EXECUTABLES",
        "EXECUTABLE",
        "BINARY",
        "HARDWARE",
        "SMART_CONTRACT",
        "AI_MODEL",
        "OTHER",
    }
)

# Common file extensions that can mimic domain.tld strings when unlabelled.
_NON_DOMAIN_EXTENSIONS: frozenset[str] = frozenset(
    {
        "apk",
        "bin",
        "csv",
        "deb",
        "dmg",
        "exe",
        "gz",
        "ipa",
        "jar",
        "jpeg",
        "jpg",
        "json",
        "msi",
        "pdf",
        "png",
        "rpm",
        "svg",
        "tar",
        "txt",
        "war",
        "xml",
        "zip",
    }
)

# Multi-label public suffixes / shared hosting roots that must never be crawled as a single root.
_PUBLIC_SUFFIXES: frozenset[str] = frozenset(
    {
        "ac.uk",
        "appspot.com",
        "azurewebsites.net",
        "cloudfront.net",
        "co.in",
        "co.jp",
        "co.nz",
        "co.uk",
        "co.za",
        "com.au",
        "com.br",
        "com.cn",
        "com.mx",
        "com.sg",
        "github.io",
        "gitlab.io",
        "gov.uk",
        "herokuapp.com",
        "ne.jp",
        "net.au",
        "netlify.app",
        "or.jp",
        "org.au",
        "org.uk",
        "pages.dev",
        "s3.amazonaws.com",
        "vercel.app",
        "workers.dev",
    }
)


@dataclass(frozen=True, slots=True)
class ParsedDomain:
    """Normalized representation of a domain or wildcard pattern."""

    domain: str
    is_wildcard: bool
    pattern: str


def extract_scope_entry(raw_entry: Any) -> tuple[str | None, str | None]:
    """Extract (target_string, asset_type) from a HackerOne/Bugcrowd scope item."""
    if isinstance(raw_entry, str):
        return raw_entry.strip() or None, None

    if not isinstance(raw_entry, dict):
        return None, None

    asset_type = raw_entry.get("asset_type") or raw_entry.get("type")
    if isinstance(asset_type, str):
        asset_type = asset_type.strip().upper()
    else:
        asset_type = None

    for key in ("asset_identifier", "target", "uri", "domain", "name"):
        val = raw_entry.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip(), asset_type

    return None, asset_type


def is_valid_domain(domain: str) -> bool:
    """Validate that a normalized string is a valid non-IP, non-public-suffix FQDN."""
    if not domain or len(domain) > 253 or "." not in domain:
        return False

    try:
        ipaddress.ip_address(domain)
        return False
    except ValueError:
        pass

    if "/" in domain:
        try:
            ipaddress.ip_network(domain, strict=False)
            return False
        except ValueError:
            return False

    if domain in _PUBLIC_SUFFIXES:
        return False

    labels = domain.split(".")
    if len(labels) < 2:
        return False

    if not all(_LABEL_RE.match(label) for label in labels):
        return False

    tld = labels[-1]
    if not _TLD_RE.match(tld) or tld in _NON_DOMAIN_EXTENSIONS:
        return False

    return True


def _strip_host_and_path(raw_target: str) -> tuple[str, str]:
    """Extract raw host (preserving wildcard prefix) and path from a URL or bare host."""
    text = raw_target.strip()
    if "://" in text:
        parts = urlsplit(text)
        host = parts.netloc
        path = parts.path or ""
    else:
        # Handle host:port/path without scheme
        slash_idx = text.find("/")
        if slash_idx != -1:
            host = text[:slash_idx]
            path = text[slash_idx:]
        else:
            host = text
            path = ""

    # Strip optional userinfo and port
    if "@" in host:
        host = host.rsplit("@", 1)[-1]
    if ":" in host and not host.startswith("["):
        host = host.split(":", 1)[0]

    return host.strip().lower().rstrip("."), path.strip()


def parse_domain_target(
    raw_target: str,
    *,
    asset_type: str | None = None,
    require_domain_wide: bool = False,
) -> ParsedDomain | None:
    """Parse a raw scope identifier into a clean ParsedDomain or return None."""
    if asset_type and asset_type.upper() in NON_DOMAIN_ASSET_TYPES:
        return None

    if not raw_target or not isinstance(raw_target, str):
        return None

    cleaned = raw_target.strip()
    if not cleaned or any(ch.isspace() for ch in cleaned):
        return None

    host, path = _strip_host_and_path(cleaned)
    if not host:
        return None

    # For out_of_scope domain rules, do not exclude an entire domain when only a specific subpath is excluded.
    if require_domain_wide and path not in ("", "/", "/*"):
        return None

    is_wildcard = False
    while host.startswith("*."):
        is_wildcard = True
        host = host[2:]

    # Reject partial-label or internal wildcards like "api-*.example.com" for clean root extraction,
    # unless handled separately as glob patterns.
    if "*" in host:
        return None

    if not is_valid_domain(host):
        return None

    pattern = f"*.{host}" if is_wildcard else host
    return ParsedDomain(domain=host, is_wildcard=is_wildcard, pattern=pattern)


def parse_out_of_scope_pattern(
    raw_target: str,
    *,
    asset_type: str | None = None,
) -> str | None:
    """Parse an out_of_scope target into a normalized domain or glob pattern."""
    parsed = parse_domain_target(raw_target, asset_type=asset_type, require_domain_wide=True)
    if parsed is not None:
        return parsed.pattern

    if asset_type and asset_type.upper() in NON_DOMAIN_ASSET_TYPES:
        return None

    cleaned = raw_target.strip()
    if not cleaned or any(ch.isspace() for ch in cleaned):
        return None

    host, path = _strip_host_and_path(cleaned)
    if path not in ("", "/", "/*") or "*" not in host:
        return None

    # Validate glob host loosely: labels made of [a-z0-9-*] with >=2 labels and valid TLD.
    labels = host.split(".")
    if len(labels) < 2:
        return None
    if not _TLD_RE.match(labels[-1]):
        return None
    if not all(re.match(r"^[a-z0-9*-]+$", lbl) for lbl in labels):
        return None

    return host


def matches_out_of_scope(domain: str, out_patterns: Iterable[str]) -> bool:
    """Return True if a normalized domain matches any out-of-scope pattern."""
    candidate = domain.strip().lower().rstrip(".")
    if not candidate:
        return False

    for raw_pattern in out_patterns:
        pattern = raw_pattern.strip().lower().rstrip(".")
        if not pattern:
            continue

        if pattern.startswith("*."):
            base = pattern[2:]
            if candidate == base or candidate.endswith(f".{base}"):
                return True
        elif "*" in pattern:
            regex = "^" + re.escape(pattern).replace(r"\*", r"[^.]+") + "$"
            if re.match(regex, candidate):
                return True
            # Also block subdomains under a matched glob rule.
            sub_regex = r"^.*\." + re.escape(pattern).replace(r"\*", r"[^.]+") + "$"
            if re.match(sub_regex, candidate):
                return True
        else:
            if candidate == pattern or candidate.endswith(f".{pattern}"):
                return True

    return False


def normalize_crt_hostname(raw_name: str) -> str | None:
    """Normalize a single hostname entry returned by crt.sh."""
    if not raw_name or not isinstance(raw_name, str):
        return None

    host = raw_name.strip().lower().rstrip(".")
    while host.startswith("*."):
        host = host[2:]

    if not host or "*" in host or "@" in host or any(ch.isspace() for ch in host):
        return None

    if not is_valid_domain(host):
        return None

    return host


normalize_hostname = normalize_crt_hostname
