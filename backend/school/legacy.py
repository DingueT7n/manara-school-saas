"""Read the supplied EF PostgreSQL school schema in one read-only transaction."""

import hashlib
from collections import defaultdict
from decimal import Decimal
from io import BytesIO
from uuid import UUID, uuid5

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from PIL import Image
from django.core.management.base import CommandError
from school.api.quran import targets
from .transfer import MODELS, pack, canonical, verify

TABLES = (
    "school_configurations",
    "school_subjects",
    "session_subjects",
    "student_level_definitions",
    "school_groups",
    "school_teachers",
    "group_teachers",
    "students",
    "school_sessions",
    "session_occurrences",
    "school_attendance_records",
    "student_quran_progress",
    "session_quran_targets",
    "school_exams",
    "school_exam_scores",
    "school_fees",
    "student_discipline_records",
    "student_academic_records",
    "student_academic_grades",
)


def read_source(service, tenant):
    with psycopg.connect(service=service, row_factory=dict_row) as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        tables = {}
        for table in TABLES:
            query = sql.SQL(
                "SELECT * FROM public.{} WHERE tenant_id=%s AND NOT is_deleted ORDER BY id"
            ).format(sql.Identifier(table))
            tables[table] = conn.execute(query, (tenant,)).fetchall()
    if not any(tables.values()):
        raise CommandError(
            "No visible legacy school data. Check the tenant UUID and source role."
        )
    return tables


def camel(key):
    first, *rest = key.split("_")
    return first + "".join(x.title() for x in rest)


def details(row, names):
    return {camel(k): row[k] for k in names.split()}


def enum(value, choices):
    if value not in choices:
        raise CommandError(
            "Unsupported legacy enum value. Reconcile the source before importing."
        )
    return choices[value]


def photo(row, directory):
    pk = row["profile_image_file_id"]
    if not pk:
        return {"photo": None, "photo_id": None}
    if not directory:
        raise CommandError("A referenced school photo requires --media-dir.")
    raw = (directory / (str(UUID(str(pk))) + ".jpg")).read_bytes()
    with Image.open(BytesIO(raw)) as im:
        if im.format != "JPEG" or max(im.size) > 512 or len(raw) > 2 * 1024 * 1024:
            raise CommandError(
                "Supply normalized JPEG school photos up to 512 pixels and 2 MiB."
            )
        im.verify()
    return {"photo": raw, "photo_id": pk}


def children(rows, parent, progress):
    output = defaultdict(list)
    for r in sorted(rows, key=lambda x: (x["sort_order"], str(x["id"]))):
        raw = details(
            r,
            "activity_type target_type surah_number end_surah_number from_ayah to_ayah hizb_number matn_name from_verse to_verse notes",
        )
        if progress:
            raw["outcome"] = r["outcome"]
        entry = targets([raw], progress=progress)[0]
        entry.update(id=str(r["id"]), sortOrder=r["sort_order"])
        output[r[parent]].append(entry)
    return output


