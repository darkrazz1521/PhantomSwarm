"""Agent 1: Passive bug bounty program watcher for arkadiyt/bounty-targets-data."""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from itertools import zip_longest
from typing import Any
from urllib.parse import urlsplit

import httpx
from pymongo import UpdateOne

from app.agents.base import BaseAgent, ensure_utc
from app.config import Settings

_SLUG_CLEAN_RE = re.compile(r"[^a-z0-9_-]+")
_INACTIVE_VALUES = frozenset({"closed", "disabled", "inactive", "retired", "suspended"})


def _canonicalize(value: Any) -> Any:
    """Make equivalent JSON-like values stable before hashing them."""
    if isinstance(value, dict):
        return {str(key): _canonicalize(item) for key, item in sorted(value.items())}
    if isinstance(value, list):
        canonical_items = [_canonicalize(item) for item in value]
        return sorted(
            canonical_items,
            key=lambda item: json.dumps(item, sort_keys=True, separators=(",", ":"), default=str),
        )
    return value


def _as_bool(value: Any, default: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in {"true", "1", "yes", "y"}:
            return True
        if normalized in {"false", "0", "no", "n", ""}:
            return False
    return default


def _has_positive_payout(value: Any) -> bool:
    try:
        return float(str(value).replace(",", "").strip()) > 0
    except (TypeError, ValueError):
        return False


def _retry_after_seconds(response: httpx.Response, fallback: float) -> float:
    raw = response.headers.get("retry-after", "").strip()
    try:
        return max(0.0, float(raw))
    except ValueError:
        try:
            parsed_dt = ensure_utc(parsedate_to_datetime(raw))
            if parsed_dt is None:
                return fallback
            return max(0.0, (parsed_dt - datetime.now(timezone.utc)).total_seconds())
        except (TypeError, ValueError, IndexError):
            return fallback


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
        {
            "in_scope": _canonicalize(in_scope),
            "out_of_scope": _canonicalize(out_of_scope),
        },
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

    offers_bounties = _as_bool(
        raw.get("offers_bounties"), default=_has_positive_payout(raw.get("max_payout"))
    )
    status_value = str(raw.get("status") or raw.get("state") or "").strip().lower()
    is_active = status_value not in _INACTIVE_VALUES and not _as_bool(raw.get("is_closed"))
    is_public = not _as_bool(raw.get("private")) and not _as_bool(raw.get("is_private"))
    program_id = f"{platform}:{handle}"

    return {
        "program_id": program_id,
        "platform": platform,
        "handle": handle,
        "name": name or handle,
        "url": url,
        "offers_bounties": offers_bounties,
        "is_active": is_active,
        "is_public": is_public,
        "eligible_for_recon": bool(is_active and is_public and in_scope),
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
        etag: str | None,
    ) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        headers = {"If-None-Match": etag} if etag else None
        response = await client.get(url, headers=headers)
        if response.status_code == httpx.codes.NOT_MODIFIED:
            return [], {"status": "not_modified", "http_status": response.status_code, "etag": etag}
        response.raise_for_status()
        declared_size = response.headers.get("content-length")
        if declared_size and int(declared_size) > self.settings.PROGRAM_SOURCE_MAX_BYTES:
            raise ValueError(f"{platform} feed exceeds configured byte limit")
        if len(response.content) > self.settings.PROGRAM_SOURCE_MAX_BYTES:
            raise ValueError(f"{platform} feed exceeds configured byte limit")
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
        return normalized, {
            "status": "fetched",
            "http_status": response.status_code,
            "etag": response.headers.get("etag"),
            "response_bytes": len(response.content),
        }

    async def _fetch_with_retry(
        self,
        client: httpx.AsyncClient,
        platform: str,
        url: str,
        etag: str | None,
    ) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        retries = max(0, self.settings.PROGRAM_SOURCE_MAX_RETRIES)
        for attempt in range(retries + 1):
            try:
                candidates, metadata = await self._fetch_source(client, platform, url, etag)
                metadata["attempts"] = attempt + 1
                return candidates, metadata
            except (httpx.HTTPError, ValueError) as exc:
                retryable = isinstance(exc, httpx.HTTPError) and (
                    not isinstance(exc, httpx.HTTPStatusError)
                    or exc.response.status_code in {429, 500, 502, 503, 504}
                )
                if attempt >= retries or not retryable:
                    raise
                fallback_delay = self.settings.PROGRAM_SOURCE_RETRY_BASE_SECONDS * (2**attempt)
                delay = (
                    _retry_after_seconds(exc.response, fallback_delay)
                    if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 429
                    else fallback_delay
                )
                await asyncio.sleep(delay)
        raise RuntimeError("unreachable")

    async def _record_source_state(
        self,
        platform: str,
        metadata: dict[str, Any] | None,
        error: str | None,
        now: datetime,
    ) -> None:
        state_id = f"{self.name}:{platform}"
        set_fields: dict[str, Any] = {
            "agent": self.name,
            "platform": platform,
            "last_checked_at": now,
            "last_error": error,
        }
        if metadata:
            set_fields.update({key: value for key, value in metadata.items() if value is not None})
            if metadata.get("status") in {"fetched", "not_modified"}:
                set_fields["last_success_at"] = now
                set_fields["consecutive_failures"] = 0
        if error:
            set_fields["status"] = "error"

        update_doc: dict[str, Any] = {
            "$set": set_fields,
            "$setOnInsert": {"created_at": now},
        }
        if error:
            update_doc["$inc"] = {"consecutive_failures": 1}

        await self.db["source_state"].update_one(
            {"_id": state_id},
            update_doc,
            upsert=True,
        )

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
        source_metadata: dict[str, dict[str, Any]] = {}
        fetched_platforms: set[str] = set()
        now = datetime.now(timezone.utc)

        try:
            for platform, url in sources:
                source_state = await self.db["source_state"].find_one({"_id": f"{self.name}:{platform}"})
                etag = source_state.get("etag") if source_state else None
                try:
                    candidates, metadata = await self._fetch_with_retry(client, platform, url, etag)
                    candidates_by_platform[platform] = candidates
                    source_metadata[platform] = metadata
                    if metadata["status"] == "fetched":
                        fetched_platforms.add(platform)
                    await self._record_source_state(platform, metadata, None, now)
                except Exception as exc:
                    fetch_errors[platform] = f"{type(exc).__name__}: {exc}"
                    self.logger.warning("Failed fetching %s targets: %s", platform, exc)
                    candidates_by_platform[platform] = []
                    await self._record_source_state(platform, None, fetch_errors[platform], now)
        finally:
            if owns_client:
                await client.aclose()

        if len(fetch_errors) == len(sources):
            raise RuntimeError(f"All bounty-targets-data fetches failed: {fetch_errors}")

        # Remove duplicate entries before scheduling and interleave platforms fairly.
        for platform, candidates in candidates_by_platform.items():
            candidates_by_platform[platform] = list(
                {candidate["program_id"]: candidate for candidate in candidates}.values()
            )
        source_snapshots = {
            platform: {candidate["program_id"]: candidate for candidate in candidates}
            for platform, candidates in candidates_by_platform.items()
        }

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
        existing_rows: list[dict[str, Any]] = []
        async for row in self.db["programs"].find(
            {},
            {
                "_id": 0,
                "program_id": 1,
                "platform": 1,
                "updated_at": 1,
                "scope_hash": 1,
                "is_active": 1,
            },
        ):
            pid = row.get("program_id")
            if pid:
                existing_meta[pid] = (row.get("updated_at"), row.get("scope_hash"))
                existing_rows.append(row)

        unseen_paid: list[dict[str, Any]] = []
        unseen_vdp: list[dict[str, Any]] = []
        changed_paid: list[tuple[datetime, dict[str, Any]]] = []
        changed_vdp: list[tuple[datetime, dict[str, Any]]] = []
        existing_paid: list[tuple[datetime, dict[str, Any]]] = []
        existing_vdp: list[tuple[datetime, dict[str, Any]]] = []

        epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
        for prog in interleaved:
            pid = prog["program_id"]
            if not prog["eligible_for_recon"]:
                continue
            is_paid = bool(prog.get("offers_bounties"))
            if pid not in existing_meta:
                (unseen_paid if is_paid else unseen_vdp).append(prog)
            else:
                updated_at, prev_hash = existing_meta[pid]
                normalized_updated = ensure_utc(updated_at)
                sort_ts = normalized_updated if normalized_updated is not None else epoch
                if prev_hash != prog["scope_hash"]:
                    (changed_paid if is_paid else changed_vdp).append((sort_ts, prog))
                else:
                    (existing_paid if is_paid else existing_vdp).append((sort_ts, prog))

        del interleaved

        limit = max(1, self.settings.PROGRAMS_PER_TICK)
        changed_paid.sort(key=lambda pair: pair[0])
        existing_paid.sort(key=lambda pair: pair[0])
        changed_vdp.sort(key=lambda pair: pair[0])
        existing_vdp.sort(key=lambda pair: pair[0])

        # Always prioritize paid bounty programs ahead of VDPs so paid targets never starve.
        ordered_candidates = [
            *unseen_paid,
            *(pair[1] for pair in changed_paid),
            *(pair[1] for pair in existing_paid),
            *unseen_vdp,
            *(pair[1] for pair in changed_vdp),
            *(pair[1] for pair in existing_vdp),
        ]
        selected: list[dict[str, Any]] = ordered_candidates[:limit]

        del unseen_paid, unseen_vdp, changed_paid, changed_vdp, existing_paid, existing_vdp, ordered_candidates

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
                "is_active": prog["is_active"],
                "is_public": prog["is_public"],
                "eligible_for_recon": prog["eligible_for_recon"],
                "in_scope_raw": prog["in_scope_raw"],
                "out_of_scope_raw": prog["out_of_scope_raw"],
                "scope_hash": prog["scope_hash"],
                "last_seen_at": now,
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

        # A fresh non-empty source snapshot is authoritative for its platform.
        # Mark absent programs inactive and reactivate known programs that reappear.
        deactivated_count = 0
        for platform in fetched_platforms:
            snapshot = source_snapshots.get(platform, {})
            if not snapshot:
                continue
            for row in existing_rows:
                if row.get("platform") != platform:
                    continue
                pid = str(row.get("program_id") or "")
                if pid not in snapshot:
                    if row.get("is_active", True):
                        await self.db["programs"].update_one(
                            {"program_id": pid},
                            {
                                "$set": {
                                    "is_active": False,
                                    "eligible_for_recon": False,
                                    "deactivated_at": now,
                                    "updated_at": now,
                                }
                            },
                        )
                        await self.db["scope_domains"].delete_many({"program_id": pid})
                        await self.db["asset_scopes"].update_many(
                            {"program_id": pid},
                            {"$set": {"is_active": False, "deactivated_at": now}},
                        )
                        deactivated_count += 1
                    continue

                program = snapshot[pid]
                lifecycle_update: dict[str, Any] = {
                    "$set": {
                        "is_active": program["is_active"],
                        "is_public": program["is_public"],
                        "eligible_for_recon": program["eligible_for_recon"],
                        "last_seen_at": now,
                    }
                }
                if program["is_active"]:
                    lifecycle_update["$unset"] = {"deactivated_at": ""}
                await self.db["programs"].update_one(
                    {"program_id": pid},
                    lifecycle_update,
                )

        del source_snapshots

        ctx["upserted_program_ids"] = upserted_ids

        return {
            "programs_selected": len(selected),
            "programs_inserted": inserted_count,
            "programs_updated": modified_count,
            "upserted_program_ids": upserted_ids,
            "fetch_errors": fetch_errors,
            "source_status": source_metadata,
            "programs_deactivated": deactivated_count,
            "summary": (
                f"Upserted {len(selected)} programs "
                f"(new={inserted_count}, updated={modified_count})"
            ),
        }
