"""Agent 6: Rule-based technology stack fingerprinter using stored HTTP metadata."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any

from app.agents.base import BaseAgent

FingerprintRule = Callable[[dict[str, str], dict[str, str], str], bool]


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

        assets = await self.db["assets"].find(query).to_list(length=50)
        now = datetime.now(timezone.utc)

        fingerprinted_count = 0
        with_tech_count = 0

        for asset in assets:
            tech_stack = fingerprint_asset_metadata(
                headers=asset.get("headers"),
                meta_tags=asset.get("meta_tags"),
                body_excerpt=asset.get("body_excerpt"),
            )
            fingerprinted_count += 1
            if tech_stack:
                with_tech_count += 1

            await self.db["assets"].update_one(
                {"domain": asset["domain"]},
                {
                    "$set": {
                        "tech_stack": tech_stack,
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
