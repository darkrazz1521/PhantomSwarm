"""Lightweight in-memory fake for Motor AsyncIOMotorDatabase used in unit/integration tests."""

from __future__ import annotations

import copy
from datetime import datetime, timezone
from typing import Any

from pymongo import UpdateOne
from pymongo.errors import BulkWriteError, DuplicateKeyError, WriteError

_UPDATE_MODIFIER_OPS: tuple[str, ...] = ("$set", "$setOnInsert", "$inc", "$unset", "$addToSet", "$pull")


def _paths_conflict(path_a: str, path_b: str) -> bool:
    return (
        path_a == path_b
        or path_b.startswith(f"{path_a}.")
        or path_a.startswith(f"{path_b}.")
    )


def _validate_update_operators(update: dict[str, Any]) -> None:
    """Mirror real MongoDB WriteError checks for empty modifiers and path conflicts (code 40)."""
    seen_paths: list[str] = []
    for op in _UPDATE_MODIFIER_OPS:
        if op not in update:
            continue
        spec = update[op]
        if not isinstance(spec, dict) or not spec:
            raise WriteError(f"'{op}' is empty. You must specify a field.", code=9)
        for field_path in spec:
            path_str = str(field_path)
            for prev_path in seen_paths:
                if _paths_conflict(prev_path, path_str):
                    raise WriteError(
                        f"Updating the path '{path_str}' would create a conflict at '{prev_path}'",
                        code=40,
                    )
            seen_paths.append(path_str)


def _cmp_values(lhs: Any, rhs: Any) -> tuple[Any, Any]:
    # MongoDB BSON stores all datetimes as UTC instants regardless of Python tzinfo.
    if isinstance(lhs, datetime) and isinstance(rhs, datetime):
        l_utc = lhs.replace(tzinfo=timezone.utc) if lhs.tzinfo is None else lhs.astimezone(timezone.utc)
        r_utc = rhs.replace(tzinfo=timezone.utc) if rhs.tzinfo is None else rhs.astimezone(timezone.utc)
        return l_utc, r_utc
    return lhs, rhs


def _match_condition(doc_val: Any, cond: Any) -> bool:
    if isinstance(cond, dict):
        for op, target in cond.items():
            if op == "$in":
                if doc_val not in target:
                    return False
            elif op == "$nin":
                if doc_val in target:
                    return False
            elif op == "$ne":
                if doc_val == target:
                    return False
            elif op == "$lt":
                if doc_val is None:
                    return False
                lhs, rhs = _cmp_values(doc_val, target)
                if not lhs < rhs:
                    return False
            elif op == "$lte":
                if doc_val is None:
                    return False
                lhs, rhs = _cmp_values(doc_val, target)
                if not lhs <= rhs:
                    return False
            elif op == "$gt":
                if doc_val is None:
                    return False
                lhs, rhs = _cmp_values(doc_val, target)
                if not lhs > rhs:
                    return False
            elif op == "$gte":
                if doc_val is None:
                    return False
                lhs, rhs = _cmp_values(doc_val, target)
                if not lhs >= rhs:
                    return False
            elif op == "$exists":
                if bool(doc_val is not None) != bool(target):
                    return False
            else:
                raise NotImplementedError(f"Unsupported query operator: {op}")
        return True
    return doc_val == cond


def _matches_filter(doc: dict[str, Any], filt: dict[str, Any] | None) -> bool:
    if not filt:
        return True
    for key, val in filt.items():
        if key == "$or":
            if not any(_matches_filter(doc, sub) for sub in val):
                return False
        elif key == "$and":
            if not all(_matches_filter(doc, sub) for sub in val):
                return False
        elif not _match_condition(doc.get(key), val):
            return False
    return True


def _apply_projection(doc: dict[str, Any], projection: dict[str, int] | None) -> dict[str, Any]:
    if not projection:
        return copy.deepcopy(doc)
    includes = {k for k, v in projection.items() if v}
    excludes = {k for k, v in projection.items() if not v}
    if includes:
        out = {k: copy.deepcopy(v) for k, v in doc.items() if k in includes}
        if "_id" in doc and "_id" not in excludes:
            out["_id"] = doc["_id"]
        return out
    return {k: copy.deepcopy(v) for k, v in doc.items() if k not in excludes}


