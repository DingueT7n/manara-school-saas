import re
import secrets
from zoneinfo import ZoneInfo
from school.models import Configuration
from django.utils import timezone
from django.db.models import Count, Q
from rest_framework import serializers as s
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from identity.views import Protected
from school.models import Mark, Occurrence, Student
from .catalog import SURAHS
from .common import OK, array, groups, item, optional, page, uuid_value
from .directory import filtered_students, mobile_student, students, avatar_url
from .quran import targets, choice
from .schedule import lessons, locked_lesson, session_data


class RevisionConflict(APIException):
    status_code = 409
    default_detail = (
        "Attendance changed since it was loaded. Refresh and review before saving."
    )


def conflict(r):
    return Response(
        {
            "status": 409,
            "code": "domain.conflict",
            "errorType": "School.Attendance.RevisionConflict",
            "title": "Attendance conflict",
            "detail": str(RevisionConflict.default_detail),
            "instance": f"{r.method} {r.path}",
        },
        status=409,
        content_type="application/problem+json",
    )


def recorded(m):
    return {
        "userId": m.actor_id,
        "displayName": m.actor.profile.get("displayName"),
        "recordedAtUtc": m.modified or m.created,
        "isUpdate": bool(m.modified),
    }


def read_mark(m):
    return {
        "id": m.id,
        "sessionId": m.lesson_id,
        "studentId": m.student_id,
        "studentFirstName": m.student.first,
        "studentLastName": m.student.last,
        "date": m.date,
        "status": m.status,
        "revision": m.revision,
        "createdAtUtc": m.created,
        "lastModifiedUtc": m.modified,
        "recordedBy": recorded(m),
        "quranProgress": m.progress,
        "sessionDay": session_data(m.lesson)["day"],
        "sessionStartTime": m.lesson.start,
        "sessionSubject": m.lesson.details.get("subject"),
        **{
            k: m.legacy.get(k) for k in ("hifzSurah", "hifzFrom", "hifzTo", "hifzNotes")
        },
    }


def batch(user, data):
    row = locked_lesson(user, data.get("sessionId"), "attendance")
    date = s.DateField().run_validation(data.get("date"))
    occ = Occurrence.objects.filter(lesson=row, date=date).first()
    marks = {m.student_id: m for m in Mark.objects.filter(lesson=row, date=date)}
    if (occ and occ.cancelled) or (
        not occ
        and row.weekday != date.weekday()
        and not any(not m.removed for m in marks.values())
    ):
        raise ValidationError(
            "Attendance requires a scheduled or active dated session."
        )
    rows = array(data.get("records"))
    replace = s.BooleanField().run_validation(data.get("replaceMissingRecords", False))
    guarded = any(r.get("expectedRevision") is not None for r in rows)
    ids = [uuid_value(r.get("studentId")) for r in rows]
    if len(set(ids)) != len(ids):
        raise ValidationError("Duplicate student in attendance batch.")
    if Student.objects.filter(group_id=row.group_id, id__in=ids).count() != len(ids):
        from rest_framework.exceptions import PermissionDenied

        raise PermissionDenied("Student does not belong to this session group.")
    planned = []
    for raw, student_id in zip(rows, ids):
        m = marks.get(student_id)
        exists = m is not None and not m.removed
        revision = raw.get("expectedRevision")
        if guarded:
            if (
                replace
                or not isinstance(revision, str)
                or not re.fullmatch(r"missing|[0-9a-f]{64}", revision)
            ):
                raise ValidationError(
                    "Every guarded row needs a revision; replacement must be disabled."
                )
            if revision != (m.revision if exists else "missing"):
                raise RevisionConflict()
        status = choice(
            raw.get("status"), {"p": "p|present|حاضر", "a": "a|absent|غائب"}
        )
        explicit = raw.get("quranProgress") is not None
        progress = (
            targets(raw["quranProgress"], row.details.get("mtnName"), True)
            if explicit
            else (m.progress if exists else [])
        )
        legacy = {
            k: optional(raw.get(k), 1000)
            for k in ("hifzSurah", "hifzFrom", "hifzTo", "hifzNotes")
        }
        if status == "a" and (
            legacy["hifzSurah"]
            or any(p["outcome"] in ("completed", "partial") for p in progress)
        ):
            raise ValidationError(
                "An absent student cannot have completed or partial work."
            )
        if explicit and not legacy["hifzSurah"]:
            ref = next(
                (
                    p
                    for p in progress
                    if p["activityType"] == "memorization"
                    and p["targetType"] == "surah"
                ),
                None,
            )
            if ref:
                for k, v in (
                    ("hifzSurah", "surahNumber"),
                    ("hifzFrom", "fromAyah"),
                    ("hifzTo", "toAyah"),
                ):
                    legacy[k] = str(ref[v]) if ref[v] is not None else None
                legacy["hifzNotes"] = legacy["hifzNotes"] or ref["notes"]
        if not explicit and not any(legacy.values()) and exists:
            legacy = m.legacy
        m = m or Mark(lesson=row, student_id=student_id, date=date)
        m.status, m.actor, m.legacy, m.progress, m.removed = (
            status,
            user,
            legacy,
            progress,
            False,
        )
        m.modified = timezone.now() if exists else None
        m.revision = secrets.token_hex(32)
        planned.append(m)
    if not occ:
        Occurrence.objects.create(lesson=row, date=date)
    for m in planned:
        m.save()
    if replace:
        Mark.objects.filter(lesson=row, date=date).exclude(student_id__in=ids).update(
            removed=True
        )


