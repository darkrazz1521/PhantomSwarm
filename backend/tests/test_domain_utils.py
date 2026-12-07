"""Unit tests for domain parsing and out-of-scope exclusion rules."""

from __future__ import annotations

from app.agents.domain_utils import matches_out_of_scope, normalize_crt_hostname, parse_domain_target
from app.agents.scope_parser import parse_program_scope


def test_parse_domain_target_handles_wildcards_urls_and_ports() -> None:
    parsed_wc = parse_domain_target("https://*.Example.COM:8443/v1/*", asset_type="WILDCARD")
    assert parsed_wc is not None
    assert parsed_wc.domain == "example.com"
    assert parsed_wc.is_wildcard is True
    assert parsed_wc.pattern == "*.example.com"

    parsed_url = parse_domain_target("https://api.example.com/graphql", asset_type="URL")
    assert parsed_url is not None
    assert parsed_url.domain == "api.example.com"
    assert parsed_url.is_wildcard is False


def test_parse_domain_target_rejects_non_domains_and_public_suffixes() -> None:
    assert parse_domain_target("10.0.0.0/24", asset_type="CIDR") is None
    assert parse_domain_target("com.example.app", asset_type="GOOGLE_PLAY_APP_ID") is None
    assert parse_domain_target("192.168.1.1") is None
    assert parse_domain_target("*.co.uk") is None
    assert parse_domain_target("*.herokuapp.com") is None
    assert parse_domain_target("All domains owned by Example") is None
    assert parse_domain_target("release.apk") is None


def test_parse_program_scope_strictly_excludes_out_of_scope() -> None:
    in_scope = [
        {"asset_identifier": "*.example.com", "asset_type": "WILDCARD"},
        {"asset_identifier": "api.example.com", "asset_type": "URL"},
        {"asset_identifier": "staging.example.com", "asset_type": "URL"},
        {"asset_identifier": "a.staging.example.com", "asset_type": "URL"},
        {"asset_identifier": "https://blocked.org/app", "asset_type": "URL"},
        {"asset_identifier": "portal.vendor.io", "asset_type": "URL"},
    ]
    out_of_scope = [
        {"asset_identifier": "staging.example.com", "asset_type": "URL"},
        {"asset_identifier": "*.vendor.io", "asset_type": "WILDCARD"},
        {"asset_identifier": "https://blocked.org/app", "asset_type": "URL"},
        {"asset_identifier": "https://example.com/unsubscribe", "asset_type": "URL"},
    ]

    clean_domains, out_patterns, excluded_count = parse_program_scope(in_scope, out_of_scope)
    extracted_names = [d.domain for d in clean_domains]

    # example.com stays (subpath /unsubscribe does not wipe out root wildcard),
    # api.example.com collapses under *.example.com,
    # staging.example.com + a.staging.example.com + portal.vendor.io + blocked.org are strictly excluded.
    assert extracted_names == ["example.com"]
    assert excluded_count == 4
    assert "staging.example.com" in out_patterns
    assert "*.vendor.io" in out_patterns


def test_matches_out_of_scope_patterns() -> None:
    patterns = ["staging.example.com", "*.internal.example.com", "dev-*.example.com"]
    assert matches_out_of_scope("staging.example.com", patterns) is True
    assert matches_out_of_scope("v2.staging.example.com", patterns) is True
    assert matches_out_of_scope("db.internal.example.com", patterns) is True
    assert matches_out_of_scope("internal.example.com", patterns) is False
    assert matches_out_of_scope("dev-1.example.com", patterns) is True
    assert matches_out_of_scope("api.example.com", patterns) is False
    assert matches_out_of_scope("notstaging.example.com", patterns) is False


def test_normalize_crt_hostname() -> None:
    assert normalize_crt_hostname("*.API.Example.COM.") == "api.example.com"
    assert normalize_crt_hostname("user@example.com") is None
    assert normalize_crt_hostname("127.0.0.1") is None


def test_path_limited_url_is_not_converted_to_domain_wide_scope() -> None:
    domains, _, _ = parse_program_scope(
        [{"asset_identifier": "https://example.com/allowed/path", "asset_type": "URL"}], []
    )
    assert domains == []
