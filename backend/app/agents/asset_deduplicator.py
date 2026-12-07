"""Agent 4: Deduplicates discovered subdomains against MongoDB assets and inserts new ones."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pymongo import UpdateOne
from pymongo.errors import BulkWriteError

from app.agents.base import BaseAgent


class AssetDeduplicatorAgent(BaseAgent):
    """Inserts only brand-new subdomains with is_new=True and status='discovered'."""

    name = "asset_deduplicator"
    squad = "squad_1"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        candidates = ctx.get("discovered_assets") or []

        # Deduplicate global assets by domain, while retaining each program's ownership.
        unique_by_domain: dict[str, dict[str, Any]] = {}
        for item in candidates:
            if not isinstance(item, dict):
                continue
            raw_domain = item.get("domain")
            if not isinstance(raw_domain, str):
                continue
            domain = raw_domain.strip().lower().rstrip(".")
            if not domain or domain in unique_by_domain:
                continue
            unique_by_domain[domain] = {
                "domain": domain,
                "root_domain": str(item.get("root_domain") or domain).strip().lower(),
                "program_id": str(item.get("program_id") or ""),
                "platform": str(item.get("platform") or "unknown"),
                "source": str(item.get("source") or "crt.sh"),
            }

        scope_candidates: dict[tuple[str, str], dict[str, Any]] = {}
        for item in candidates:
            if isinstance(item, dict) and isinstance(item.get("domain"), str) and item.get("program_id"):
                domain = item["domain"].strip().lower().rstrip(".")
                if domain:
                    scope_candidates[(domain, str(item["program_id"]))] = item
        total_candidates = len(unique_by_domain)
        if total_candidates == 0:
            return {
                "total_candidates": 0,
                "existing_duplicates": 0,
                "new_assets_inserted": 0,
                "summary": "No discovered subdomains to deduplicate",
            }

        candidate_domains = list(unique_by_domain.keys())
        existing_domains: set[str] = set()
        async for row in self.db["assets"].find(
            {"domain": {"$in": candidate_domains}},
            {"_id": 0, "domain": 1},
        ):
            dom = row.get("domain")
            if isinstance(dom, str):
                existing_domains.add(dom)

        now = datetime.now(timezone.utc)
        new_docs = [
            {
                "domain": info["domain"],
                "root_domain": info["root_domain"],
                "program_id": info["program_id"],
                "platform": info["platform"],
                "source": info["source"],
                "is_new": True,
                "status": "discovered",
                "discovered_at": now,
                "updated_at": now,
            }
            for domain, info in unique_by_domain.items()
            if domain not in existing_domains
        ]

        inserted_count = 0
        race_duplicates = 0
        if new_docs:
            try:
                result = await self.db["assets"].insert_many(new_docs, ordered=False)
                inserted_count = len(result.inserted_ids)
            except BulkWriteError as exc:
                write_errors = exc.details.get("writeErrors", [])
                non_dup_errors = [err for err in write_errors if err.get("code") != 11000]
                if non_dup_errors:
                    raise
                inserted_count = int(exc.details.get("nInserted", 0))
                race_duplicates = len(write_errors)

        scope_ops = [
            UpdateOne(
                {"asset_domain": domain, "program_id": program_id},
                {"$set": {"asset_domain": domain, "program_id": program_id, "platform": str(item.get("platform") or "unknown"), "root_domain": str(item.get("root_domain") or domain), "sources": list(item.get("sources") or [item.get("source") or "unknown"]), "last_seen_at": now}, "$setOnInsert": {"first_seen_at": now}},
                upsert=True,
            )
            for (domain, program_id), item in scope_candidates.items()
        ]
        if scope_ops:
            await self.db["asset_scopes"].bulk_write(scope_ops, ordered=False)

        total_duplicates = len(existing_domains) + race_duplicates
        ctx["new_assets_inserted"] = inserted_count

        return {
            "total_candidates": total_candidates,
            "existing_duplicates": total_duplicates,
            "new_assets_inserted": inserted_count,
            "program_asset_mappings": len(scope_ops),
            "summary": (
                f"Deduplicated {total_candidates} subdomains -> "
                f"inserted {inserted_count} new, skipped {total_duplicates} existing"
            ),
        }
