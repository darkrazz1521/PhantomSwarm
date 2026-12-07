"""Agent 8: Change detector comparing current http_status and tech_stack to previous_snapshot."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.agents.base import BaseAgent


class ChangeDetectorAgent(BaseAgent):
    """Detects HTTP status or technology stack drift against previous_snapshot."""

    name = "change_detector"
    squad = "squad_2"

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        inspected_domains = ctx.get("inspected_domains") or []

        if inspected_domains:
            query: dict[str, Any] = {
                "$or": [
                    {"domain": {"$in": inspected_domains}},
                    {"status": "inspected", "change_checked_at": None},
                ]
            }
        else:
            query = {"status": "inspected"}

        assets = await self.db["assets"].find(query).limit(100).to_list(length=100)
        now = datetime.now(timezone.utc)

        checked_count = 0
        changed_count = 0
        changed_domains: list[str] = []

        for asset in assets:
            checked_count += 1
            curr_status = asset.get("http_status")
            curr_tech = sorted(set(str(t) for t in (asset.get("tech_stack") or [])))
            prev_snapshot = asset.get("previous_snapshot")

            new_snapshot = {
                "http_status": curr_status,
                "tech_stack": curr_tech,
                "captured_at": now,
            }

            if not isinstance(prev_snapshot, dict):
                await self.db["assets"].update_one(
                    {"domain": asset["domain"]},
                    {
                        "$set": {
                            "previous_snapshot": new_snapshot,
                            "has_changes": False,
                            "changes_detected": [],
                            "change_checked_at": now,
                        }
                    },
                )
                continue

            prev_status = prev_snapshot.get("http_status")
            prev_tech = sorted(set(str(t) for t in (prev_snapshot.get("tech_stack") or [])))

            changes: list[str] = []
            if prev_status != curr_status:
                changes.append(f"http_status: {prev_status} -> {curr_status}")
            if prev_tech != curr_tech:
                changes.append(f"tech_stack: {prev_tech} -> {curr_tech}")

            has_changes = bool(changes)
            update_fields: dict[str, Any] = {
                "has_changes": has_changes,
                "changes_detected": changes,
                "change_checked_at": now,
            }
            if has_changes:
                changed_count += 1
                changed_domains.append(asset["domain"])
                update_fields["previous_snapshot"] = new_snapshot
                update_fields["last_change_at"] = now
                update_fields["updated_at"] = now

            await self.db["assets"].update_one(
                {"domain": asset["domain"]},
                {"$set": update_fields},
            )

        return {
            "assets_checked": checked_count,
            "assets_changed": changed_count,
            "changed_domains": changed_domains,
            "summary": (
                f"Checked {checked_count} assets for drift -> "
                f"{changed_count} changed"
            ),
        }
