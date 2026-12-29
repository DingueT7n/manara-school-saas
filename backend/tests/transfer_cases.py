"""Per-tenant migration and rollback rehearsal against a fresh EF-shaped PostgreSQL fixture."""

import json
import os
from datetime import datetime, timezone
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from psycopg import sql
from django.core.management import call_command, CommandError
from django.test import override_settings
from rest_framework.test import APIClient
from PIL import Image
from registry.models import Tenant
from registry.provisioning import owner_session
from school.models import Account, Group, Mark
from school.transfer import pack
from tenancy.context import worker_scope


def run():
    with TemporaryDirectory() as raw:
        directory = Path(raw)
        service = directory / "pg_service.conf"
        reader_password = uuid4().hex
        service.write_text(
            f"[legacy_test]\nhost=127.0.0.1\nport={os.environ['PGPORT']}\ndbname=postgres\nuser=school_fixture_reader\npassword={reader_password}\n"
        )
        service.chmod(0o600)
        os.environ["PGSERVICEFILE"] = str(service)
        tenants = {t.slug: t for t in Tenant.objects.all()}
        with owner_session() as conn:
            conn.execute(Path(__file__).with_name("legacy_schema.sql").read_text())
            conn.execute(
                sql.SQL("CREATE ROLE school_fixture_reader LOGIN PASSWORD {}").format(
                    sql.Literal(reader_password)
                )
            )
            conn.execute(
                "GRANT SELECT ON ALL TABLES IN SCHEMA public TO school_fixture_reader"
            )
            pilot = {}
            for slug in ("alpha", "beta", "gamma"):
                tenant = tenants[slug]
                with worker_scope(tenant.id, tenant.version):
                    account = Account.objects.filter(role__iexact="admin").first()
                now = datetime(2026, 12, 7, 9, tzinfo=timezone.utc)

                def insert(table, **row):
                    row.update(
                        id=row.get("id", uuid4()),
                        tenant_id=tenant.id,
                        is_deleted=False,
                        created_at_utc=now,
                    )
                    stmt = sql.SQL("INSERT INTO {} ({}) VALUES ({})").format(
                        sql.Identifier(table),
                        sql.SQL(",").join(map(sql.Identifier, row)),
                        sql.SQL(",").join([sql.Placeholder()] * len(row)),
                    )
                    conn.execute(stmt, list(row.values()))
                    return row["id"]

                insert("school_configurations", key="city", value="Test City")
                t = insert(
                    "school_teachers", name="Instructor", status=1, memorization=5
                )
                level = insert(
                    "student_level_definitions",
                    code="primary",
                    name="Primary",
                    kind="School",
                    sort_order=0,
                    is_active=True,
                    is_default=True,
                )
                subject = insert(
                    "school_subjects",
                    code="math",
                    name="Mathematics",
                    sort_order=0,
                    is_active=True,
                )
                activity = insert(
                    "session_subjects",
                    code="hifz",
                    name="Memorization",
                    kind="QuranMemorization",
                    sort_order=0,
                    is_active=True,
                )
                g = insert(
                    "school_groups",
                    name=slug + " pilot",
                    sessions_per_week=1,
                    level="school",
                    teacher_id=t,
                )
                insert(
                    "group_teachers",
                    group_id=g,
                    teacher_id=t,
                    is_primary=True,
                    can_manage_assessments=True,
                    can_manage_sessions=True,
                    can_manage_attendance=True,
                )
                photo_id = uuid4()
                Image.new("RGB", (4, 3)).save(
                    directory / (str(photo_id) + ".jpg"), "JPEG"
                )
                st = insert(
                    "students",
                    profile_image_file_id=photo_id,
                    first_name="Pilot",
                    last_name=slug,
                    group_id=g,
                    code="001",
                    status=1,
                    school_level_id=level,
                    memorized_juz=0,
                    siblings_count=0,
                    parent_space_registered=False,
                )
                lesson = insert(
                    "school_sessions",
                    group_id=g,
                    day=1,
                    start_time="09:00",
                    duration_minutes=60,
                    session_subject_id=activity,
                    teacher_id=t,
                    period=1,
                    subject="hifz",
                )
                insert(
                    "session_occurrences",
                    session_id=lesson,
                    date="2026-12-08",
                    start_time="12:00",
                    duration_minutes=45,
                    is_cancelled=False,
                )
                insert(
                    "session_quran_targets",
                    session_id=lesson,
                    sort_order=0,
                    activity_type="Memorization",
                    target_type="Surah",
                    surah_number=1,
                    from_ayah=1,
                    to_ayah=7,
                )
                record = insert(
                    "student_academic_records",
                    student_id=st,
                    school_level_id=level,
                    academic_year="2026/27",
                    is_current=True,
                )
                insert(
                    "student_academic_grades",
                    academic_record_id=record,
                    subject_id=subject,
                    score="8.5",
                    max_score="10",
                    coefficient="1",
                    term_number=1,
                )
                insert(
                    "student_discipline_records",
                    student_id=st,
                    session_id=lesson,
                    occurred_on="2026-12-07",
                    created_by=account.id,
                    punishment="Reminder",
                    method="Verbal",
                    reason="Late",
                )
                pilot[slug] = (str(lesson), str(st), str(photo_id))
                mark = insert(
                    "school_attendance_records",
                    student_id=st,
                    session_id=lesson,
                    date="2026-12-07",
                    created_by=account.id,
                    status=1,
                )
                insert(
                    "student_quran_progress",
                    attendance_record_id=mark,
                    sort_order=0,
                    activity_type="Memorization",
                    target_type="Surah",
                    outcome="Completed",
                    surah_number=1,
                    from_ayah=1,
                    to_ayah=7,
                )
                insert(
                    "school_fees",
                    student_id=st,
                    month="December",
                    status=2,
                    amount="175.25",
                )
                exam = insert(
                    "school_exams",
                    group_id=g,
                    title="Oral",
                    type="recitation",
                    max_score="20.00",
                )
                insert("school_exam_scores", student_id=st, exam_id=exam, score="17.50")

        def command(*args, **kw):
            out = StringIO()
            call_command(*args, stdout=out, **kw)
            return json.loads(out.getvalue())

        def snapshot(slug, label):
            return command("school_data", "snapshot", slug, str(directory / label))

        def rejected(*args, **kw):
            try:
                command(*args, **kw)
            except CommandError:
                return
            raise AssertionError("Expected operation to fail")

        neighbor = snapshot("beta", "neighbor")
        for slug in ("alpha", "gamma"):
            tenant = tenants[slug]
            before = directory / (slug + "-before")
            baseline = snapshot(slug, before.name)
            source = directory / (slug + "-source")
            report = command(
                "export_legacy_school",
                str(tenant.pk),
                str(source),
                service="legacy_test",
                media_dir=str(directory),
            )
            assert report["counts"]["student"] == 1 and report["attendance"] == {"p": 1}
            assert (
                report["feeAmountsByStatus"] == {"paid": "175.25"}
                and report["examScoreTotal"] == "17.50"
            )
            args = {"expected_current": baseline["sha256"]}
            assert (
                command("school_data", "rehearse", slug, str(source), **args)["result"]
                == "rehearsed"
            )
            command("school_data", "compare", slug, str(before))
            assert (
                command("school_data", "apply", slug, str(source), **args)["result"]
                == "applied"
            )
            assert (
                command("school_data", "apply", slug, str(source), **args)["result"]
                == "already-matches"
            )
            command("school_data", "compare", slug, str(source))
            with override_settings(ALLOWED_HOSTS=["testserver"]):
                session, student, photo_id = pilot[slug]
                api = APIClient()
                api.credentials(HTTP_X_TENANT=slug)
                auth = api.post(
                    "/api/identity/login/email",
                    {
                        "email": "admin4@example.test",
                        "password": "Teaching-Example-985",
                    },
                    format="json",
                )
                assert auth.status_code == 200
                token = auth.json()["auth"]["jwtToken"]["token"]
                api.credentials(
                    HTTP_X_TENANT=slug, HTTP_AUTHORIZATION="Bearer " + token
                )
                roster = api.get(
                    "/api/v1/mobile/teacher/attendance-roster",
                    {"sessionId": session, "date": "2026-12-07"},
                ).json()["students"]
                assert (
                    len(roster) == 1
                    and roster[0]["id"] == student
                    and roster[0]["status"] == "p"
                )
                assert roster[0]["quranProgress"][0]["toAyah"] == 7
                img = api.get("/api/files/" + photo_id)
                assert (
                    img.status_code == 200
                    and img.content == (directory / (photo_id + ".jpg")).read_bytes()
                )
                submitted = api.post(
                    "/api/v1/attendance/batch",
                    {
                        "sessionId": session,
                        "date": "2026-12-07",
                        "records": [
                            {
                                "studentId": student,
                                "status": "p",
                                "expectedRevision": roster[0]["revision"],
                                "hifzNotes": "Pilot correction",
                            }
                        ],
                    },
                    format="json",
                )
                assert submitted.status_code == 200
            with worker_scope(tenant.pk, tenant.version):
                assert Group.objects.get().name == slug + " pilot"
                m = Mark.objects.get()
                assert m.progress[0]["toAyah"] == 7 and len(m.revision) == 64
                Group.objects.filter(pk=m.lesson.group_id).update(
                    name="post-cutover change"
                )
            rejected(
                "school_data",
                "apply",
                slug,
                str(before),
                expected_current=report["sha256"],
            )
            identity = command("checkpoint_school_identity", slug)
            with worker_scope(tenant.pk, tenant.version):
                admin = Account.objects.filter(role__iexact="admin").first()
                old = admin.epoch
                Account.objects.filter(pk=admin.pk).update(epoch=old + 1)
            rejected("checkpoint_school_identity", slug, expect=identity["sha256"])
            changed = snapshot(slug, slug + "-delta")
            delta = directory / (slug + "-review")
            counts = command(
                "review_school_delta",
                str(tenant.pk),
                str(source),
                str(directory / (slug + "-delta")),
                str(delta),
            )
            assert counts["group"] == counts["mark"] == counts["occurrence"] == 1
            assert sum(counts.values()) == 3
            assert list(
                json.loads(delta.read_text())["tables"]["occurrence"].values()
            ) == [{"change": "created"}]
            assert list(json.loads(delta.read_text())["tables"]["group"].values()) == [
                {"change": "updated", "fields": ["name"]}
            ]
            broken = json.loads(source.read_text())["data"]
            broken["tables"]["student"][0]["group_id"] = str(uuid4())
            invalid = directory / (slug + "-bad")
            invalid.write_text(
                json.dumps(pack(tenant.pk, broken["configuration"], broken["tables"]))
            )
            rejected(
                "school_data",
                "apply",
                slug,
                str(invalid),
                expected_current=changed["sha256"],
            )
            command("school_data", "compare", slug, str(directory / (slug + "-delta")))
            command(
                "school_data",
                "apply",
                slug,
                str(before),
                expected_current=changed["sha256"],
            )
            command("school_data", "compare", slug, str(before))
            rejected("checkpoint_school_identity", slug, expect=identity["sha256"])
            with worker_scope(tenant.pk, tenant.version):
                Account.objects.filter(pk=admin.pk).update(epoch=old)
            command("checkpoint_school_identity", slug, expect=identity["sha256"])
            rejected(
                "school_data",
                "apply",
                "beta",
                str(source),
                expected_current=neighbor["sha256"],
            )
            command("school_data", "compare", "beta", str(directory / "neighbor"))
        print(
            "Shared and dedicated legacy exports, dry runs, reconciliation, retries, stale-baseline rejection, atomic failure, restoration and neighbor isolation passed."
        )
