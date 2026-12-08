"""Application configuration powered by pydantic-settings."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_ENV_FILE = Path(__file__).resolve().parents[1] / ".env"


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables or a local .env file."""

    MONGO_URI: str = ""
    MONGO_DB_NAME: str = "phantomswarm"
    CRON_SECRET: str = ""
    ADMIN_USERNAME: str = "admin"
    ADMIN_PASSWORD: str = ""
    JWT_EXPIRE_HOURS: int = 168

    HACKERONE_TARGETS_URL: str = (
        "https://raw.githubusercontent.com/arkadiyt/bounty-targets-data/main/data/hackerone_data.json"
    )
    BUGCROWD_TARGETS_URL: str = (
        "https://raw.githubusercontent.com/arkadiyt/bounty-targets-data/main/data/bugcrowd_data.json"
    )

    # Dynamic Hunting Preferences (runtime overridable in swarm_config._id="hunting_preferences")
    BOUNTY_ONLY_MODE: bool = True
    ENABLE_LOW_VALUE_HEADER_FINDINGS: bool = False
    ENABLE_DEEP_RECON_PROBES: bool = True

    # Squad 1 settings
    PROGRAMS_PER_TICK: int = 10
    PROGRAM_SOURCE_MAX_RETRIES: int = 2
    PROGRAM_SOURCE_RETRY_BASE_SECONDS: float = 0.25
    PROGRAM_SOURCE_MAX_BYTES: int = 25 * 1024 * 1024
    MAX_PROGRAMS_TO_PARSE_PER_TICK: int = 25
    DOMAINS_PER_TICK: int = 2
    HACKERTARGET_TIMEOUT_SECONDS: float = 10.0
    HACKERTARGET_RATE_LIMIT_SECONDS: float = 1.0
    CRT_SH_TIMEOUT_SECONDS: float = 6.0
    CRT_SH_RATE_LIMIT_SECONDS: float = 1.0
    CRT_SH_MAX_RETRIES: int = 1
    SUBDOMAIN_SOURCE_MAX_RETRIES: int = 2
    SUBDOMAIN_SOURCE_RETRY_BASE_SECONDS: float = 0.5
    SUBDOMAIN_RESPONSE_MAX_BYTES: int = 2 * 1024 * 1024
    MAX_CRT_RECORDS_PER_DOMAIN: int = 2_000
    MAX_SUBDOMAINS_PER_DOMAIN: int = 1_000
    SCOPE_LEASE_SECONDS: int = 120
    MAX_ASSET_CANDIDATES_PER_TICK: int = 2_000
    HTTP_TIMEOUT_SECONDS: float = 20.0

    # Squad 2 settings
    HTTP_PROBE_TIMEOUT_SECONDS: float = 8.0
    DOH_TIMEOUT_SECONDS: float = 4.0
    CORS_PROBE_TIMEOUT_SECONDS: float = 5.0
    ARTIFACT_PROBE_TIMEOUT_SECONDS: float = 5.0
    MAX_JS_FILES_PER_ASSET: int = 4
    MAX_JS_BYTES: int = 524_288
    MAX_ASSETS_PER_TICK: int = 10
    MAX_FINGERPRINT_ASSETS_PER_TICK: int = 50
    MAX_PROBE_BYTES: int = 102400  # 100 KB
    MAX_CONCURRENT_PROBES: int = 3
    HTTP_PROBE_MAX_REDIRECTS: int = 3
    HTTP_PROBE_MAX_RETRIES: int = 3
    HTTP_ENFORCE_DNS_SAFETY: bool = True
    ARCHIVE_ASSETS_PER_TICK: int = 2
    WAYBACK_LIMIT: int = 50
    WAYBACK_TIMEOUT_SECONDS: float = 5.0
    WAYBACK_MAX_CONCURRENT_REQUESTS: int = 2
    WAYBACK_MAX_RETRIES: int = 2
    WAYBACK_RETRY_BASE_SECONDS: float = 0.5
    WAYBACK_RESPONSE_MAX_BYTES: int = 1 * 1024 * 1024
    WAYBACK_SAMPLE_PATHS_LIMIT: int = 20
    WAYBACK_SUCCESS_REFRESH_HOURS: int = 168
    WAYBACK_LEASE_SECONDS: int = 120
    CHANGE_DETECTOR_MAX_ASSETS_PER_TICK: int = 100
    CHANGE_CHECK_INTERVAL_MINUTES: int = 60
    CHANGE_LEASE_SECONDS: int = 120
    CHANGE_CONFIRMATIONS: int = 1
    CHANGE_HISTORY_LIMIT: int = 20
    CHANGE_INCLUDE_BODY_HASH: bool = False

    # Squad 3 settings
    CVE_FEED_URL: str = "https://api.github.com/advisories?per_page=20&severity=high"
    CVE_FALLBACK_KEV_URL: str = (
        "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"
    )
    CVE_FALLBACK_KEV_LIMIT: int = 20
    CVE_REFRESH_HOURS: int = 6
    CVE_MAX_ADVISORIES_PER_TICK: int = 100
    CVE_MAX_PAGES: int = 2
    CVE_MAX_RETRIES: int = 2
    CVE_RETRY_BASE_SECONDS: float = 0.5
    CVE_RESPONSE_MAX_BYTES: int = 4 * 1024 * 1024
    MAX_CVE_MATCH_ASSETS_PER_TICK: int = 500
    MAX_CVE_MATCH_ADVISORIES_PER_TICK: int = 200
    CVE_MATCH_REQUIRE_VERSION: bool = False
    CVE_UNCONFIRMED_MAX_PER_TECH: int = 3
    MAX_POSTURE_ASSETS_PER_TICK: int = 100
    POSTURE_AUDIT_REQUIRE_HTTPS: bool = True
    POSTURE_AUDIT_SUCCESS_STATUS_ONLY: bool = True
    POSTURE_AUDIT_ALLOW_AUTH_STATUSES: bool = True
    POSTURE_REPORT_WILDCARD_CORS_WITHOUT_CREDENTIALS: bool = False
    POSTURE_REPORT_MISSING_REFERRER_POLICY: bool = False
    POSTURE_CLOSE_RESOLVED_RAW_FINDINGS: bool = True
    GITHUB_TOKEN: str = ""
    MAX_FINDINGS_PER_TICK: int = 5
    LLM_API_KEY: str = ""
    LLM_API_URL: str = "https://api.groq.com/openai/v1/chat/completions"
    LLM_MODEL: str = "openai/gpt-oss-20b"
    LLM_TIMEOUT_SECONDS: float = 10.0
    MAX_CONCURRENT_LLM_TRIAGE: int = 2
    LLM_MAX_RETRIES: int = 2
    LLM_RETRY_BASE_SECONDS: float = 0.5
    LLM_RESPONSE_MAX_BYTES: int = 128 * 1024
    LLM_PROMPT_EVIDENCE_MAX_CHARS: int = 6_000

    # Squad 4 & Dashboard settings
    MAX_REPORTS_PER_TICK: int = 5
    MAX_REPORT_EVIDENCE_CHARS: int = 16_000
    MAX_REMEDIATION_FINDINGS_PER_TICK: int = 50
    MAX_CONCURRENT_LLM_REMEDIATION: int = 2
    MAX_SEVERITY_FINDINGS_PER_TICK: int = 50
    UNCONFIRMED_CVE_SCORE_CAP: float = 6.4
    TELEGRAM_BOT_TOKEN: str = ""
    TELEGRAM_CHAT_ID: str = ""
    TELEGRAM_MIN_SEVERITY: str = "low"
    MAX_TELEGRAM_ALERTS_PER_TICK: int = 10
    TELEGRAM_TIMEOUT_SECONDS: float = 5.0
    TELEGRAM_MAX_RETRIES: int = 2
    TELEGRAM_RETRY_BASE_SECONDS: float = 0.5
    TELEGRAM_LEASE_SECONDS: int = 120
    TELEGRAM_ALERT_UNCONFIRMED_CVES: bool = False
    TELEGRAM_MAX_MESSAGE_CHARS: int = 3_500
    CORS_ORIGINS: str = "*"

    LOG_LEVEL: str = "INFO"

    model_config = SettingsConfigDict(
        env_file=(str(_BACKEND_ENV_FILE), ".env"),
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
