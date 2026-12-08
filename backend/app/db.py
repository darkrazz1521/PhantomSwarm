"""Async MongoDB connection management and index provisioning."""

from __future__ import annotations

import logging
from datetime import timezone
from typing import Any

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo.errors import ConfigurationError, OperationFailure

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

_client: AsyncIOMotorClient | None = None
_db: AsyncIOMotorDatabase | None = None


async def connect_db(settings: Settings | None = None) -> AsyncIOMotorDatabase:
    """Connect to MongoDB Atlas using MONGO_URI and ensure required indexes exist."""
    global _client, _db

    if _db is not None:
        return _db

    cfg = settings or get_settings()
    if not cfg.MONGO_URI or not cfg.MONGO_URI.strip():
        raise RuntimeError("MONGO_URI is not configured")

    client = AsyncIOMotorClient(
        cfg.MONGO_URI.strip(),
        maxPoolSize=10,
        minPoolSize=1,
        serverSelectionTimeoutMS=5000,
        connectTimeoutMS=5000,
        socketTimeoutMS=15000,
        retryWrites=True,
        tz_aware=True,
        tzinfo=timezone.utc,
    )

    try:
        database = client.get_default_database()
    except ConfigurationError:
        database = client[cfg.MONGO_DB_NAME]

    await database.command("ping")
    await ensure_indexes(database)

    _client = client
    _db = database
    logger.info("Connected to MongoDB database '%s'", database.name)
    return _db


async def ensure_indexes(db: Any) -> None:
    """Create required unique and query-performance indexes."""
    await db["assets"].create_index(
        [("domain", 1)],
        unique=True,
        name="idx_assets_domain_unique",
    )
    await db["asset_scopes"].create_index(
        [("asset_domain", 1), ("program_id", 1)],
        unique=True,
        name="idx_asset_scopes_asset_program_unique",
    )
    await db["assets"].create_index(
        [("is_new", 1)],
        name="idx_assets_is_new",
    )
    await db["assets"].create_index(
        [("status", 1), ("discovered_at", -1)],
        name="idx_assets_status_discovered",
    )
    await db["assets"].create_index(
        [("status", 1), ("archive_checked_at", 1), ("archive_next_retry_at", 1)],
        name="idx_assets_archive_schedule",
    )
    await db["assets"].create_index(
        [("status", 1), ("change_checked_at", 1)],
        name="idx_assets_change_schedule",
    )
    await db["assets"].create_index(
        [("status", 1), ("http_status", 1), ("inspected_at", -1)],
        name="idx_assets_posture_audit",
    )
    await db["agent_logs"].create_index(
        [("timestamp", -1)],
        name="idx_agent_logs_timestamp",
    )
    await db["programs"].create_index(
        [("program_id", 1)],
        unique=True,
        name="idx_programs_program_id_unique",
    )
    await db["programs"].create_index(
        [("platform", 1), ("is_active", 1), ("eligible_for_recon", 1)],
        name="idx_programs_recon_eligibility",
    )
    await db["source_state"].create_index(
        [("agent", 1), ("platform", 1)],
        unique=True,
        name="idx_source_state_agent_platform_unique",
    )
    # Migrate the former global-domain unique index. A domain may legitimately
    # belong to several bounty programs with different policies and exclusions.
    try:
        await db["scope_domains"].drop_index("idx_scope_domains_domain_unique")
    except OperationFailure as exc:
        if exc.code != 27:  # IndexNotFound
            raise
    await db["scope_domains"].create_index(
        [("program_id", 1), ("domain", 1)],
        unique=True,
        name="idx_scope_domains_program_domain_unique",
    )
    await db["scope_domains"].create_index(
        [("last_checked_at", 1), ("updated_at", 1)],
        name="idx_scope_domains_oldest_checked",
    )
    await db["scope_domains"].create_index(
        [("program_id", 1), ("lease_until", 1)],
        name="idx_scope_domains_lease",
    )
    await db["cves"].create_index(
        [("cve_id", 1)],
        unique=True,
        name="idx_cves_cve_id_unique",
    )
    await db["cves"].create_index(
        [("published_at", -1)],
        name="idx_cves_published_at",
    )
    await db["cves"].create_index(
        [("is_withdrawn", 1), ("severity", 1), ("published_at", -1)],
        name="idx_cves_active_severity_published",
    )
    await db["findings"].create_index(
        [("asset_domain", 1), ("dedup_key", 1)],
        unique=True,
        name="idx_findings_asset_dedup_unique",
    )
    await db["findings"].create_index(
        [("status", 1), ("created_at", -1)],
        name="idx_findings_status_created",
    )
    await db["findings"].create_index(
        [("status", 1), ("cvss_score", 1), ("created_at", 1)],
        name="idx_findings_severity_queue",
    )
    await db["findings"].create_index(
        [("status", 1), ("remediation", 1), ("created_at", 1)],
        name="idx_findings_remediation_queue",
    )
    await db["findings"].create_index(
        [("status", 1), ("report_generated_at", 1), ("created_at", 1)],
        name="idx_findings_report_queue",
    )
    await db["findings"].create_index(
        [("created_at", -1)],
        name="idx_findings_created_at",
    )
    await db["reports"].create_index(
        [("finding_id", 1)],
        unique=True,
        name="idx_reports_finding_id_unique",
    )
    await db["reports"].create_index(
        [("created_at", -1)],
        name="idx_reports_created_at",
    )
    await db["reports"].create_index(
        [("alerted_at", 1), ("created_at", -1)],
        name="idx_reports_alerted_at",
    )
    await db["reports"].create_index(
        [("status", 1), ("alerted_at", 1), ("alert_next_retry_at", 1)],
        name="idx_reports_alert_schedule",
    )
    await db["surface_events"].create_index(
        [("dedup_key", 1)],
        unique=True,
        name="idx_surface_events_dedup_unique",
    )
    await db["surface_events"].create_index(
        [("created_at", -1)],
        name="idx_surface_events_created_at",
    )
    await db["surface_events"].create_index(
        [("notified", 1), ("created_at", 1)],
        name="idx_surface_events_notified",
    )


def get_db() -> AsyncIOMotorDatabase:
    """Return the active MongoDB database instance."""
    if _db is None:
        raise RuntimeError("Database connection has not been initialized")
    return _db


async def ping_db(db: Any | None = None) -> bool:
    """Verify database connectivity via MongoDB ping command."""
    target_db = db if db is not None else _db
    if target_db is None:
        return False
    result = await target_db.command("ping")
    return bool(result.get("ok"))


async def close_db() -> None:
    """Close the MongoDB client connection cleanly."""
    global _client, _db

    if _client is not None:
        _client.close()
        logger.info("Closed MongoDB connection")
    _client = None
    _db = None
