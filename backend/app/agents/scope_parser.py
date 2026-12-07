"""Agent 2: Scope parser extracting clean wildcard/root domains and excluding out_of_scope."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pymongo import UpdateOne

from app.agents.base import BaseAgent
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
        parsed = parse_domain_target(target, asset_type=asset_type, require_domain_wide=False)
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
                "$or": [
                    {"program_id": {"$in": target_ids}},
                    {"scope_dirty": True},
                    {"scope_parsed_at": None},
                ]
            }
        else:
            query = {"$or": [{"scope_dirty": True}, {"scope_parsed_at": None}]}

        now = datetime.now(timezone.utc)

        programs_parsed = 0
        total_domains = 0
        total_excluded = 0
        total_removed = 0
        parsed_domains_list: list[str] = []

        async for prog in self.db["programs"].find(query):
            program_id = prog["program_id"]
            platform = prog.get("platform", "unknown")
            in_scope_raw = prog.get("in_scope_raw") or []
            out_of_scope_raw = prog.get("out_of_scope_raw") or []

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
                        {"domain": item.domain},
                        {
                            "$set": {
                                "domain": item.domain,
                                "program_id": program_id,
                                "platform": platform,
                                "is_wildcard": item.is_wildcard,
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
