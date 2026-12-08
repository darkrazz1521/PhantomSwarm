"""Wayback archived URL classifier for sensitive artifacts and manual Burp hunting hitlists."""

from __future__ import annotations

from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

_TOKEN_QUERY_KEYS = frozenset(
    {"access_token", "api_key", "apikey", "secret", "jwt", "token", "auth", "authorization", "password", "key"}
)

_SENSITIVE_FILE_SUFFIXES: tuple[str, ...] = (
    ".env",
    ".sql",
    ".bak",
    ".old",
    ".zip",
    ".tar.gz",
    ".log",
    ".yml",
    ".yaml",
    ".ds_store",
)
_SENSITIVE_FILENAMES: tuple[str, ...] = ("config.json", "phpinfo.php")
_SENSITIVE_PATH_TOKENS: tuple[str, ...] = ("backup", "dump", "/.env")

_SSRF_REDIRECT_KEYS = frozenset(
    {"url", "redirect", "next", "return", "return_url", "callback", "dest", "target", "continue", "goto"}
)
_IDOR_KEYS = frozenset(
    {"id", "user_id", "account_id", "org_id", "order_id", "invoice_id", "doc_id", "member_id", "profile_id"}
)
_FILE_PATH_KEYS = frozenset({"file", "path", "template", "page", "include", "download", "doc"})

_MAX_HUNTING_PER_CAT = 20
_MAX_SENSITIVE_URLS = 25


def sanitize_wayback_url(raw_url: str) -> tuple[str, list[str]]:
    """Return (url_with_redacted_secrets, lowercased_query_param_keys)."""
    parsed = urlsplit(raw_url.strip())
    pairs = parse_qsl(parsed.query, keep_blank_values=True)
    param_keys: list[str] = []
    redacted_pairs: list[tuple[str, str]] = []
    for k, v in pairs:
        k_low = k.lower()
        param_keys.append(k_low)
        redacted_pairs.append((k, "[REDACTED]" if k_low in _TOKEN_QUERY_KEYS else v))
    safe_query = urlencode(redacted_pairs) if redacted_pairs else ""
    safe_url = urlunsplit((parsed.scheme.lower(), (parsed.netloc or "").lower(), parsed.path or "/", safe_query, ""))
    return safe_url, param_keys


def classify_wayback_urls(raw_urls: list[str], expected_domain: str) -> dict[str, Any]:
    """Classify Wayback URLs into sensitive files, redacted token URLs, and hunting params."""
    domain = expected_domain.lower().rstrip(".")
    sensitive_files: list[str] = []
    seen_sensitive: set[str] = set()
    token_urls: list[str] = []
    seen_tokens: set[str] = set()

    hunting_params: dict[str, list[str]] = {
        "ssrf_redirect": [],
        "idor": [],
        "file_path": [],
    }
    seen_hunting: dict[str, set[str]] = {k: set() for k in hunting_params}

    for raw in raw_urls or []:
        parsed = urlsplit(str(raw).strip())
        host = (parsed.hostname or "").lower().rstrip(".")
        if parsed.scheme.lower() not in {"http", "https"} or not (host == domain or host.endswith(f".{domain}")):
            continue

        safe_url, keys = sanitize_wayback_url(raw)
        path_low = (parsed.path or "/").lower()
        basename = path_low.rsplit("/", 1)[-1]

        is_sensitive_file = (
            any(path_low.endswith(ext) for ext in _SENSITIVE_FILE_SUFFIXES)
            or basename in _SENSITIVE_FILENAMES
            or any(tok in path_low for tok in _SENSITIVE_PATH_TOKENS)
        )
        if is_sensitive_file and safe_url not in seen_sensitive and len(sensitive_files) < _MAX_SENSITIVE_URLS:
            seen_sensitive.add(safe_url)
            sensitive_files.append(safe_url)

        if any(k in _TOKEN_QUERY_KEYS for k in keys) and safe_url not in seen_tokens and len(token_urls) < _MAX_SENSITIVE_URLS:
            seen_tokens.add(safe_url)
            token_urls.append(safe_url)

        key_set = set(keys)
        if key_set & _SSRF_REDIRECT_KEYS and safe_url not in seen_hunting["ssrf_redirect"] and len(hunting_params["ssrf_redirect"]) < _MAX_HUNTING_PER_CAT:
            seen_hunting["ssrf_redirect"].add(safe_url)
            hunting_params["ssrf_redirect"].append(safe_url)
        if key_set & _IDOR_KEYS and safe_url not in seen_hunting["idor"] and len(hunting_params["idor"]) < _MAX_HUNTING_PER_CAT:
            seen_hunting["idor"].add(safe_url)
            hunting_params["idor"].append(safe_url)
        if key_set & _FILE_PATH_KEYS and safe_url not in seen_hunting["file_path"] and len(hunting_params["file_path"]) < _MAX_HUNTING_PER_CAT:
            seen_hunting["file_path"].add(safe_url)
            hunting_params["file_path"].append(safe_url)

    return {
        "sensitive_file_urls": sensitive_files,
        "token_urls": token_urls,
        "hunting_params": hunting_params,
        "live_sensitive_files": [],
    }
