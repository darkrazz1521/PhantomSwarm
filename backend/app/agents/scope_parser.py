"""Agent 2: Scope parser extracting clean wildcard/root domains and excluding out_of_scope."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pymongo import UpdateOne

from app.agents.base import BaseAgent, get_hunting_preferences
from app.agents.domain_utils import (
    ParsedDomain,
    extract_scope_entry,
    matches_out_of_scope,
    parse_domain_target,
    parse_out_of_scope_pattern,
)


def parse_program_scope(
    in_scope_raw: list[Any],
    out_of_scope_raw: list[Any],
) -> tuple[list[ParsedDomain], list[str], int]:
    """Extract clean in-scope wildcard/root domains and strictly exclude out_of_scope matches."""
    out_patterns_set: set[str] = set()
    raw_out_exact: set[str] = set()
    for entry in out_of_scope_raw or []:
        target, asset_type = extract_scope_entry(entry)
        if not target:
            continue
        raw_out_exact.add(target.strip().lower().rstrip("/"))
        pattern = parse_out_of_scope_pattern(target, asset_type=asset_type)
        if pattern:
            out_patterns_set.add(pattern)

    out_patterns = sorted(out_patterns_set)

    # First collect all valid parsed domains from in_scope, excluding anything matching out_of_scope.
    accepted_by_domain: dict[str, ParsedDomain] = {}
    excluded_count = 0

    for entry in in_scope_raw or []:
        target, asset_type = extract_scope_entry(entry)
        if not target:
            continue
        if target.strip().lower().rstrip("/") in raw_out_exact:
            excluded_count += 1
            continue
        # A path-only URL does not authorize domain-wide reconnaissance.
        parsed = parse_domain_target(target, asset_type=asset_type, require_domain_wide=True)
        if parsed is None:
            continue

        if matches_out_of_scope(parsed.domain, out_patterns):
            excluded_count += 1
            continue

        existing = accepted_by_domain.get(parsed.domain)
        if existing is None or (parsed.is_wildcard and not existing.is_wildcard):
            accepted_by_domain[parsed.domain] = parsed

    # Collapse specific child domains when a wildcard parent root is already in scope for this program.
    wildcard_roots = {
        parsed.domain for parsed in accepted_by_domain.values() if parsed.is_wildcard
    }
    final_domains: list[ParsedDomain] = []
    for domain in sorted(accepted_by_domain):
        parsed = accepted_by_domain[domain]
        covered_by_wildcard = any(
            domain != root and domain.endswith(f".{root}") for root in wildcard_roots
        )
        if covered_by_wildcard and not parsed.is_wildcard:
            continue
        final_domains.append(parsed)

    return final_domains, out_patterns, excluded_count


def _path_limited_scope_entries(entries: list[Any]) -> list[str]:
    """Retain URL/path-only targets for visibility without treating them as host scope."""
    limited: list[str] = []
    for entry in entries or []:
        target, _ = extract_scope_entry(entry)
        if not target or "://" not in target:
            continue
        path = target.split("://", 1)[1].partition("/")[1]
        if path and path not in {"*"}:
            limited.append(target)
    return sorted(set(limited))[:100]


def _explicit_apex_domains(entries: list[Any]) -> set[str]:
    domains: set[str] = set()
    for entry in entries or []:
        target, asset_type = extract_scope_entry(entry)
        if not target:
            continue
        parsed = parse_domain_target(target, asset_type=asset_type, require_domain_wide=True)
        if parsed is not None and not parsed.is_wildcard:
            domains.add(parsed.domain)
    return domains


class ScopeParserAgent(BaseAgent):
    """Parses program scopes into clean scope_domains while honoring out_of_scope rules."""

    name = "scope_parser"
    squad = "squad_1"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        target_ids = ctx.get("upserted_program_ids")

        query: dict[str, Any]
        if target_ids:
            query = {
                "$and": [
                    {"eligible_for_recon": True},
                    {"$or": [
                        {"program_id": {"$in": target_ids}},
                        {"scope_dirty": True},
                        {"scope_parsed_at": None},
                    ]},
                ]
            }
        else:
            query = {
                "$and": [
                    {"eligible_for_recon": True},
                    {"$or": [{"scope_dirty": True}, {"scope_parsed_at": None}]},
                ]
            }
        limit = max(1, self.settings.MAX_PROGRAMS_TO_PARSE_PER_TICK)
        prefs = await get_hunting_preferences(self.db, self.settings)
        if prefs["bounty_only_mode"] and await self.db["programs"].count_documents(
            {"eligible_for_recon": True, "offers_bounties": True}
        ) > 0:
            query = {"$and": [query, {"offers_bounties": True}]}

        now = datetime.now(timezone.utc)

        programs_parsed = 0
        total_domains = 0
        total_excluded = 0
        total_removed = 0
        parsed_domains_list: list[str] = []

        cursor = self.db["programs"].find(query).sort([("updated_at", 1), ("program_id", 1)]).limit(limit)
        async for prog in cursor:
            program_id = prog["program_id"]
            platform = prog.get("platform", "unknown")
            offers_bounties = bool(prog.get("offers_bounties", False))
            in_scope_raw = prog.get("in_scope_raw") or []
            out_of_scope_raw = prog.get("out_of_scope_raw") or []
            path_limited_entries = _path_limited_scope_entries(in_scope_raw)
            explicit_apex_domains = _explicit_apex_domains(in_scope_raw)

            clean_domains, out_patterns, excluded_count = parse_program_scope(
                in_scope_raw,
                out_of_scope_raw,
            )

            domain_names = [item.domain for item in clean_domains]
            total_domains += len(domain_names)
            total_excluded += excluded_count
            programs_parsed += 1
            parsed_domains_list.extend(domain_names)

            await self.db["programs"].update_one(
                {"program_id": program_id},
                {
                    "$set": {
                        "in_scope_domains": domain_names,
                        "out_of_scope_patterns": out_patterns,
                        "scope_dirty": False,
                        "scope_parsed_at": now,
                        "path_limited_scope_entries": path_limited_entries,
                    }
                },
            )

            # Remove stale or newly out-of-scope domains belonging to this program.
            delete_result = await self.db["scope_domains"].delete_many(
                {
                    "program_id": program_id,
                    "domain": {"$nin": domain_names},
                }
            )
            total_removed += delete_result.deleted_count

            if clean_domains:
                scope_ops = [
                    UpdateOne(
                        {"program_id": program_id, "domain": item.domain},
                        {
                            "$set": {
                                "domain": item.domain,
                                "program_id": program_id,
                                "platform": platform,
                                "offers_bounties": offers_bounties,
                                "eligible_for_recon": True,
                                "is_wildcard": item.is_wildcard,
                                "include_apex": item.domain in explicit_apex_domains,
                                "out_of_scope_patterns": out_patterns,
                                "updated_at": now,
                            },
                            "$setOnInsert": {
                                "last_checked_at": None,
                                "check_count": 0,
                                "last_status": "pending",
                                "created_at": now,
                            },
                        },
                        upsert=True,
                    )
                    for item in clean_domains
                ]
                await self.db["scope_domains"].bulk_write(scope_ops, ordered=False)

        ctx["parsed_domains"] = sorted(set(parsed_domains_list))

        return {
            "programs_parsed": programs_parsed,
            "domains_extracted": total_domains,
            "domains_excluded_out_of_scope": total_excluded,
            "stale_domains_removed": total_removed,
            "summary": (
                f"Parsed {programs_parsed} programs -> {total_domains} in-scope domains "
                f"(excluded={total_excluded})"
            ),
        }
