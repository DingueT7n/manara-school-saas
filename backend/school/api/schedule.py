from rest_framework import serializers as s
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from identity.views import Protected
from school.models import Lesson, Occurrence, Teacher, Reference
from .common import (
    DAYS,
    OK,
    day_number,
    groups,
    integer,
    item,
    optional,
    page,
    permitted_group,
    uuid_value,
)
from .quran import targets


def lessons(user):
    return Lesson.objects.filter(group__in=groups(user)).select_related(
        "group", "teacher", "subject"
    )


def session_data(row, occ=None):
    info = row.details
    person = occ.teacher if occ and occ.teacher_id else row.teacher
    return {
        "id": row.id,
        "groupId": row.group_id,
        "groupName": row.group.name,
        "teacherId": person.id if person else None,
        "teacherName": person.name if person else None,
        "day": DAYS[row.weekday],
        "startTime": (occ.start if occ and occ.start else row.start).isoformat(),
        "durationMin": occ.minutes if occ and occ.minutes else row.minutes,
        "sessionSubjectId": row.subject_id,
        "subject": row.subject.code if row.subject_id else info.get("subject", "hifz"),
        "subjectName": row.subject.name
        if row.subject_id
        else info.get("subject", "hifz"),
        "subjectIcon": row.subject.details.get("icon") if row.subject_id else None,
        "subjectKind": row.subject.details["kind"]
        if row.subject_id
        else {"hifz": "quran-memorization", "rev": "quran-revision", "mtn": "matn"}.get(
            info.get("subject", "hifz"), "general"
        ),
        "createdAtUtc": row.created,
        "lastModifiedUtc": None,
        "quranTargets": info.get("quranTargets", []),
        **{
            k: info.get(k)
            for k in ("period", "surah", "fromAya", "toAya", "mtnName", "notes")
        },
    }


def locked_lesson(user, key, cap):
    # All dated attendance/occurrence writers acquire this same row lock before reading marks.
    row = item(Lesson.objects.select_for_update(), key)
    permitted_group(user, row.group_id, cap)
    return row


def occurrence_data(row, date, occ):
    data = session_data(row, occ)
    return {
        "id": occ.id if occ else None,
        "sessionId": row.id,
        "date": date,
        "isPersisted": bool(occ),
        "isScheduledDay": row.weekday == date.weekday(),
        "isCancelled": bool(occ and occ.cancelled),
        "teacherId": data["teacherId"],
        "teacherName": data["teacherName"],
        "startTime": data["startTime"],
        "durationMinutes": data["durationMin"],
        "notes": occ.notes if occ else None,
    }


class Schedule(Protected):
    def collection(self, r, **kw):
        if r.method == "GET":
            q = lessons(r.user)
            if group := r.query_params.get("groupId"):
                q = q.filter(group_id=uuid_value(group))
            if period := r.query_params.get("period"):
                q = q.filter(details__period=period)
            return page(r, q, session_data)
        return self.write(r, Lesson())

    def single(self, r, id, **kw):
        if r.method == "GET":
            return Response(session_data(item(lessons(r.user), id)))
        row = locked_lesson(r.user, id, "sessions")
        if r.method == "DELETE":
            if row.marks.exists():
                raise ValidationError(
                    "Attendance history prevents deleting this session."
                )
            row.occurrences.all().delete()
            row.delete()
            return Response(OK)
        return self.write(r, row)

    def write(self, r, row):
        data = r.data
        row.group = item(groups(r.user, "sessions"), data.get("groupId", row.group_id))
        if "teacherId" in data:
            row.teacher = (
                item(Teacher.objects.filter(active=True), data["teacherId"])
                if data["teacherId"]
                else None
            )
        if data.get("sessionSubjectId"):
            row.subject = item(
                Reference.objects.filter(family="session", retired=False),
                data["sessionSubjectId"],
            )
        elif "subject" in data or row._state.adding or "sessionSubjectId" in data:
            row.subject = Reference.objects.filter(
                family="session", retired=False, code=data.get("subject", "hifz")
            ).first()
        if row.weekday is None or "day" in data:
            row.weekday = day_number(data.get("day"))
        if row.start is None or "startTime" in data:
            row.start = s.TimeField().run_validation(data.get("startTime"))
        if "durationMin" in data:
            row.minutes = integer(data["durationMin"], 1, 1440)
        for k in ("subject", "period", "surah", "fromAya", "toAya", "mtnName", "notes"):
            if k in data:
                row.details[k] = optional(data[k], 1000)
        if "quranTargets" in data:
            row.details["quranTargets"] = targets(
                data["quranTargets"] or [], row.details.get("mtnName")
            )
        row.save()
        return Response(session_data(row))

    def occurrence(self, r, id, date, **kw):
        day = s.DateField().run_validation(date)
        row = (
            item(lessons(r.user), id)
            if r.method == "GET"
            else locked_lesson(r.user, id, "sessions")
        )
        occ = Occurrence.objects.filter(lesson=row, date=day).first()
        if r.method == "DELETE":
            if row.marks.filter(date=day, removed=False).exists():
                raise ValidationError("Cannot reset an occurrence with attendance.")
            if occ:
                occ.delete()
            return Response(OK)
        if r.method == "PUT":
            occ = occ or Occurrence(lesson=row, date=day)
            occ.cancelled = s.BooleanField().run_validation(r.data.get("isCancelled"))
            if occ.cancelled and row.marks.filter(date=day, removed=False).exists():
                raise ValidationError("Cannot cancel an occurrence with attendance.")
            occ.start = s.TimeField(allow_null=True).run_validation(
                r.data.get("startTime")
            )
            minutes = r.data.get("durationMinutes")
            occ.minutes = integer(minutes, 1, 1440) if minutes is not None else None
            occ.teacher = (
                item(Teacher.objects.filter(active=True), r.data["teacherId"])
                if r.data.get("teacherId")
                else None
            )
            occ.notes = optional(r.data.get("notes"), 1000)
            occ.save()
        return Response(occurrence_data(row, day, occ))
