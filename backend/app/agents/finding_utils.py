"""Shared helpers for deduplicated raw finding insertion and severity-first queuing."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pymongo.errors import BulkWriteError

SEVERITY_RANK: dict[str, int] = {
    "critical": 0,
    "high": 1,
    "medium": 2,
    "low": 3,
    "info": 4,
    "none": 5,
}
_HIGH_TIERS: tuple[str, ...] = ("critical", "high", "Critical", "High", "CRITICAL", "HIGH")
_MEDIUM_TIERS: tuple[str, ...] = ("medium", "Medium", "MEDIUM")
_NON_LOW_TIERS: tuple[str, ...] = (*_HIGH_TIERS, *_MEDIUM_TIERS)
_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


def _created_sort_value(value: Any) -> float:
    if isinstance(value, datetime):
        dt = value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
        return dt.timestamp()
    return _EPOCH.timestamp()


def finding_priority_sort_key(finding: dict[str, Any]) -> tuple[int, float, str, str]:
    """Order findings by severity tier (critical->high->medium->low->info) then created_at asc."""
    severity = str(finding.get("severity") or "low").strip().lower()
    rank = SEVERITY_RANK.get(severity, 5)
    return (
        rank,
        _created_sort_value(finding.get("created_at")),
        str(finding.get("asset_domain") or ""),
        str(finding.get("dedup_key") or ""),
    )


async def fetch_prioritized_findings(
    db: Any,
    base_filter: dict[str, Any],
    limit: int,
) -> list[dict[str, Any]]:
    """Fetch bounded findings prioritizing Critical/High -> Medium -> Low/Info, oldest-first within tier."""
    cap = max(1, int(limit))
    collected: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str, str]] = set()

    def _add_rows(rows: list[dict[str, Any]]) -> None:
        for row in rows:
            identity = (
                str(row.get("_id") or ""),
                str(row.get("asset_domain") or ""),
                str(row.get("dedup_key") or ""),
            )
            if identity in seen_keys:
                continue
            seen_keys.add(identity)
            collected.append(row)

    high_filter = {"$and": [base_filter, {"severity": {"$in": list(_HIGH_TIERS)}}]}
    high_rows = await (
        db["findings"]
        .find(high_filter)
        .sort([("created_at", 1)])
        .limit(cap * 5)
        .to_list(length=cap * 5)
    )
    _add_rows(high_rows)

    if len(collected) < cap:
        med_filter = {"$and": [base_filter, {"severity": {"$in": list(_MEDIUM_TIERS)}}]}
        med_rows = await (
            db["findings"]
            .find(med_filter)
            .sort([("created_at", 1)])
            .limit(cap * 3)
            .to_list(length=cap * 3)
        )
        _add_rows(med_rows)

    if len(collected) < cap:
        rem_filter = {"$and": [base_filter, {"severity": {"$nin": list(_NON_LOW_TIERS)}}]}
        rem_rows = await (
            db["findings"]
            .find(rem_filter)
            .sort([("created_at", 1)])
            .limit(cap - len(collected))
            .to_list(length=cap - len(collected))
        )
        _add_rows(rem_rows)

    collected.sort(key=finding_priority_sort_key)
    return collected[:cap]


async def insert_deduplicated_findings(
    db: Any,
    candidates: list[dict[str, Any]],
) -> tuple[int, int]:
    """Insert only brand-new findings deduplicated by (asset_domain, dedup_key)."""
    unique_by_pair: dict[tuple[str, str], dict[str, Any]] = {}
    for item in candidates:
        domain = str(item.get("asset_domain") or "").strip().lower()
        dedup_key = str(item.get("dedup_key") or "").strip()
        if not domain or not dedup_key:
            continue
        pair = (domain, dedup_key)
        if pair not in unique_by_pair:
            unique_by_pair[pair] = item

    if not unique_by_pair:
        return 0, 0

    domains = sorted({pair[0] for pair in unique_by_pair})
    keys = sorted({pair[1] for pair in unique_by_pair})

    existing_pairs: set[tuple[str, str]] = set()
    async for row in db["findings"].find(
        {"asset_domain": {"$in": domains}, "dedup_key": {"$in": keys}},
        {"_id": 0, "asset_domain": 1, "dedup_key": 1},
    ):
        existing_pairs.add((row["asset_domain"], row["dedup_key"]))

    new_docs = [
        doc for pair, doc in unique_by_pair.items() if pair not in existing_pairs
    ]

    inserted_count = 0
    race_duplicates = 0
    if new_docs:
        try:
            result = await db["findings"].insert_many(new_docs, ordered=False)
            inserted_count = len(result.inserted_ids)
        except BulkWriteError as exc:
            write_errors = exc.details.get("writeErrors", [])
            non_dup_errors = [err for err in write_errors if err.get("code") != 11000]
            if non_dup_errors:
                raise
            inserted_count = int(exc.details.get("nInserted", 0))
            race_duplicates = len(write_errors)

    skipped_count = len(existing_pairs) + race_duplicates
    return inserted_count, skipped_count
