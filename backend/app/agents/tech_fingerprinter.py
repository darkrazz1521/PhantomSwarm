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


_EDGE_TECH = frozenset(
    {
        "Cloudflare",
        "AWS CloudFront",
        "AWS S3",
        "Fastly",
        "Akamai",
        "Vercel",
        "Netlify",
        "Envoy",
        "Varnish",
    }
)
FINGERPRINT_RULES_VERSION = "3"


def _header_contains(headers: dict[str, str], name: str, needle: str) -> bool:
    return needle in headers.get(name, "").lower()


def _has_header(headers: dict[str, str], name: str) -> bool:
    return name in headers and bool(headers[name].strip())


def _meta_contains(meta_tags: dict[str, str], key: str, needle: str) -> bool:
    return needle in meta_tags.get(key, "").lower()


_META_TAG_RE = re.compile(
    r"""<meta\b[^>]*\bname\s*=\s*["']([^"']+)["'][^>]*\bcontent\s*=\s*["']([^"']+)["']""",
    re.IGNORECASE,
)
_META_TAG_REV_RE = re.compile(
    r"""<meta\b[^>]*\bcontent\s*=\s*["']([^"']+)["'][^>]*\bname\s*=\s*["']([^"']+)["']""",
    re.IGNORECASE,
)
_SEMVER_RE = r"[0-9]+(?:\.[0-9]+)+(?:[.\-_][0-9A-Za-z]+)?"


def _extract_meta_from_body(body_excerpt: str) -> dict[str, str]:
    """Extract meta tags directly from HTML body excerpt as a backup to meta_tags."""
    extracted: dict[str, str] = {}
    if not body_excerpt:
        return extracted
    for name, content in _META_TAG_RE.findall(body_excerpt[:16384]):
        extracted[name.strip().lower()] = content.strip()
    for content, name in _META_TAG_REV_RE.findall(body_excerpt[:16384]):
        extracted.setdefault(name.strip().lower(), content.strip())
    return extracted


def _merged_meta(meta_tags: dict[str, Any] | None, body_excerpt: str) -> dict[str, str]:
    merged = _extract_meta_from_body(body_excerpt)
    for k, v in (meta_tags or {}).items():
        if v is not None:
            merged[str(k).lower()] = str(v)
    return merged