def convert(tenant, src, media_dir=None, identities=None, revisions=None):
    if set(src) != set(TABLES):
        raise CommandError("Incomplete legacy table inventory.")
    for rows in src.values():
        for r in rows:
            if str(r["tenant_id"]) != str(tenant) or r["is_deleted"] is not False:
                raise CommandError("Unexpected legacy tenant or tombstone.")
    identities = identities or {}
    revisions = revisions or {}

    def actor(pk):
        return identities.get(str(pk), pk) if pk else None

    t = {m._meta.model_name: [] for m in MODELS}
    values = {}
    for r in src["school_configurations"]:
        if r["key"] in values:
            raise CommandError("Duplicate school configuration key.")
        values[r["key"]] = r["value"]

    def common(r):
        return {
            "id": r["id"],
            "created": r["created_at_utc"],
            "modified": r["last_modified_utc"],
            "retired": False,
        }

    for table, family in (
        ("school_subjects", "subject"),
        ("session_subjects", "session"),
        ("student_level_definitions", "level"),
    ):
        for r in src[table]:
            info = details(r, "description sort_order")
            kind = family
            if family == "level":
                kind = enum(r["kind"].lower(), {"school": "school", "quran": "quran"})
                info["isDefault"] = r["is_default"]
            if family == "session":
                info.update(
                    icon=r["icon"],
                    kind=enum(
                        r["kind"].lower().replace("-", ""),
                        {
                            "general": "general",
                            "quranmemorization": "quran-memorization",
                            "quranrevision": "quran-revision",
                            "matn": "matn",
                        },
                    ),
                )
            t["reference"].append(
                {
                    **common(r),
                    "family": kind,
                    "retired": not r["is_active"],
                    "code": r["code"],
                    "name": r["name"],
                    "details": info,
                }
            )
    assignments = {}
    for r in src["group_teachers"]:
        key = (r["group_id"], r["teacher_id"])
        if key in assignments:
            raise CommandError("Duplicate assignment.")
        assignments[key] = {
            "id": r["id"],
            "group_id": key[0],
            "teacher_id": key[1],
            "primary": r["is_primary"],
            "sessions": r["can_manage_sessions"],
            "attendance": r["can_manage_attendance"],
            "assessments": r["can_manage_assessments"],
        }
    for r in src["school_groups"]:
        info = details(r, "level room schedule_time")
        info["sessPerWeek"] = r["sessions_per_week"]
        t["group"].append(
            {
                "id": r["id"],
                "created": r["created_at_utc"],
                "name": r["name"],
                "details": info,
            }
        )
        if r["teacher_id"]:
            key = (r["id"], r["teacher_id"])
            assignments.setdefault(
                key,
                {
                    "id": uuid5(UUID(str(tenant)), f"primary/{key[0]}/{key[1]}"),
                    "group_id": key[0],
                    "teacher_id": key[1],
                    "attendance": True,
                    "assessments": True,
                    "sessions": True,
                },
            )["primary"] = True
    t["assignment"] = list(assignments.values())
    for r in src["school_teachers"]:
        info = details(r, "phone degree position hire_date salary")
        info["memorization"] = enum(
            r["memorization"],
            {
                0: "completeQuran",
                1: "asMuchAsPossible",
                2: "quarter",
                3: "half",
                4: "moreThanHalf",
                5: "completeQuran",
            },
        )
        t["teacher"].append(
            {
                "id": r["id"],
                "created": r["created_at_utc"],
                "account_id": actor(r["identity_user_id"]),
                "name": r["name"],
                "active": enum(r["status"], {1: True, 2: False}),
                "details": info,
                **photo(r, media_dir),
            }
        )
    for r in src["students"]:
        info = details(
            r,
            "birth_place sex level school_level guardian phone address father_job mother_name mother_job mother_status siblings_count parent_space_registered health_status memorized_juz",
        )
        info["dob"] = r["date_of_birth"]
        t["student"].append(
            {
                "id": r["id"],
                "created": r["created_at_utc"],
                "account_id": actor(r["identity_user_id"]),
                "first": r["first_name"],
                "last": r["last_name"],
                "group_id": r["group_id"],
                "qlevel_id": r["quran_level_id"],
                "slevel_id": r["school_level_id"],
                "code": r["code"],
                "details": info,
                "active": enum(r["status"], {1: True, 2: False}),
                **photo(r, media_dir),
            }
        )
    goals = children(src["session_quran_targets"], "session_id", False)
    for r in src["school_sessions"]:
        info = details(r, "subject surah from_aya to_aya matn_name notes")
        info.update(
            period=enum(
                r["period"], {0: "unknown", 1: "morning", 2: "afternoon", 3: "evening"}
            ),
            quranTargets=goals.pop(r["id"], []),
        )
        day = enum(r["day"], {i: (i + 6) % 7 for i in range(7)})
        t["lesson"].append(
            {
                "id": r["id"],
                "created": r["created_at_utc"],
                "subject_id": r["session_subject_id"],
                "group_id": r["group_id"],
                "teacher_id": r["teacher_id"],
                "weekday": day,
                "start": r["start_time"],
                "minutes": r["duration_minutes"],
                "details": info,
            }
        )
    progress = children(src["student_quran_progress"], "attendance_record_id", True)
    for r in src["school_attendance_records"]:
        row = {
            "id": r["id"],
            "created": r["created_at_utc"],
            "modified": r["last_modified_utc"],
            "lesson_id": r["session_id"],
            "student_id": r["student_id"],
            "date": r["date"],
            "status": enum(r["status"], {1: "p", 2: "a"}),
            "actor_id": actor(r["last_modified_by"] or r["created_by"]),
            "progress": progress.pop(r["id"], []),
            "legacy": details(r, "hifz_surah hifz_from hifz_to hifz_notes"),
            "removed": False,
        }
        rev = revisions.get(str(r["id"]), hashlib.sha256(canonical(row)).hexdigest())
        if (
            not isinstance(rev, str)
            or len(rev) != 64
            or any(c not in "0123456789abcdef" for c in rev)
        ):
            raise CommandError("Invalid source revision.")
        t["mark"].append({**row, "revision": rev})
    if goals or progress:
        raise CommandError("A live Quran entry points to an unavailable parent.")
    for r in src["session_occurrences"]:
        t["occurrence"].append(
            {
                "id": r["id"],
                "lesson_id": r["session_id"],
                "date": r["date"],
                "cancelled": r["is_cancelled"],
                "start": r["start_time"],
                "minutes": r["duration_minutes"],
                "teacher_id": r["teacher_id"],
                "notes": r["notes"],
            }
        )
    for table, model, mapping in (
        (
            "school_exams",
            "exam",
            {
                "group_id": "group_id",
                "title": "title",
                "kind": "type",
                "date": "exam_date",
                "maximum": "max_score",
            },
        ),
        (
            "school_exam_scores",
            "score",
            {
                "exam_id": "exam_id",
                "student_id": "student_id",
                "value": "score",
                "notes": "notes",
            },
        ),
        (
            "school_fees",
            "fee",
            {
                "student_id": "student_id",
                "month": "month",
                "status": "status",
                "pay_date": "pay_date",
                "amount": "amount",
                "method": "method",
            },
        ),
        (
            "student_discipline_records",
            "discipline",
            {
                "student_id": "student_id",
                "lesson_id": "session_id",
                "actor_id": "created_by",
                "date": "occurred_on",
                "punishment": "punishment",
                "method": "method",
                "reason": "reason",
                "notes": "notes",
            },
        ),
        (
            "student_academic_records",
            "academicrecord",
            {
                "student_id": "student_id",
                "level_id": "school_level_id",
                "year": "academic_year",
                "current": "is_current",
                "notes": "notes",
            },
        ),
        (
            "student_academic_grades",
            "grade",
            {
                "record_id": "academic_record_id",
                "subject_id": "subject_id",
                "term": "term_number",
                "value": "score",
                "maximum": "max_score",
                "weight": "coefficient",
                "notes": "notes",
            },
        ),
    ):
        for r in src[table]:
            row = {**common(r), **{dest: r[source] for dest, source in mapping.items()}}
            if model == "fee":
                row["status"] = enum(
                    row["status"], {1: "pending", 2: "paid", 3: "cancelled"}
                )
            if model == "discipline":
                row["actor_id"] = actor(row["actor_id"])
            for key in ("amount", "value", "maximum", "weight"):
                if key in row:
                    num = Decimal(str(row[key]))
                    if num != num.quantize(Decimal(".01")):
                        raise CommandError("Source precision exceeds target field.")
                    row[key] = format(num, ".2f")
            t[model].append(row)
    result = pack(tenant, values, t)
    verify(result, tenant)
    return result
