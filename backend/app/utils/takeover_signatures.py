"""Curated passive subdomain takeover signature registry (can-i-take-over-xyz derived)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class TakeoverProvider:
    """Signature specification requiring CNAME match plus body or NXDOMAIN proof."""

    name: str
    cname_patterns: tuple[str, ...]
    body_signatures: tuple[str, ...] = ()
    nxdomain_takeover: bool = False


TAKEOVER_PROVIDERS: tuple[TakeoverProvider, ...] = (
    TakeoverProvider(
        name="GitHub Pages",
        cname_patterns=("github.io", "github.map.fastly.net"),
        body_signatures=("there isn't a github pages site here",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="AWS S3",
        cname_patterns=("s3.amazonaws.com", "s3-website"),
        body_signatures=("nosuchbucket", "the specified bucket does not exist"),
        nxdomain_takeover=True,
    ),
    TakeoverProvider(
        name="Heroku",
        cname_patterns=("herokudns.com", "herokuapp.com", "herokussl.com"),
        body_signatures=("no such app",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="Fastly",
        cname_patterns=("fastly.net", "fastlylb.net"),
        body_signatures=("fastly error: unknown domain",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="Pantheon",
        cname_patterns=("pantheonsite.io",),
        body_signatures=("404 error unknown site!",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="Shopify",
        cname_patterns=("shops.myshopify.com",),
        body_signatures=("sorry, this shop is currently unavailable.",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="Zendesk",
        cname_patterns=("zendesk.com",),
        body_signatures=("help center closed",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="Netlify",
        cname_patterns=("netlify.app", "netlify.com", "netlifyglobalcdn.com"),
        body_signatures=("not found - request id:",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="Surge.sh",
        cname_patterns=("surge.sh",),
        body_signatures=("project not found",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="Ghost",
        cname_patterns=("ghost.io",),
        body_signatures=("the thing you were looking for is no longer here",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="Bitbucket",
        cname_patterns=("bitbucket.io",),
        body_signatures=("repository not found",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="Unbounce",
        cname_patterns=("unbouncepages.com",),
        body_signatures=("the requested url was not found on this server",),
        nxdomain_takeover=False,
    ),
    TakeoverProvider(
        name="Azure",
        cname_patterns=(
            "azurewebsites.net",
            "cloudapp.net",
            "cloudapp.azure.com",
            "trafficmanager.net",
            "blob.core.windows.net",
            "azureedge.net",
        ),
        body_signatures=(),
        nxdomain_takeover=True,
    ),
    TakeoverProvider(
        name="AWS Elastic Beanstalk",
        cname_patterns=("elasticbeanstalk.com",),
        body_signatures=(),
        nxdomain_takeover=True,
    ),
)


def cname_matches_pattern(cname: str, pattern: str) -> bool:
    """Return True if normalized CNAME target matches the provider's domain pattern."""
    clean_cname = str(cname or "").strip().lower().rstrip(".")
    clean_pat = str(pattern or "").strip().lower().rstrip(".")
    if not clean_cname or not clean_pat:
        return False
    if clean_pat == "s3-website":
        return ".s3-website" in clean_cname or clean_cname.startswith(("s3-website.", "s3-website-"))
    return clean_cname == clean_pat or clean_cname.endswith(f".{clean_pat}")


def evaluate_takeover(
    cname_chain: list[str] | None,
    dns_status: int | None,
    body_excerpt: str | None,
) -> dict[str, Any] | None:
    """Dual-verify CNAME chain against body signatures or NXDOMAIN dangling rules."""
    chain = [str(hop).strip().lower().rstrip(".") for hop in (cname_chain or []) if str(hop).strip()]
    if not chain:
        return None

    body_lower = str(body_excerpt or "").lower()

    for cname in chain:
        for provider in TAKEOVER_PROVIDERS:
            if not any(cname_matches_pattern(cname, pat) for pat in provider.cname_patterns):
                continue

            if body_lower:
                for sig in provider.body_signatures:
                    if sig in body_lower:
                        return {
                            "provider": provider.name,
                            "matched_cname": cname,
                            "match_mode": "body_signature",
                            "matched_signature": sig,
                        }

            if provider.nxdomain_takeover and dns_status == 3:
                return {
                    "provider": provider.name,
                    "matched_cname": cname,
                    "match_mode": "dangling_nxdomain",
                    "matched_signature": "NXDOMAIN (DNS Status 3)",
                }

    return None
