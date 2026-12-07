"""Shared helpers for deduplicated raw finding insertion."""

from __future__ import annotations

from typing import Any

from pymongo.errors import BulkWriteError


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