_TECH_RULES: tuple[tuple[str, FingerprintRule], ...] = (
    (
        "Nginx",
        lambda h, m, b: _header_contains(h, "server", "nginx"),
    ),
    (
        "OpenResty",
        lambda h, m, b: _header_contains(h, "server", "openresty"),
    ),
    (
        "Apache",
        lambda h, m, b: _header_contains(h, "server", "apache")
        or _header_contains(h, "server", "httpd"),
    ),
    (
        "Microsoft IIS",
        lambda h, m, b: _header_contains(h, "server", "microsoft-iis")
        or _header_contains(h, "x-powered-by", "asp.net")
        or _has_header(h, "x-aspnet-version")
        or _has_header(h, "x-aspnetmvc-version"),
    ),
    (
        "LiteSpeed",
        lambda h, m, b: _header_contains(h, "server", "litespeed"),
    ),
    (
        "Caddy",
        lambda h, m, b: _header_contains(h, "server", "caddy"),
    ),
    (
        "Cloudflare",
        lambda h, m, b: _header_contains(h, "server", "cloudflare")
        or _has_header(h, "cf-ray")
        or _has_header(h, "cf-cache-status"),
    ),
    (
        "Fastly",
        lambda h, m, b: _has_header(h, "x-fastly-request-id")
        or _header_contains(h, "via", "fastly")
        or (_header_contains(h, "x-served-by", "cache-") and _has_header(h, "x-timer")),
    ),
    (
        "Akamai",
        lambda h, m, b: _has_header(h, "x-akamai-transformed")
        or _header_contains(h, "server", "akamaighost")
        or _header_contains(h, "x-cache", "akamai"),
    ),
    (
        "Vercel",
        lambda h, m, b: _header_contains(h, "server", "vercel")
        or _has_header(h, "x-vercel-id")
        or _has_header(h, "x-vercel-cache"),
    ),
    (
        "Netlify",
        lambda h, m, b: _header_contains(h, "server", "netlify")
        or _has_header(h, "x-nf-request-id"),
    ),
    (
        "Envoy",
        lambda h, m, b: _header_contains(h, "server", "envoy")
        or _has_header(h, "x-envoy-upstream-service-time"),
    ),
    (
        "Varnish",
        lambda h, m, b: _has_header(h, "x-varnish")
        or _header_contains(h, "via", "varnish"),
    ),
    (
        "Next.js",
        lambda h, m, b: _header_contains(h, "x-powered-by", "next.js")
        or _has_header(h, "x-nextjs-cache")
        or _has_header(h, "x-nextjs-matched-path")
        or _meta_contains(m, "generator", "next.js")
        or "/_next/static" in b
        or "/_next/image" in b
        or "__next_data__" in b
        or "self.__next_f" in b,
    ),
    (
        "Nuxt.js",
        lambda h, m, b: "__nuxt" in b
        or "/_nuxt/" in b
        or _meta_contains(m, "generator", "nuxt"),
    ),
    (
        "Gatsby",
        lambda h, m, b: _meta_contains(m, "generator", "gatsby")
        or "___gatsby" in b
        or "gatsby-chunk-mapping" in b
        or _has_header(h, "x-gatsby-cache"),
    ),
    (
        "SvelteKit",
        lambda h, m, b: "__sveltekit" in b or "/_app/immutable/" in b,
    ),
    (
        "Angular",
        lambda h, m, b: "ng-version=" in b or "ng-app=" in b,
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
        "Vue.js",
        lambda h, m, b: "__vue__" in b
        or "vue.runtime" in b
        or "vue.global" in b
        or ("data-v-" in b and "vue" in b),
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
        "Drupal",
        lambda h, m, b: _meta_contains(m, "generator", "drupal")
        or _header_contains(h, "x-generator", "drupal")
        or _has_header(h, "x-drupal-cache")
        or "sites/default/files/" in b,
    ),
    (
        "Shopify",
        lambda h, m, b: _has_header(h, "x-shopify-stage")
        or _has_header(h, "x-shopid")
        or "cdn.shopify.com" in b,
    ),
    (
        "Webflow",
        lambda h, m, b: _meta_contains(m, "generator", "webflow")
        or "website-files.com" in b
        or "data-wf-site=" in b,
    ),
    (
        "Contentful",
        lambda h, m, b: "ctfassets.net" in b or "cdn.contentful.com" in b,
    ),
    (
        "jQuery",
        lambda h, m, b: "jquery.min.js" in b or "/jquery-" in b or "jquery.js" in b,
    ),
    (
        "Bootstrap",
        lambda h, m, b: "bootstrap.min.css" in b
        or "bootstrap.min.js" in b
        or "bootstrap.bundle" in b,
    ),
    (
        "Express",
        lambda h, m, b: _header_contains(h, "x-powered-by", "express"),
    ),
    (
        "PHP",
        lambda h, m, b: _header_contains(h, "x-powered-by", "php")
        or _header_contains(h, "server", "php/"),
    ),
    (
        "Ruby on Rails",
        lambda h, m, b: _header_contains(h, "x-powered-by", "phusion passenger")
        or ("csrf-param" in b and "csrf-token" in b and "authenticity_token" in b),
    ),
    (
        "Django",
        lambda h, m, b: "csrfmiddlewaretoken" in b
        or _header_contains(h, "set-cookie", "csrftoken="),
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

_HEADER_VERSION_PATTERNS: dict[str, tuple[tuple[str, re.Pattern[str]], ...]] = {
    "Nginx": (("server", re.compile(rf"nginx/({_SEMVER_RE})", re.I)),),
    "OpenResty": (("server", re.compile(rf"openresty/({_SEMVER_RE})", re.I)),),
    "Apache": (("server", re.compile(rf"(?:apache|httpd)/({_SEMVER_RE})", re.I)),),
    "Microsoft IIS": (
        ("server", re.compile(rf"microsoft-iis/({_SEMVER_RE})", re.I)),
        ("x-aspnet-version", re.compile(rf"^({_SEMVER_RE})$", re.I)),
        ("x-aspnetmvc-version", re.compile(rf"^({_SEMVER_RE})$", re.I)),
    ),
    "LiteSpeed": (("server", re.compile(rf"litespeed/({_SEMVER_RE})", re.I)),),
    "Caddy": (("server", re.compile(rf"caddy/v?({_SEMVER_RE})", re.I)),),
    "Envoy": (("server", re.compile(rf"envoy/({_SEMVER_RE})", re.I)),),
    "Next.js": (("x-powered-by", re.compile(rf"next\.js(?:\s+|/|@)v?({_SEMVER_RE})", re.I)),),
    "Express": (("x-powered-by", re.compile(rf"express(?:\s+|/|@)v?({_SEMVER_RE})", re.I)),),
    "PHP": (
        ("x-powered-by", re.compile(rf"php/({_SEMVER_RE})", re.I)),
        ("server", re.compile(rf"php/({_SEMVER_RE})", re.I)),
    ),
    "Drupal": (("x-generator", re.compile(rf"drupal\s*([0-9]+(?:\.[0-9]+)*)", re.I)),),
}

_META_VERSION_PATTERNS: dict[str, re.Pattern[str]] = {
    "WordPress": re.compile(r"wordpress\s*v?([0-9]+(?:\.[0-9]+)+[\w.\-]*)", re.I),
    "Next.js": re.compile(r"next\.js\s*v?([0-9]+(?:\.[0-9]+)+[\w.\-]*)", re.I),
    "Nuxt.js": re.compile(r"nuxt(?:\.js)?\s*v?([0-9]+(?:\.[0-9]+)+[\w.\-]*)", re.I),
    "Gatsby": re.compile(r"gatsby\s*v?([0-9]+(?:\.[0-9]+)+[\w.\-]*)", re.I),
    "Drupal": re.compile(r"drupal\s*([0-9]+(?:\.[0-9]+)*)", re.I),
    "React": re.compile(r"react\s*v?([0-9]+(?:\.[0-9]+)+[\w.\-]*)", re.I),
}

_BODY_VERSION_PATTERNS: dict[str, tuple[re.Pattern[str], ...]] = {
    "WordPress": (
        re.compile(rf"(?:wp-includes|wp-content)/[^\"'\s>]*[?&]ver=({_SEMVER_RE})", re.I),
    ),
    "Next.js": (
        re.compile(rf"next(?:\.js)?(?:@|/|-)v?({_SEMVER_RE})", re.I),
        re.compile(rf"""['"]next(?:Version)?['"]\s*:\s*['"][\^~]?({_SEMVER_RE})['"]""", re.I),
    ),
    "Nuxt.js": (
        re.compile(rf"nuxt(?:@|/|-)v?({_SEMVER_RE})", re.I),
    ),
    "React": (
        re.compile(rf"react(?:-dom)?(?:@|/|-)v?({_SEMVER_RE})", re.I),
        re.compile(rf"react[^\"'\s>]*[?&](?:ver|v)=({_SEMVER_RE})", re.I),
    ),
    "Angular": (
        re.compile(rf"ng-version=[\"']({_SEMVER_RE})[\"']", re.I),
    ),
    "Vue.js": (
        re.compile(rf"vue(?:@|/|-)v?({_SEMVER_RE})", re.I),
        re.compile(rf"vue[^\"'\s>]*[?&](?:ver|v)=({_SEMVER_RE})", re.I),
    ),
    "jQuery": (
        re.compile(rf"jquery[-.@]v?({_SEMVER_RE})(?:\.min)?\.js", re.I),
        re.compile(rf"jquery[^\"'\s>]*[?&](?:ver|v)=({_SEMVER_RE})", re.I),
    ),
    "Bootstrap": (
        re.compile(rf"bootstrap[-.@/]v?({_SEMVER_RE})", re.I),
        re.compile(rf"bootstrap[^\"'\s>]*[?&](?:ver|v)=({_SEMVER_RE})", re.I),
    ),
}

_HEADER_EVIDENCE_NEEDLES: dict[str, tuple[str, ...]] = {
    "Nginx": ("nginx",),
    "OpenResty": ("openresty",),
    "Apache": ("apache", "httpd"),
    "Microsoft IIS": ("microsoft-iis", "asp.net"),
    "LiteSpeed": ("litespeed",),
    "Caddy": ("caddy",),
    "Cloudflare": ("cloudflare",),
    "Fastly": ("fastly", "cache-"),
    "Akamai": ("akamai",),
    "Vercel": ("vercel",),
    "Netlify": ("netlify",),
    "Envoy": ("envoy",),
    "Varnish": ("varnish",),
    "Next.js": ("next.js",),
    "WordPress": ("wp-json", "api.w.org", "xmlrpc.php", "wordpress"),
    "Drupal": ("drupal",),
    "Express": ("express",),
    "PHP": ("php",),
    "Ruby on Rails": ("passenger",),
    "Django": ("csrftoken=",),
    "AWS S3": ("amazons3",),
    "AWS CloudFront": ("cloudfront",),
}

_HEADER_NAME_EVIDENCE: dict[str, tuple[str, ...]] = {
    "Microsoft IIS": ("x-aspnet-version", "x-aspnetmvc-version"),
    "Cloudflare": ("cf-ray", "cf-cache-status"),
    "Fastly": ("x-fastly-request-id",),
    "Akamai": ("x-akamai-transformed",),
    "Vercel": ("x-vercel-id", "x-vercel-cache"),
    "Netlify": ("x-nf-request-id",),
    "Envoy": ("x-envoy-upstream-service-time",),
    "Varnish": ("x-varnish",),
    "Next.js": ("x-nextjs-cache", "x-nextjs-matched-path"),
    "Gatsby": ("x-gatsby-cache",),
    "Drupal": ("x-drupal-cache",),
    "Shopify": ("x-shopify-stage", "x-shopid"),
    "AWS S3": ("x-amz-request-id", "x-amz-id-2"),
    "AWS CloudFront": ("x-amz-cf-id", "x-amz-cf-pop"),
}

_BODY_EVIDENCE_MARKERS: dict[str, tuple[str, ...]] = {
    "Next.js": ("/_next/static", "/_next/image", "__next_data__", "self.__next_f"),
    "Nuxt.js": ("__nuxt", "/_nuxt/"),
    "Gatsby": ("___gatsby", "gatsby-chunk-mapping"),
    "SvelteKit": ("__sveltekit", "/_app/immutable/"),
    "Angular": ("ng-version=", "ng-app="),
    "React": ("data-reactroot", "__react_devtools", "react-dom", "react.production.min.js"),
    "Vue.js": ("__vue__", "vue.runtime", "vue.global", "data-v-"),
    "WordPress": ("wp-content/", "wp-includes/"),
    "Drupal": ("sites/default/files/",),
    "Shopify": ("cdn.shopify.com",),
    "Webflow": ("website-files.com", "data-wf-site="),
    "Contentful": ("ctfassets.net", "cdn.contentful.com"),
    "jQuery": ("jquery.min.js", "/jquery-", "jquery.js"),
    "Bootstrap": ("bootstrap.min.css", "bootstrap.min.js", "bootstrap.bundle"),
    "Ruby on Rails": ("authenticity_token",),
    "Django": ("csrfmiddlewaretoken",),
}


def _extract_version(
    tech_name: str,
    normalized_headers: dict[str, str],
    normalized_meta: dict[str, str],
    body: str,
) -> tuple[str | None, str | None]:
    """Extract version from isolated header, meta, and body sources (never cross-header joined)."""
    for header_name, pattern in _HEADER_VERSION_PATTERNS.get(tech_name, ()):
        val = normalized_headers.get(header_name)
        if val:
            match = pattern.search(val)
            if match and match.lastindex:
                return match.group(1), f"header:{header_name}"

    meta_pattern = _META_VERSION_PATTERNS.get(tech_name)
    if meta_pattern:
        gen_val = normalized_meta.get("generator")
        if gen_val:
            match = meta_pattern.search(gen_val)
            if match and match.lastindex:
                return match.group(1), "meta:generator"

    for pattern in _BODY_VERSION_PATTERNS.get(tech_name, ()):
        match = pattern.search(body[:16384])
        if match and match.lastindex:
            return match.group(1), "body:asset_url"

    return None, None


def _collect_evidence(
    tech_name: str,
    normalized_headers: dict[str, str],
    normalized_meta: dict[str, str],
    body_lower: str,
    version_source: str | None,
) -> list[str]:
    evidence: list[str] = []
    for hdr in _HEADER_NAME_EVIDENCE.get(tech_name, ()):
        if _has_header(normalized_headers, hdr):
            evidence.append(f"header:{hdr}")
    needles = _HEADER_EVIDENCE_NEEDLES.get(tech_name, ())
    if needles:
        for k, v in normalized_headers.items():
            v_low = v.lower()
            if any(needle in v_low for needle in needles):
                tag = f"header:{k}"
                if tag not in evidence:
                    evidence.append(tag)
    if _meta_contains(normalized_meta, "generator", tech_name.lower().rstrip(".js")):
        evidence.append("meta:generator")
    for marker in _BODY_EVIDENCE_MARKERS.get(tech_name, ()):
        if marker in body_lower:
            evidence.append(f"body:{marker}")
            break
    if version_source and version_source not in evidence:
        evidence.append(version_source)
    if not evidence:
        evidence.append("html/meta marker")
    return evidence[:3]


def fingerprint_asset_metadata(
    headers: dict[str, Any] | None,
    meta_tags: dict[str, Any] | None = None,
    body_excerpt: str | None = None,
) -> list[str]:
    """Identify technologies passively from stored headers, meta tags, and body snippet."""
    norm_headers = {
        str(k).lower(): str(v) for k, v in (headers or {}).items() if v is not None
    }
    body = body_excerpt or ""
    norm_meta = _merged_meta(meta_tags, body)
    body_lower = body.lower()

    detected: list[str] = []
    for tech_name, matcher in _TECH_RULES:
        if matcher(norm_headers, norm_meta, body_lower):
            detected.append(tech_name)

    return sorted(set(detected))


def fingerprint_details(
    headers: dict[str, Any] | None,
    meta_tags: dict[str, Any] | None = None,
    body_excerpt: str | None = None,
) -> list[dict[str, Any]]:
    """Return evidence-bearing fingerprints; edge detections cannot drive CVE matches."""
    normalized_headers = {str(k).lower(): str(v) for k, v in (headers or {}).items() if v is not None}
    body = body_excerpt or ""
    normalized_meta = _merged_meta(meta_tags, body)
    body_lower = body.lower()
    details: list[dict[str, Any]] = []
    for name in fingerprint_asset_metadata(normalized_headers, normalized_meta, body):
        version, version_source = _extract_version(name, normalized_headers, normalized_meta, body)
        evidence = _collect_evidence(name, normalized_headers, normalized_meta, body_lower, version_source)
        category = "edge" if name in _EDGE_TECH else "application"
        confidence = "medium" if name in {"React", "jQuery", "Bootstrap"} else "high"
        details.append(
            {
                "name": name,
                "category": category,
                "confidence": confidence,
                "version": version,
                "evidence": evidence,
            }
        )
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
