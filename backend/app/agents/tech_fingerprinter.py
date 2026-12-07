"""Agent 6: Rule-based technology stack fingerprinter using stored HTTP metadata."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timezone
import hashlib
import json
import re
from typing import Any

from app.agents.base import BaseAgent

FingerprintRule = Callable[[dict[str, str], dict[str, str], str], bool]
FINGERPRINT_RULES_VERSION = "2"


def _header_contains(headers: dict[str, str], name: str, needle: str) -> bool:
    return needle in headers.get(name, "").lower()


def _has_header(headers: dict[str, str], name: str) -> bool:
    return name in headers and bool(headers[name].strip())


def _meta_contains(meta_tags: dict[str, str], key: str, needle: str) -> bool:
    return needle in meta_tags.get(key, "").lower()


_TECH_RULES: tuple[tuple[str, FingerprintRule], ...] = (
    (
        "Nginx",
        lambda h, m, b: _header_contains(h, "server", "nginx"),
    ),
    (
        "Apache",
        lambda h, m, b: _header_contains(h, "server", "apache")
        or _header_contains(h, "server", "httpd"),
    ),
    (
        "Cloudflare",
        lambda h, m, b: _header_contains(h, "server", "cloudflare")
        or _has_header(h, "cf-ray")
        or _has_header(h, "cf-cache-status"),
    ),
    (
        "Next.js",
        lambda h, m, b: _header_contains(h, "x-powered-by", "next.js")
        or _has_header(h, "x-nextjs-cache")
        or _has_header(h, "x-nextjs-matched-path")
        or _meta_contains(m, "generator", "next.js")
        or "/_next/static" in b
        or "__next_data__" in b,
    ),
    (
        "React",
        lambda h, m, b: "data-reactroot" in b
        or "__react_devtools" in b
        or "react-dom" in b
        or "react.production.min.js" in b
        or _meta_contains(m, "generator", "react"),
    ),
    (
        "WordPress",
        lambda h, m, b: _meta_contains(m, "generator", "wordpress")
        or _header_contains(h, "link", "wp-json")
        or _header_contains(h, "link", "api.w.org")
        or _header_contains(h, "x-pingback", "xmlrpc.php")
        or "wp-content/" in b
        or "wp-includes/" in b,
    ),
    (
        "Express",
        lambda h, m, b: _header_contains(h, "x-powered-by", "express"),
    ),
    (
        "AWS S3",
        lambda h, m, b: _has_header(h, "x-amz-request-id")
        or _has_header(h, "x-amz-id-2")
        or _header_contains(h, "server", "amazons3"),
    ),
    (
        "AWS CloudFront",
        lambda h, m, b: _has_header(h, "x-amz-cf-id")
        or _has_header(h, "x-amz-cf-pop")
        or _header_contains(h, "via", "cloudfront")
        or _header_contains(h, "server", "cloudfront")
        or _header_contains(h, "x-cache", "cloudfront"),
    ),
)

_EDGE_TECH = frozenset({"Cloudflare", "AWS CloudFront", "AWS S3"})
_VERSION_PATTERNS: dict[str, re.Pattern[str]] = {
    "Nginx": re.compile(r"nginx/?([0-9][\w.\-]+)?", re.I),
    "Apache": re.compile(r"(?:apache|httpd)/?([0-9][\w.\-]+)?", re.I),
    "WordPress": re.compile(r"wordpress\s*([0-9][\w.\-]+)?", re.I),
    "Next.js": re.compile(r"next\.js\s*([0-9][\w.\-]+)?", re.I),
}


def fingerprint_asset_metadata(
    headers: dict[str, Any] | None,
    meta_tags: dict[str, Any] | None = None,
    body_excerpt: str | None = None,
) -> list[str]:
    """Identify technologies passively from stored headers, meta tags, and body snippet."""
    norm_headers = {
        str(k).lower(): str(v) for k, v in (headers or {}).items() if v is not None
    }
    norm_meta = {
        str(k).lower(): str(v) for k, v in (meta_tags or {}).items() if v is not None
    }
    body_lower = (body_excerpt or "").lower()

    detected: list[str] = []
    for tech_name, matcher in _TECH_RULES:
        if matcher(norm_headers, norm_meta, body_lower):
            detected.append(tech_name)

    return sorted(set(detected))


def fingerprint_details(headers: dict[str, Any] | None, meta_tags: dict[str, Any] | None = None, body_excerpt: str | None = None) -> list[dict[str, Any]]:
    """Return evidence-bearing fingerprints; edge detections cannot drive CVE matches."""
    normalized_headers = {str(k).lower(): str(v) for k, v in (headers or {}).items() if v is not None}
    normalized_meta = {str(k).lower(): str(v) for k, v in (meta_tags or {}).items() if v is not None}
    body = body_excerpt or ""
    details: list[dict[str, Any]] = []
    for name in fingerprint_asset_metadata(normalized_headers, normalized_meta, body):
        evidence = [f"header:{key}" for key, value in normalized_headers.items() if name.lower().replace(" ", "")[:5] in value.lower().replace(" ", "")]
        if not evidence and name in {"Next.js", "React", "WordPress"}:
            evidence = ["html/meta marker"]
        category = "edge" if name in _EDGE_TECH else "application"
        confidence = "medium" if name == "React" else "high"
        raw = " ".join([*normalized_headers.values(), *normalized_meta.values(), body[:2048]])
        match = _VERSION_PATTERNS.get(name, re.compile("$^", re.I)).search(raw)
        details.append({"name": name, "category": category, "confidence": confidence, "version": match.group(1) if match and match.lastindex else None, "evidence": evidence[:3]})
    return details


def _metadata_hash(asset: dict[str, Any]) -> str:
    payload = {"headers": asset.get("headers") or {}, "meta": asset.get("meta_tags") or {}, "body": asset.get("body_excerpt") or ""}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()


class TechFingerprinterAgent(BaseAgent):
    """Applies rule-based fingerprinting on inspected assets and saves tech_stack."""

    name = "tech_fingerprinter"
    squad = "squad_2"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        inspected_domains = ctx.get("inspected_domains") or []

        if inspected_domains:
            query: dict[str, Any] = {
                "$or": [
                    {"domain": {"$in": inspected_domains}},
                    {"status": "inspected", "tech_fingerprinted_at": None},
                ]
            }
        else:
            query = {"status": "inspected", "tech_fingerprinted_at": None}

        assets = await self.db["assets"].find(query).sort([("inspected_at", 1), ("domain", 1)]).to_list(length=max(1, self.settings.MAX_FINGERPRINT_ASSETS_PER_TICK))
        now = datetime.now(timezone.utc)

        fingerprinted_count = 0
        with_tech_count = 0

        for asset in assets:
            metadata_hash = _metadata_hash(asset)
            if asset.get("metadata_hash") == metadata_hash and asset.get("fingerprint_rules_version") == FINGERPRINT_RULES_VERSION:
                continue
            has_metadata = bool(
                asset.get("headers") or asset.get("meta_tags") or asset.get("body_excerpt")
            )
            try:
                details = fingerprint_details(
                    headers=asset.get("headers"),
                    meta_tags=asset.get("meta_tags"),
                    body_excerpt=asset.get("body_excerpt"),
                )
                fingerprint_status = "ok" if details else ("no_match" if has_metadata else "no_metadata")
                fingerprint_error = None
            except (TypeError, ValueError) as exc:
                # A malformed historical document must not abort a whole batch.
                details = []
                fingerprint_status = "error"
                fingerprint_error = str(exc)[:300]
            tech_stack = [item["name"] for item in details]
            fingerprinted_count += 1
            if tech_stack:
                with_tech_count += 1

            await self.db["assets"].update_one(
                {"domain": asset["domain"]},
                {
                    "$set": {
                        "tech_stack": tech_stack,
                        "tech_fingerprints": details,
                        "metadata_hash": metadata_hash,
                        "fingerprint_rules_version": FINGERPRINT_RULES_VERSION,
                        "fingerprint_status": fingerprint_status,
                        "fingerprint_error": fingerprint_error,
                        "tech_fingerprinted_at": now,
                        "updated_at": now,
                    }
                },
            )

        return {
            "assets_fingerprinted": fingerprinted_count,
            "assets_with_tech": with_tech_count,
            "summary": (
                f"Fingerprinted {fingerprinted_count} inspected assets "
                f"({with_tech_count} matched tech rules)"
            ),
        }