def _sort_key_value(val: Any) -> tuple[int, Any]:
    # In MongoDB B-tree ascending sort, None/missing sorts before numbers and datetimes.
    if val is None:
        return (0, 0)
    if isinstance(val, datetime):
        if val.tzinfo is None:
            return (1, val.replace(tzinfo=timezone.utc).timestamp())
        return (1, val.timestamp())
    return (1, val)


class _FakeInsertManyResult:
    def __init__(self, inserted_ids: list[Any]) -> None:
        self.inserted_ids = inserted_ids


class _FakeDeleteResult:
    def __init__(self, deleted_count: int) -> None:
        self.deleted_count = deleted_count


class _FakeBulkWriteResult:
    def __init__(self, upserted_count: int, modified_count: int) -> None:
        self.upserted_count = upserted_count
        self.modified_count = modified_count


class _FakeUpdateResult:
    def __init__(
        self,
        matched_count: int,
        modified_count: int,
        upserted_id: Any = None,
    ) -> None:
        self.matched_count = matched_count
        self.modified_count = modified_count
        self.upserted_id = upserted_id


class FakeCursor:
    def __init__(
        self,
        docs: list[dict[str, Any]],
        projection: dict[str, int] | None = None,
    ) -> None:
        self._docs = docs
        self._projection = projection
        self._sort_spec: list[tuple[str, int]] = []
        self._skip: int = 0
        self._limit: int | None = None
        self._iter_idx = 0
        self._materialized: list[dict[str, Any]] | None = None

    def sort(self, key_or_list: str | list[tuple[str, int]], direction: int = 1) -> FakeCursor:
        if isinstance(key_or_list, str):
            self._sort_spec = [(key_or_list, direction)]
        else:
            self._sort_spec = list(key_or_list)
        return self

    def skip(self, count: int) -> FakeCursor:
        self._skip = max(0, count)
        return self

    def limit(self, count: int) -> FakeCursor:
        self._limit = count
        return self

    def _build_results(self) -> list[dict[str, Any]]:
        if self._materialized is not None:
            return self._materialized
        rows = list(self._docs)
        for field, direction in reversed(self._sort_spec):
            rows.sort(
                key=lambda d: _sort_key_value(d.get(field)),
                reverse=(direction < 0),
            )
        if self._skip:
            rows = rows[self._skip :]
        if self._limit is not None:
            rows = rows[: self._limit]
        self._materialized = [_apply_projection(row, self._projection) for row in rows]
        return self._materialized

    async def to_list(self, length: int | None = None) -> list[dict[str, Any]]:
        results = self._build_results()
        if length is not None:
            return results[:length]
        return results

    def __aiter__(self) -> FakeCursor:
        self._iter_idx = 0
        self._build_results()
        return self

    async def __anext__(self) -> dict[str, Any]:
        results = self._build_results()
        if self._iter_idx >= len(results):
            raise StopAsyncIteration
        item = results[self._iter_idx]
        self._iter_idx += 1
        return item