class Attendance(Protected):
    def save_batch(self, r, **kw):
        try:
            batch(r.user, r.data)
        except RevisionConflict:
            return conflict(r)
        return Response(OK)

    def read(self, r, **kw):
        row = item(lessons(r.user), r.query_params.get("sessionId"))
        date = s.DateField().run_validation(r.query_params.get("date"))
        query = row.marks.filter(date=date, removed=False).select_related(
            "student", "actor", "lesson__group", "lesson__teacher"
        )
        return Response(
            [read_mark(m) for m in query.order_by("student__last", "student__first")]
        )

    def history(self, r, studentId=None, **kw):
        a = item(students(r.user), studentId or r.query_params.get("studentId"))
        q = Mark.objects.filter(
            student=a, removed=False, lesson__group__in=groups(r.user)
        ).select_related("actor", "lesson")

        def log(m):
            return {
                "id": m.id,
                "studentId": a.id,
                "sessionId": m.lesson_id,
                "date": m.date,
                "status": m.status,
                **m.legacy,
                "sessionDay": session_data(m.lesson)["day"],
                "sessionStartTime": m.lesson.start,
                "sessionSubject": m.lesson.details.get("subject"),
                "recordedBy": recorded(m),
                **{
                    k: [p for p in m.progress if p["activityType"] == k]
                    for k in ("memorization", "revision", "matn")
                },
            }

        return page(r, q, log)

    def absent(self, r, **kw):
        q = Mark.objects.filter(
            lesson__group__in=groups(r.user),
            date=timezone.localdate(
                timezone=ZoneInfo(
                    Configuration.objects.get().values.get(
                        "SchoolTimezone", "Africa/Algiers"
                    )
                )
            ),
            removed=False,
            status="a",
        )
        return Response({"count": q.count()})

    def report(self, r, id, **kw):
        group = item(groups(r.user), id)
        q = (
            Mark.objects.filter(lesson__group=group, removed=False)
            .values("student_id", "student__first", "student__last")
            .annotate(
                p=Count("pk", filter=Q(status="p")), a=Count("pk", filter=Q(status="a"))
            )
        )
        return Response(
            [
                {
                    "studentId": x["student_id"],
                    "studentName": x["student__first"] + " " + x["student__last"],
                    "presentCount": x["p"],
                    "absentCount": x["a"],
                    "totalCount": x["a"] + x["p"],
                }
                for x in q
            ]
        )


class Mobile(Protected):
    def listing(self, r, **kw):
        groups(r.user)  # Mobile teaching endpoints require a teacher or administrator.
        return page(r, filtered_students(r).filter(active=True), mobile_student, 5, 5)

    def overview(self, r, **kw):
        date = s.DateField().run_validation(r.query_params.get("date"))
        items = []
        scope = lessons(r.user)
        occasions = {
            o.lesson_id: o
            for o in Occurrence.objects.filter(
                lesson__in=scope, date=date
            ).select_related("teacher")
        }
        counts = {
            x["lesson_id"]: x
            for x in Mark.objects.filter(lesson__in=scope, date=date, removed=False)
            .values("lesson_id")
            .annotate(
                p=Count("pk", filter=Q(status="p")), a=Count("pk", filter=Q(status="a"))
            )
        }
        for row in scope.filter(Q(weekday=date.weekday()) | Q(id__in=occasions)):
            occ = occasions.get(row.id)
            if occ and occ.cancelled:
                continue
            data = session_data(row, occ)
            entry = {
                k: data[k]
                for k in (
                    "id",
                    "groupId",
                    "groupName",
                    "teacherId",
                    "teacherName",
                    "day",
                    "startTime",
                    "sessionSubjectId",
                    "subject",
                    "subjectName",
                    "subjectIcon",
                    "subjectKind",
                )
            }
            n = counts.get(row.id, {"a": 0, "p": 0})
            items.append(
                dict(
                    entry,
                    durationMinutes=data["durationMin"],
                    presentCount=n["p"],
                    absentCount=n["a"],
                )
            )
        items.sort(key=lambda i: (i["startTime"], str(i["id"])))
        return Response(
            {
                "date": date,
                "sessions": items,
                "presentCount": sum(i["presentCount"] for i in items),
                "absentCount": sum(i["absentCount"] for i in items),
            }
        )

    def roster(self, r, **kw):
        date = s.DateField().run_validation(r.query_params.get("date"))
        row = item(lessons(r.user), r.query_params.get("sessionId"))
        data = session_data(row)
        session = {
            k: data[k]
            for k in (
                "id",
                "groupId",
                "groupName",
                "day",
                "startTime",
                "sessionSubjectId",
                "subjectName",
                "subjectIcon",
                "subjectKind",
            )
        }
        session["durationMinutes"] = row.minutes
        saved = {
            m.student_id: m
            for m in row.marks.filter(date=date, removed=False).select_related("actor")
        }
        rows = []
        for a in Student.objects.filter(group_id=row.group_id, active=True).order_by(
            "last", "first", "id"
        )[:500]:
            m = saved.get(a.pk)
            rows.append(
                {
                    "id": a.id,
                    "code": a.code,
                    "fullName": f"{a.first} {a.last}".strip(),
                    "profileImageUrl": avatar_url(a),
                    "schoolLevel": a.details.get("schoolLevel"),
                    "quranLevel": a.details.get("level"),
                    "status": m.status if m else None,
                    "attendanceNotes": m.legacy.get("hifzNotes") if m else None,
                    "recordedBy": recorded(m) if m else None,
                    "quranProgress": m.progress if m else [],
                    "revision": m.revision if m else "missing",
                }
            )
        return Response({"date": date, "session": session, "students": rows})

    def catalog(self, r, **kw):
        return Response(
            {"surahs": SURAHS, "hizbs": [{"number": i} for i in range(1, 61)]}
        )
