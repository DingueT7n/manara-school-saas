"""Portable, tenant-bound business snapshots. Call inside an exclusive school transaction."""

import base64
import hashlib
import json
import os
import tempfile
from collections import Counter
from datetime import datetime, date, time, timezone
from decimal import Decimal
from pathlib import Path
from uuid import UUID

from django.core.management.base import CommandError
from django.db import connections, transaction
from school import models as m
from tenancy.router import bound

MODELS = (
    m.Reference,
    m.Group,
    m.Teacher,
    m.Assignment,
    m.Student,
    m.Lesson,
    m.Occurrence,
    m.Mark,
    m.Exam,
    m.Score,
    m.Fee,
    m.Discipline,
    m.AcademicRecord,
    m.Grade,
)
FORMAT = "school-business-v1"


def encode(value):
    if isinstance(value, datetime):
        if value.tzinfo is None:
            raise ValueError("A timestamp must include its UTC offset.")
        return value.astimezone(timezone.utc).isoformat()
    if isinstance(value, (date, time)):
        return value.isoformat()
    if isinstance(value, (Decimal, UUID)):
        return str(value)
    if isinstance(value, (bytes, memoryview)):
        return base64.b64encode(value).decode("ascii")
    raise TypeError("Unsupported snapshot value")


def canonical(data):
    return json.dumps(
        data,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
        default=encode,
    ).encode()


def fields(model):
    return [f.attname for f in model._meta.concrete_fields if f.attname != "tenant_id"]


def pack(tenant_id, values, tables):
    payload = {
        "format": FORMAT,
        "tenant": str(tenant_id),
        "configuration": values,
        "tables": tables,
    }
    payload = json.loads(canonical(payload))
    for rows in payload["tables"].values():
        rows.sort(key=lambda r: r["id"])
    return {"sha256": hashlib.sha256(canonical(payload)).hexdigest(), "data": payload}


def snapshot():
    return pack(
        bound().pk,
        m.Configuration.objects.get().values,
        {
            model._meta.model_name: list(model.objects.values(*fields(model)))
            for model in MODELS
        },
    )


def summary(doc):
    tables = doc["data"]["tables"]
    totals = Counter()
    for f in tables["fee"]:
        if not f["retired"]:
            totals[f["status"]] += Decimal(f["amount"])
    return {
        "sha256": doc["sha256"],
        "tenant": doc["data"]["tenant"],
        "counts": {k: len(rows) for k, rows in tables.items()},
        "attendance": dict(
            Counter(r["status"] for r in tables["mark"] if not r["removed"])
        ),
        "feeAmountsByStatus": {k: format(v, ".2f") for k, v in totals.items()},
        "examScoreTotal": format(
            sum(
                (Decimal(r["value"]) for r in tables["score"] if not r["retired"]),
                Decimal(0),
            ),
            ".2f",
        ),
    }


def write_private(path, doc):
    # Publish only a fully written file, and never replace a previous backup.
    path = Path(path)
    fd, tmp = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as file:
            file.write(canonical(doc))
            file.flush()
            os.fsync(file.fileno())
        os.link(tmp, path)
        parent_fd = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(parent_fd)
        finally:
            os.close(parent_fd)
    finally:
        os.unlink(tmp)


def verify(doc, tenant_id):
    data = doc["data"]
    if data["format"] != FORMAT or data["tenant"] != str(tenant_id):
        raise CommandError("Snapshot format or tenant does not match.")
    if doc["sha256"] != hashlib.sha256(canonical(data)).hexdigest():
        raise CommandError("Snapshot checksum mismatch.")
    if set(data["tables"]) != {
        model._meta.model_name for model in MODELS
    } or not isinstance(data["configuration"], dict):
        raise CommandError("Incomplete school snapshot.")
    for model in MODELS:
        expected = set(fields(model))
        rows = data["tables"][model._meta.model_name]
        if not isinstance(rows, list) or any(set(row) != expected for row in rows):
            raise CommandError(f"Invalid columns for {model._meta.model_name}.")
        ids = [row["id"] for row in rows]
        if ids != sorted(set(ids)):
            raise CommandError("Duplicate or unordered snapshot identifiers.")


def restore(doc, expected, dry_run=False):
    school = bound()
    verify(doc, school.pk)
    before = snapshot()
    if before["sha256"] == doc["sha256"]:
        return {"result": "already-matches", **summary(before)}
    if before["sha256"] != expected:
        raise CommandError(
            "Target changed. Reconcile current data before applying a different baseline."
        )
    data = doc["data"]
    # Physical FKs and RLS still apply. Clear children first, then insert parents first.
    for model in reversed(MODELS):
        model.objects.filter(tenant_id=school.pk).delete()
    for model in MODELS:
        batch = []
        for entry in data["tables"][model._meta.model_name]:
            row = entry.copy()
            if row.get("photo") is not None:
                row["photo"] = base64.b64decode(row["photo"], validate=True)
            batch.append(model(tenant_id=school.pk, **row))
            if len(batch) == 500:
                model.objects.bulk_create(batch)
                batch.clear()
        if batch:
            model.objects.bulk_create(batch)
    m.Configuration.objects.filter(tenant_id=school.pk).update(
        values=data["configuration"]
    )
    with connections[school.node].cursor() as cur:
        cur.execute("SET CONSTRAINTS ALL IMMEDIATE")
    after = snapshot()
    if after["sha256"] != doc["sha256"]:
        raise CommandError(
            "Read-back differs from the source. The transaction was rolled back."
        )
    if dry_run:
        transaction.set_rollback(True, using=school.node)
    return {"result": "rehearsed" if dry_run else "applied", **summary(after)}