class FakeCollection:
    def __init__(self, name: str) -> None:
        self.name = name
        self.docs: list[dict[str, Any]] = []
        self.indexes: dict[str, dict[str, Any]] = {}
        self._id_seq = 1

    async def create_index(
        self,
        keys: str | list[tuple[str, int]],
        unique: bool = False,
        name: str | None = None,
    ) -> str:
        if isinstance(keys, str):
            key_list = [(keys, 1)]
        else:
            key_list = list(keys)
        idx_name = name or "_".join(f"{k}_{d}" for k, d in key_list)
        self.indexes[idx_name] = {"key": key_list, "unique": unique}
        return idx_name

    async def drop_index(self, name: str) -> None:
        self.indexes.pop(name, None)

    def _check_unique_violation(
        self,
        candidate: dict[str, Any],
        ignore_idx: int | None = None,
    ) -> str | None:
        for idx_name, spec in self.indexes.items():
            if not spec.get("unique"):
                continue
            fields = [k for k, _ in spec["key"]]
            cand_tuple = tuple(candidate.get(f) for f in fields)
            for row_idx, existing in enumerate(self.docs):
                if ignore_idx is not None and row_idx == ignore_idx:
                    continue
                if tuple(existing.get(f) for f in fields) == cand_tuple:
                    return idx_name
        return None

    async def insert_one(self, doc: dict[str, Any]) -> Any:
        copy_doc = copy.deepcopy(doc)
        if "_id" not in copy_doc:
            copy_doc["_id"] = f"{self.name}_{self._id_seq}"
            self._id_seq += 1
        dup_idx = self._check_unique_violation(copy_doc)
        if dup_idx:
            raise DuplicateKeyError(f"E11000 duplicate key error index: {dup_idx}")
        self.docs.append(copy_doc)
        doc["_id"] = copy_doc["_id"]
        return copy_doc["_id"]

    async def insert_many(
        self,
        docs: list[dict[str, Any]],
        ordered: bool = True,
    ) -> _FakeInsertManyResult:
        inserted_ids: list[Any] = []
        write_errors: list[dict[str, Any]] = []

        for idx, doc in enumerate(docs):
            copy_doc = copy.deepcopy(doc)
            if "_id" not in copy_doc:
                copy_doc["_id"] = f"{self.name}_{self._id_seq}"
                self._id_seq += 1
            dup_idx = self._check_unique_violation(copy_doc)
            if dup_idx:
                err = {"index": idx, "code": 11000, "errmsg": f"Duplicate key {dup_idx}"}
                write_errors.append(err)
                if ordered:
                    raise BulkWriteError(
                        {"writeErrors": write_errors, "nInserted": len(inserted_ids)}
                    )
                continue
            self.docs.append(copy_doc)
            doc["_id"] = copy_doc["_id"]
            inserted_ids.append(copy_doc["_id"])

        if write_errors:
            raise BulkWriteError({"writeErrors": write_errors, "nInserted": len(inserted_ids)})
        return _FakeInsertManyResult(inserted_ids)

    async def update_one(
        self,
        filt: dict[str, Any],
        update: dict[str, Any],
        upsert: bool = False,
    ) -> _FakeUpdateResult:
        _validate_update_operators(update)
        for row_idx, existing in enumerate(self.docs):
            if _matches_filter(existing, filt):
                updated = copy.deepcopy(existing)
                for k, v in update.get("$set", {}).items():
                    updated[k] = copy.deepcopy(v)
                for k in update.get("$unset", {}):
                    updated.pop(k, None)
                for k, v in update.get("$inc", {}).items():
                    updated[k] = updated.get(k, 0) + v
                for k, v in update.get("$addToSet", {}).items():
                    lst = list(updated.get(k) or [])
                    values = v.get("$each", []) if isinstance(v, dict) and "$each" in v else [v]
                    for value in values:
                        if value not in lst:
                            lst.append(copy.deepcopy(value))
                    updated[k] = lst
                for k, v in update.get("$pull", {}).items():
                    lst = list(updated.get(k) or [])
                    updated[k] = [item for item in lst if item != v]
                dup_idx = self._check_unique_violation(updated, ignore_idx=row_idx)
                if dup_idx:
                    raise DuplicateKeyError(f"E11000 duplicate key error index: {dup_idx}")
                modified = 1 if updated != existing else 0
                self.docs[row_idx] = updated
                return _FakeUpdateResult(matched_count=1, modified_count=modified)

        if not upsert:
            return _FakeUpdateResult(matched_count=0, modified_count=0)

        new_doc: dict[str, Any] = {
            k: copy.deepcopy(v) for k, v in filt.items() if not k.startswith("$")
        }
        for k, v in update.get("$setOnInsert", {}).items():
            new_doc[k] = copy.deepcopy(v)
        for k, v in update.get("$set", {}).items():
            new_doc[k] = copy.deepcopy(v)
        for k in update.get("$unset", {}):
            new_doc.pop(k, None)
        for k, v in update.get("$inc", {}).items():
            new_doc[k] = new_doc.get(k, 0) + v
        for k, v in update.get("$addToSet", {}).items():
            values = v.get("$each", []) if isinstance(v, dict) and "$each" in v else [v]
            new_doc[k] = [copy.deepcopy(value) for value in values]
        for k in update.get("$pull", {}):
            new_doc.setdefault(k, [])
        inserted_id = await self.insert_one(new_doc)
        return _FakeUpdateResult(matched_count=0, modified_count=0, upserted_id=inserted_id)

    async def update_many(self, filt: dict[str, Any], update: dict[str, Any]) -> _FakeUpdateResult:
        matched = modified = 0
        for row in list(self.docs):
            if not _matches_filter(row, filt):
                continue
            matched += 1
            result = await self.update_one({"_id": row["_id"]}, update)
            modified += result.modified_count
        return _FakeUpdateResult(matched_count=matched, modified_count=modified)

    async def bulk_write(
        self,
        operations: list[UpdateOne],
        ordered: bool = False,
    ) -> _FakeBulkWriteResult:
        upserted = 0
        modified = 0
        write_errors: list[dict[str, Any]] = []
        for idx, op in enumerate(operations):
            if isinstance(op, UpdateOne):
                try:
                    res = await self.update_one(
                        op._filter,
                        op._doc,
                        upsert=op._upsert,
                    )
                    if res.upserted_id is not None:
                        upserted += 1
                    elif res.modified_count > 0:
                        modified += 1
                except WriteError as exc:
                    write_errors.append(
                        {"index": idx, "code": getattr(exc, "code", 40), "errmsg": str(exc)}
                    )
                    if ordered:
                        raise BulkWriteError(
                            {"writeErrors": write_errors, "nUpserted": upserted, "nModified": modified}
                        ) from exc
            else:
                raise NotImplementedError(f"Unsupported bulk operation: {type(op)}")
        if write_errors:
            raise BulkWriteError(
                {"writeErrors": write_errors, "nUpserted": upserted, "nModified": modified}
            )
        return _FakeBulkWriteResult(upserted_count=upserted, modified_count=modified)

    async def find_one(
        self,
        filt: dict[str, Any] | None = None,
        projection: dict[str, int] | None = None,
    ) -> dict[str, Any] | None:
        docs = await self.find(filt, projection).limit(1).to_list(length=1)
        return docs[0] if docs else None

    async def delete_many(self, filt: dict[str, Any]) -> _FakeDeleteResult:
        kept = [doc for doc in self.docs if not _matches_filter(doc, filt)]
        deleted = len(self.docs) - len(kept)
        self.docs = kept
        return _FakeDeleteResult(deleted)

    def find(
        self,
        filt: dict[str, Any] | None = None,
        projection: dict[str, int] | None = None,
    ) -> FakeCursor:
        matched = [doc for doc in self.docs if _matches_filter(doc, filt)]
        return FakeCursor(matched, projection=projection)

    async def count_documents(self, filt: dict[str, Any] | None = None) -> int:
        return sum(1 for doc in self.docs if _matches_filter(doc, filt))


class FakeMongoDatabase:
    def __init__(self, ping_ok: bool = True) -> None:
        self.name = "phantomswarm_test"
        self.ping_ok = ping_ok
        self._collections: dict[str, FakeCollection] = {}

    def __getitem__(self, name: str) -> FakeCollection:
        if name not in self._collections:
            self._collections[name] = FakeCollection(name)
        return self._collections[name]

    async def command(self, cmd: str) -> dict[str, Any]:
        if cmd == "ping":
            if not self.ping_ok:
                raise ConnectionError("Simulated MongoDB outage")
            return {"ok": 1.0}
        raise NotImplementedError(f"Unsupported command: {cmd}")
