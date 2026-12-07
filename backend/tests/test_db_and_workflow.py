"""Tests for database index setup, config validation, and GitHub Actions workflow."""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml
from pymongo.errors import DuplicateKeyError

from app.config import Settings
from app.db import connect_db, ensure_indexes
from tests.fakes import FakeMongoDatabase


@pytest.mark.asyncio
async def test_ensure_indexes_enforces_unique_asset_domain_and_logs_timestamp() -> None:
    db = FakeMongoDatabase()
    await ensure_indexes(db)

    assert db["assets"].indexes["idx_assets_domain_unique"]["unique"] is True
    assert db["assets"].indexes["idx_assets_domain_unique"]["key"] == [("domain", 1)]
    assert db["scope_domains"].indexes["idx_scope_domains_program_domain_unique"]["unique"] is True
    assert db["scope_domains"].indexes["idx_scope_domains_program_domain_unique"]["key"] == [
        ("program_id", 1),
        ("domain", 1),
    ]
    assert db["agent_logs"].indexes["idx_agent_logs_timestamp"]["key"] == [("timestamp", -1)]
    assert db["cves"].indexes["idx_cves_cve_id_unique"]["unique"] is True
    assert db["findings"].indexes["idx_findings_asset_dedup_unique"]["unique"] is True
    assert db["reports"].indexes["idx_reports_finding_id_unique"]["unique"] is True
    assert db["reports"].indexes["idx_reports_created_at"]["key"] == [("created_at", -1)]

    await db["assets"].insert_one({"domain": "dup.example.com"})
    with pytest.raises(DuplicateKeyError):
        await db["assets"].insert_one({"domain": "dup.example.com"})

    await db["cves"].insert_one({"cve_id": "CVE-2026-0001"})
    with pytest.raises(DuplicateKeyError):
        await db["cves"].insert_one({"cve_id": "CVE-2026-0001"})

    await db["findings"].insert_one({"asset_domain": "a.com", "dedup_key": "cve:CVE-2026-0001"})
    with pytest.raises(DuplicateKeyError):
        await db["findings"].insert_one({"asset_domain": "a.com", "dedup_key": "cve:CVE-2026-0001"})

    await db["reports"].insert_one({"finding_id": "f-1"})
    with pytest.raises(DuplicateKeyError):
        await db["reports"].insert_one({"finding_id": "f-1"})


@pytest.mark.asyncio
async def test_connect_db_requires_mongo_uri() -> None:
    with pytest.raises(RuntimeError, match="MONGO_URI"):
        await connect_db(Settings(MONGO_URI=""))


def test_github_cron_workflow_is_valid() -> None:
    workflow_path = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "swarm-tick.yml"
    content = workflow_path.read_text(encoding="utf-8")
    data = yaml.safe_load(content)

    # PyYAML parses unquoted `on:` as boolean True unless handled, so accept True or "on".
    triggers = data.get("on") if "on" in data else data.get(True)
    assert triggers["schedule"] == [{"cron": "*/30 * * * *"}]
    assert "secrets.RENDER_URL" in content
    assert "secrets.CRON_SECRET" in content
    assert "/api/tick" in content
    assert "X-Cron-Secret" in content
