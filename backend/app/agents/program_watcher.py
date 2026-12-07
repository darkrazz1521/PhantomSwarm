"""Agent 1: Passive bug bounty program watcher for arkadiyt/bounty-targets-data."""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from itertools import zip_longest
from typing import Any
from urllib.parse import urlsplit

import httpx
from pymongo import UpdateOne

from app.agents.base import BaseAgent
from app.config import Settings

_SLUG_CLEAN_RE = re.compile(r"[^a-z0-9_-]+")


def _slug_from_url(url: str | None) -> str:
    if not url or not isinstance(url, str):
        return ""
    path = urlsplit(url.strip()).path.strip("/")
    if not path:
        return ""
    return path.split("/")[-1].lower()


def _slugify(value: str | None) -> str:
    if not value or not isinstance(value, str):
        return ""
    cleaned = _SLUG_CLEAN_RE.sub("-", value.strip().lower()).strip("-")
    return cleaned


def _compute_scope_hash(in_scope: list[Any], out_of_scope: list[Any]) -> str:
    payload = json.dumps(
        {"in_scope": in_scope, "out_of_scope": out_of_scope},
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _normalize_program(platform: str, raw: dict[str, Any]) -> dict[str, Any] | None:
    """Normalize HackerOne or Bugcrowd raw program entry into our MongoDB schema."""
    if not isinstance(raw, dict):
        return None

    name = str(raw.get("name") or "").strip()
    url = str(raw.get("url") or "").strip()
    handle = (
        str(raw.get("handle") or raw.get("code") or "").strip().lower()
        or _slug_from_url(url)
        or _slugify(name)
    )
    if not handle:
        return None

    targets = raw.get("targets")
    if not isinstance(targets, dict):
        targets = {}

    in_scope = targets.get("in_scope") if isinstance(targets.get("in_scope"), list) else []
    out_of_scope = (
        targets.get("out_of_scope") if isinstance(targets.get("out_of_scope"), list) else []
    )

    offers_bounties = bool(raw.get("offers_bounties", bool(raw.get("max_payout"))))
    program_id = f"{platform}:{handle}"

    return {
        "program_id": program_id,
        "platform": platform,
        "handle": handle,
        "name": name or handle,
        "url": url,
        "offers_bounties": offers_bounties,
        "in_scope_raw": in_scope,
        "out_of_scope_raw": out_of_scope,
        "scope_hash": _compute_scope_hash(in_scope, out_of_scope),
    }


class ProgramWatcherAgent(BaseAgent):
    """Fetches HackerOne/Bugcrowd dumps and upserts up to 10 programs per tick."""

    name = "program_watcher"
    squad = "squad_1"

    def __init__(
        self,
        db: Any,
        settings: Settings | None = None,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        super().__init__(db=db, settings=settings)
        self._http_client = http_client

    async def _fetch_source(
        self,
        client: httpx.AsyncClient,
        platform: str,
        url: str,
    ) -> list[dict[str, Any]]:
        response = await client.get(url)
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, list):
            raise ValueError(f"Expected JSON list from {platform} feed, got {type(payload).__name__}")

        normalized: list[dict[str, Any]] = []
        for item in payload:
            doc = _normalize_program(platform, item)
            if doc is not None:
                normalized.append(doc)

        # Free raw response payload immediately for Render 512MB RAM budget.
        del payload
        return normalized

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        client = self._http_client or ctx.get("http_client")
        owns_client = client is None
        if owns_client:
            client = httpx.AsyncClient(
                timeout=httpx.Timeout(self.settings.HTTP_TIMEOUT_SECONDS),
                follow_redirects=True,
                headers={"User-Agent": "PhantomSwarm/1.0 (passive-osint)"},
            )

        sources = (
            ("hackerone", self.settings.HACKERONE_TARGETS_URL),
            ("bugcrowd", self.settings.BUGCROWD_TARGETS_URL),
        )

        candidates_by_platform: dict[str, list[dict[str, Any]]] = {}
        fetch_errors: dict[str, str] = {}

        try:
            for platform, url in sources:
                try:
                    candidates_by_platform[platform] = await self._fetch_source(client, platform, url)
                except Exception as exc:
                    fetch_errors[platform] = f"{type(exc).__name__}: {exc}"
                    self.logger.warning("Failed fetching %s targets: %s", platform, exc)
                    candidates_by_platform[platform] = []
        finally:
            if owns_client:
                await client.aclose()

        if len(fetch_errors) == len(sources):
            raise RuntimeError(f"All bounty-targets-data fetches failed: {fetch_errors}")

        # Interleave HackerOne & Bugcrowd so both platforms rotate evenly.
        interleaved: list[dict[str, Any]] = []
        for h1_item, bc_item in zip_longest(
            candidates_by_platform.get("hackerone", []),
            candidates_by_platform.get("bugcrowd", []),
        ):
            if h1_item is not None:
                interleaved.append(h1_item)
            if bc_item is not None:
                interleaved.append(bc_item)

        # Release source lists immediately.
        candidates_by_platform.clear()

        existing_meta: dict[str, tuple[datetime | None, str | None]] = {}
        async for row in self.db["programs"].find(
            {},
            {"_id": 0, "program_id": 1, "updated_at": 1, "scope_hash": 1},
        ):
            pid = row.get("program_id")
            if pid:
                existing_meta[pid] = (row.get("updated_at"), row.get("scope_hash"))

        unseen_with_scope: list[dict[str, Any]] = []
        unseen_empty: list[dict[str, Any]] = []
        existing_candidates: list[tuple[datetime, dict[str, Any]]] = []

        epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
        for prog in interleaved:
            pid = prog["program_id"]
            if pid not in existing_meta:
                if prog["in_scope_raw"]:
                    unseen_with_scope.append(prog)
                else:
                    unseen_empty.append(prog)
            else:
                updated_at, _ = existing_meta[pid]
                sort_ts = updated_at if isinstance(updated_at, datetime) else epoch
                existing_candidates.append((sort_ts, prog))

        del interleaved

        limit = max(1, self.settings.PROGRAMS_PER_TICK)
        selected: list[dict[str, Any]] = []
        selected.extend(unseen_with_scope[:limit])
        if len(selected) < limit:
            selected.extend(unseen_empty[: limit - len(selected)])
        if len(selected) < limit and existing_candidates:
            existing_candidates.sort(key=lambda pair: pair[0])
            needed = limit - len(selected)
            selected.extend(pair[1] for pair in existing_candidates[:needed])

        del unseen_with_scope, unseen_empty, existing_candidates

        now = datetime.now(timezone.utc)
        ops: list[UpdateOne] = []
        upserted_ids: list[str] = []

        for prog in selected:
            pid = prog["program_id"]
            prev = existing_meta.get(pid)
            scope_changed = prev is None or prev[1] != prog["scope_hash"]
            upserted_ids.append(pid)

            set_fields: dict[str, Any] = {
                "program_id": pid,
                "platform": prog["platform"],
                "handle": prog["handle"],
                "name": prog["name"],
                "url": prog["url"],
                "offers_bounties": prog["offers_bounties"],
                "in_scope_raw": prog["in_scope_raw"],
                "out_of_scope_raw": prog["out_of_scope_raw"],
                "scope_hash": prog["scope_hash"],
                "updated_at": now,
            }
            if scope_changed:
                set_fields["scope_dirty"] = True

            ops.append(
                UpdateOne(
                    {"program_id": pid},
                    {
                        "$set": set_fields,
                        "$setOnInsert": {
                            "created_at": now,
                            "in_scope_domains": [],
                            "out_of_scope_patterns": [],
                            "scope_parsed_at": None,
                        },
                    },
                    upsert=True,
                )
            )

        inserted_count = 0
        modified_count = 0
        if ops:
            bulk_result = await self.db["programs"].bulk_write(ops, ordered=False)
            inserted_count = bulk_result.upserted_count
            modified_count = bulk_result.modified_count

        ctx["upserted_program_ids"] = upserted_ids

        return {
            "programs_selected": len(selected),
            "programs_inserted": inserted_count,
            "programs_updated": modified_count,
            "upserted_program_ids": upserted_ids,
            "fetch_errors": fetch_errors,
            "summary": (
                f"Upserted {len(selected)} programs "
                f"(new={inserted_count}, updated={modified_count})"
            ),
        }
