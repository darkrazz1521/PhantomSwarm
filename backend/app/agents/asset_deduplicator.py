"""Agent 4: Deduplicates discovered subdomains against MongoDB assets and inserts new ones."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pymongo import UpdateOne
from pymongo.errors import BulkWriteError

from app.agents.base import BaseAgent
from app.agents.domain_utils import is_valid_domain


class AssetDeduplicatorAgent(BaseAgent):
    """Inserts only brand-new subdomains with is_new=True and status='discovered'."""

    name = "asset_deduplicator"
    squad = "squad_1"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        candidates = ctx.get("discovered_assets") or []

        # Deduplicate global assets by domain, while retaining each program's ownership.
        unique_by_domain: dict[str, dict[str, Any]] = {}
        scope_candidates: dict[tuple[str, str], dict[str, Any]] = {}
        invalid_candidates = 0
        truncated_candidates = 0
        for item in candidates[: self.settings.MAX_ASSET_CANDIDATES_PER_TICK]:
            if not isinstance(item, dict):
                invalid_candidates += 1
                continue
            raw_domain = item.get("domain")
            if not isinstance(raw_domain, str):
                invalid_candidates += 1
                continue
            domain = raw_domain.strip().lower().rstrip(".")
            program_id = str(item.get("program_id") or "").strip()
            if not is_valid_domain(domain) or not program_id:
                invalid_candidates += 1
                continue
            source_list = sorted({str(source) for source in (item.get("sources") or [item.get("source") or "unknown"]) if source})
            info = unique_by_domain.setdefault(
                domain,
                {
                    "domain": domain,
                    "root_domains": set(),
                    "program_ids": set(),
                    "sources": set(),
                    "root_domain": str(item.get("root_domain") or domain).strip().lower(),
                    "program_id": program_id,
                    "platform": str(item.get("platform") or "unknown"),
                    "source": str(item.get("source") or "unknown"),
                    "offers_bounties": False,
                },
            )
            info["root_domains"].add(str(item.get("root_domain") or domain).strip().lower())
            info["program_ids"].add(program_id)
            info["sources"].update(source_list)
            if item.get("offers_bounties") is True:
                info["offers_bounties"] = True
            scope_candidates[(domain, program_id)] = {**item, "sources": source_list}
        truncated_candidates = max(0, len(candidates) - self.settings.MAX_ASSET_CANDIDATES_PER_TICK)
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
                # Legacy primary fields remain for older downstream agents; all
                # authoritative ownership is represented by program_ids/asset_scopes.
                "root_domain": info["root_domain"],
                "program_id": info["program_id"],
                "platform": info["platform"],
                "offers_bounties": info["offers_bounties"],
                "source": info["source"],
                "root_domains": sorted(info["root_domains"]),
                "program_ids": sorted(info["program_ids"]),
                "sources": sorted(info["sources"]),
                "is_new": True,
                "status": "discovered",
                "discovered_at": now,
                "first_seen_at": now,
                "last_seen_at": now,
                "observation_count": 1,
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

        refreshed_count = 0
        for domain, info in unique_by_domain.items():
            if domain not in existing_domains:
                continue
            set_update: dict[str, Any] = {"updated_at": now, "last_seen_at": now, "is_new": False}
            if info["offers_bounties"]:
                set_update["offers_bounties"] = True
            await self.db["assets"].update_one(
                {"domain": domain},
                {
                    "$set": set_update,
                    "$inc": {"observation_count": 1},
                    "$addToSet": {
                        "program_ids": {"$each": sorted(info["program_ids"])},
                        "root_domains": {"$each": sorted(info["root_domains"])},
                        "sources": {"$each": sorted(info["sources"])},
                    },
                },
            )
            refreshed_count += 1

        scope_ops = [
            UpdateOne(
                {"asset_domain": domain, "program_id": program_id},
                {
                    "$set": {
                        "asset_domain": domain,
                        "program_id": program_id,
                        "platform": str(item.get("platform") or "unknown"),
                        "offers_bounties": bool(item.get("offers_bounties", False)),
                        "root_domain": str(item.get("root_domain") or domain),
                        "last_seen_at": now,
                        "is_active": True,
                    },
                    "$setOnInsert": {"first_seen_at": now},
                    "$inc": {"observation_count": 1},
                    "$addToSet": {"sources": {"$each": item["sources"]}},
                },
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
            "refreshed_assets": refreshed_count,
            "invalid_candidates": invalid_candidates,
            "truncated_candidates": truncated_candidates,
            "summary": (
                f"Deduplicated {total_candidates} subdomains -> "
                f"inserted {inserted_count} new, skipped {total_duplicates} existing"
            ),
        }
