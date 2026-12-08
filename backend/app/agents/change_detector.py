"""Agent 8: Detect stable, meaningful drift in stored passive HTTP metadata."""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlsplit

from pymongo.errors import BulkWriteError

from app.agents.base import BaseAgent, ensure_utc

_SECURITY_HEADERS = ("content-security-policy", "strict-transport-security", "x-frame-options", "x-content-type-options", "referrer-policy", "permissions-policy", "access-control-allow-origin", "access-control-allow-credentials")
_PRIVILEGED_HOST_RE = re.compile(
    r"(?:^|[.-])(dev|stage|staging|beta|api|admin|internal|uat|sandbox|hml)(?:\d*[.-]|$)",
    re.IGNORECASE,
)
_ONLINE_STATUSES = frozenset({200, 401, 403})


def _clean_title(value: Any) -> str | None:
    text = " ".join(str(value or "").split())
    return text[:256] if text else None


def _safe_final_url(value: Any) -> str | None:
    """Keep redirect route context without retaining query secrets."""
    parsed = urlsplit(str(value or "").strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return None
    return f"{parsed.scheme.lower()}://{parsed.hostname.lower()}{parsed.path or '/'}"


def _canonical_tech(values: Any) -> list[str]:
    return sorted({str(value).strip().casefold() for value in values or [] if str(value).strip()})


def build_snapshot(asset: dict[str, Any], now: datetime, include_body_hash: bool = False) -> dict[str, Any]:
    """Build deterministic comparison data without volatile or sensitive values."""
    raw_headers = asset.get("headers") or {}
    headers = {str(key).lower(): str(value).strip() for key, value in raw_headers.items() if value is not None}
    js_intel = asset.get("js_intel") if isinstance(asset.get("js_intel"), dict) else {}
    js_endpoints = sorted({str(ep) for ep in (js_intel.get("hidden_endpoints") or []) if ep})
    snapshot: dict[str, Any] = {
        "http_status": asset.get("http_status"), "scheme_used": str(asset.get("scheme_used") or "").lower() or None,
        "final_url": _safe_final_url(asset.get("final_url")), "title": _clean_title(asset.get("title")),
        "tech_stack": _canonical_tech(asset.get("tech_stack")),
        "security_headers": {key: headers[key] for key in _SECURITY_HEADERS if headers.get(key)},
        "js_endpoints": js_endpoints,
        "captured_at": now,
    }
    if include_body_hash:
        snapshot["body_hash"] = hashlib.sha256(str(asset.get("body_excerpt") or "").encode()).hexdigest()
    return snapshot


def compare_snapshots(previous: dict[str, Any], current: dict[str, Any]) -> tuple[list[str], list[dict[str, Any]]]:
    """Return compatible text labels and structured evidence for material drift."""
    changes: list[str] = []
    events: list[dict[str, Any]] = []
    for field in ("http_status", "scheme_used", "final_url", "title", "tech_stack", "security_headers", "body_hash"):
        if field not in current:
            continue
        default = [] if field == "tech_stack" else {} if field == "security_headers" else None
        before, after = previous.get(field, default), current.get(field)
        # Pre-improvement snapshots stored display-case technology names.
        if field == "tech_stack":
            before = _canonical_tech(before)
        if before == after:
            continue
        changes.append(f"tech_stack: {before or []} -> {after or []}" if field == "tech_stack" else f"http_status: {before} -> {after}" if field == "http_status" else f"{field} changed")
        events.append({"field": field, "before": before, "after": after})
    return changes, events


class ChangeDetectorAgent(BaseAgent):
    """Detect confirmed HTTP metadata drift with bounded, leased processing."""

    name = "change_detector"
    squad = "squad_2"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        inspected_domains = {str(domain) for domain in ctx.get("inspected_domains") or [] if domain}
        limit = max(1, self.settings.CHANGE_DETECTOR_MAX_ASSETS_PER_TICK)
        now = datetime.now(timezone.utc)
        due_before = now - timedelta(minutes=max(1, self.settings.CHANGE_CHECK_INTERVAL_MINUTES))
        lease_until = now + timedelta(seconds=max(10, self.settings.CHANGE_LEASE_SECONDS))
        candidates = await self.db["assets"].find({"status": "inspected"}).sort([("change_checked_at", 1), ("inspected_at", 1), ("domain", 1)]).to_list(length=limit * 10)
        assets: list[dict[str, Any]] = []
        for asset in candidates:
            domain = str(asset.get("domain") or "")
            checked_at = ensure_utc(asset.get("change_checked_at"))
            lease = ensure_utc(asset.get("change_lease_until"))
            if not domain or (domain not in inspected_domains and checked_at is not None and checked_at > due_before) or (lease is not None and lease >= now):
                continue
            claim = await self.db["assets"].update_one({"domain": domain, "$or": [{"change_lease_until": None}, {"change_lease_until": {"$lt": now}}]}, {"$set": {"change_lease_until": lease_until, "change_lease_acquired_at": now}})
            if claim.matched_count:
                assets.append(asset)
            if len(assets) >= limit:
                break

        checked_count = changed_count = pending_count = 0
        changed_domains: list[str] = []
        surface_events: list[dict[str, Any]] = []
        confirmations = max(1, self.settings.CHANGE_CONFIRMATIONS)
        for asset in assets:
            checked_count += 1
            domain, current, previous = asset["domain"], build_snapshot(asset, now, self.settings.CHANGE_INCLUDE_BODY_HASH), asset.get("previous_snapshot")
            fields: dict[str, Any] = {"change_checked_at": now, "change_lease_until": None, "updated_at": now}
            cur_status = current.get("http_status")
            is_paid = bool(asset.get("offers_bounties", False))
            program_id = str(asset.get("program_id") or "")

            # First-Mover Event 1: asset came online from unreachable / 404 / 5xx to 200/401/403.
            prev_status = previous.get("http_status") if isinstance(previous, dict) else asset.get("prev_http_status")
            was_down = (
                (not isinstance(previous, dict) and asset.get("prev_probe_status") == "retry_pending")
                or (isinstance(prev_status, int) and (prev_status == 404 or prev_status >= 500))
            )
            if was_down and cur_status in _ONLINE_STATUSES:
                prev_label = str(prev_status) if prev_status is not None else "unreachable"
                surface_events.append(
                    {
                        "event_type": "asset_came_online",
                        "asset_domain": domain,
                        "program_id": program_id,
                        "offers_bounties": is_paid,
                        "dedup_key": f"came_online:{domain}:{prev_label}->{cur_status}",
                        "summary": f"{domain} came online ({prev_label} -> {cur_status})",
                        "details": {"previous_status": prev_status, "current_status": cur_status},
                        "notified": False,
                        "created_at": now,
                    }
                )

            if not isinstance(previous, dict):
                # First-Mover Event 2: newly inspected live asset matching high-value keywords.
                if cur_status in _ONLINE_STATUSES and _PRIVILEGED_HOST_RE.search(domain):
                    surface_events.append(
                        {
                            "event_type": "new_privileged_surface",
                            "asset_domain": domain,
                            "program_id": program_id,
                            "offers_bounties": is_paid,
                            "dedup_key": f"new_privileged:{domain}",
                            "summary": f"New privileged host live: {domain} (HTTP {cur_status})",
                            "details": {"http_status": cur_status},
                            "notified": False,
                            "created_at": now,
                        }
                    )
                fields.update({"previous_snapshot": current, "has_changes": False, "changes_detected": [], "change_events": [], "pending_change": None})
            else:
                # First-Mover Event 3: diff js_intel.hidden_endpoints against previous snapshot.
                prev_eps = set(previous.get("js_endpoints") or [])
                cur_eps = set(current.get("js_endpoints") or [])
                added_eps = sorted(cur_eps - prev_eps)
                if added_eps:
                    sig = hashlib.sha256(",".join(added_eps).encode()).hexdigest()[:12]
                    surface_events.append(
                        {
                            "event_type": "new_js_endpoints",
                            "asset_domain": domain,
                            "program_id": program_id,
                            "offers_bounties": is_paid,
                            "dedup_key": f"new_js_endpoints:{domain}:{sig}",
                            "summary": f"{domain} exposed +{len(added_eps)} new JS APIs",
                            "details": {"added_endpoints": added_eps[:20], "count": len(added_eps)},
                            "notified": False,
                            "created_at": now,
                        }
                    )

                changes, events = compare_snapshots(previous, current)
                if not changes:
                    fields.update({"previous_snapshot": current, "has_changes": False, "changes_detected": [], "change_events": [], "pending_change": None})
                else:
                    signature = hashlib.sha256(json.dumps(events, sort_keys=True, default=str).encode()).hexdigest()
                    pending = asset.get("pending_change") or {}
                    count = int(pending.get("count") or 0) + 1 if pending.get("signature") == signature else 1
                    if count < confirmations:
                        pending_count += 1
                        first_seen_at = ensure_utc(pending.get("first_seen_at")) or now
                        fields.update({"has_changes": False, "changes_detected": [], "change_events": [], "pending_change": {"signature": signature, "count": count, "first_seen_at": first_seen_at, "events": events}})
                    else:
                        changed_count += 1
                        changed_domains.append(domain)
                        history = list(asset.get("change_history") or [])
                        history.append({"detected_at": now, "events": events})
                        fields.update({"previous_snapshot": current, "has_changes": True, "changes_detected": changes, "change_events": events, "last_change_at": now, "change_history": history[-max(1, self.settings.CHANGE_HISTORY_LIMIT):], "pending_change": None})
            await self.db["assets"].update_one({"domain": domain}, {"$set": fields})

        events_inserted = 0
        if surface_events:
            deduped_events: list[dict[str, Any]] = []
            seen_batch_keys: set[str] = set()
            for ev in surface_events:
                dk = str(ev.get("dedup_key") or "")
                if dk and dk not in seen_batch_keys:
                    seen_batch_keys.add(dk)
                    deduped_events.append(ev)

            existing_event_keys: set[str] = set()
            if seen_batch_keys:
                existing_rows = await self.db["surface_events"].find(
                    {"dedup_key": {"$in": list(seen_batch_keys)}},
                    {"_id": 0, "dedup_key": 1},
                ).to_list(length=len(seen_batch_keys))
                existing_event_keys = {str(r.get("dedup_key") or "") for r in existing_rows}

            to_insert = [ev for ev in deduped_events if ev["dedup_key"] not in existing_event_keys]
            if to_insert:
                try:
                    res = await self.db["surface_events"].insert_many(to_insert, ordered=False)
                    events_inserted = len(res.inserted_ids)
                except BulkWriteError as exc:
                    write_errs = exc.details.get("writeErrors", [])
                    if any(err.get("code") != 11000 for err in write_errs):
                        raise
                    events_inserted = int(exc.details.get("nInserted", 0))

        return {
            "assets_checked": checked_count,
            "assets_changed": changed_count,
            "changes_pending_confirmation": pending_count,
            "changed_domains": changed_domains,
            "first_mover_events_created": events_inserted,
            "summary": f"Checked {checked_count} assets for drift -> {changed_count} changed ({pending_count} pending confirmation, {events_inserted} first-mover events)",
        }
