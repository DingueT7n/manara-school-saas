from datetime import time
from django.db.models import Q
from rest_framework import serializers as s
from rest_framework.response import Response
from identity.views import Protected
from school.models import Mark, Occurrence
from .attendance import recorded
from .catalog import SURAHS
from .common import item
from .directory import students, mobile_student, avatar_url
from .print_reports import school_now
from .schedule import lessons, session_data


def stamp(m):
    return {
        "attendanceId": m.id,
        "status": m.status,
        "hifzSurah": m.legacy.get("hifzSurah"),
        "hifzFrom": m.legacy.get("hifzFrom"),
        "hifzTo": m.legacy.get("hifzTo"),
        "notes": m.legacy.get("hifzNotes"),
        "quranProgress": m.progress,
        "recordedBy": recorded(m),
    }


def continuation(q):
    for entries in (
        q.filter(
            progress__contains=[{"activityType": "memorization", "targetType": "surah"}]
        )
        .order_by("-date", "-created", "-id")
        .values_list("progress", flat=True)
        .iterator()
    ):
        for p in reversed(entries):
            if (
                p.get("activityType") != "memorization"
                or p.get("targetType") != "surah"
                or not p.get("surahNumber")
            ):
                continue
            num = p.get("endSurahNumber") or p["surahNumber"]
            last = SURAHS[num - 1]
            start = 1 if num != p["surahNumber"] else p.get("fromAyah")
            end = p.get("toAyah")
            advance = (
                p.get("outcome") == "completed"
                and (end is None or end >= last["ayahCount"])
                and num < 114
            )
            suggested = SURAHS[num if advance else num - 1]
            return {
                "lastSurahNumber": num,
                "lastSurahName": last["nameArabic"],
                "lastFromAyah": start,
                "lastToAyah": end,
                "lastOutcome": p.get("outcome"),
                "suggestedSurahNumber": suggested["number"],
                "suggestedSurahName": suggested["nameArabic"],
                "suggestedFromAyah": 1
                if advance
                else end + 1
                if end and end < last["ayahCount"]
                else start,
                "advancedToNextSurah": advance,
                "notes": p.get("notes"),
            }


class Scan(Protected):
    def context(self, r, id, **kw):
        p = item(students(r.user), id)
        now = school_now()
        day = s.DateField().run_validation(r.query_params.get("date", now.date()))
        visible = lessons(r.user)
        scope = visible.filter(group_id=p.group_id)
        overrides = {
            o.lesson_id: o
            for o in Occurrence.objects.filter(
                lesson__in=scope, date=day
            ).select_related("teacher")
        }
        q = Mark.objects.filter(
            student=p, removed=False, lesson__in=visible, date__lte=day
        ).select_related("actor", "lesson__subject")
        current = {m.lesson_id: m for m in q.filter(date=day)}
        history = q.filter(date__lt=day).order_by(
            "-date", "-lesson__start", "-created", "-id"
        )
        last = history.first()
        last_performance = None
        if last:
            last_performance = stamp(last)
            last_performance.update(
                date=last.date,
                sessionId=last.lesson_id,
                attendanceStatus=last_performance.pop("status"),
                sessionSubject=last.lesson.subject.code
                if last.lesson.subject_id
                else last.lesson.details.get("subject"),
            )
        sessions = []
        for row in scope.filter(Q(weekday=day.weekday()) | Q(id__in=overrides)):
            occ = overrides.get(row.id)
            if occ and occ.cancelled:
                continue
            data = session_data(row, occ)
            prev = (
                history.filter(lesson__subject_id=row.subject_id).first()
                if row.subject_id
                else history.filter(
                    lesson__subject=None,
                    lesson__details__subject=row.details.get("subject"),
                ).first()
            )
            m = current.get(row.id)
            sessions.append(
                {
                    **{
                        k: data[k]
                        for k in (
                            "id",
                            "groupId",
                            "groupName",
                            "teacherId",
                            "teacherName",
                            "startTime",
                            "sessionSubjectId",
                            "subjectName",
                            "subjectIcon",
                            "subjectKind",
                            "quranTargets",
                            "mtnName",
                        )
                    },
                    "day": day.strftime("%A"),
                    "durationMinutes": data["durationMin"],
                    "period": data["period"] or "unknown",
                    "subjectCode": data["subject"],
                    "currentAttendance": {**stamp(m), "revision": m.revision}
                    if m
                    else None,
                    "previousAttendance": {**stamp(prev), "date": prev.date}
                    if prev
                    else None,
                }
            )
        sessions.sort(key=lambda x: (x["startTime"], str(x["id"])))

        def priority(x):
            t = time.fromisoformat(x["startTime"])
            diff = now.hour * 60 + now.minute - (t.hour * 60 + t.minute)
            return (0, 0) if 0 <= diff <= x["durationMinutes"] else (1, abs(diff))

        chosen = (
            (min(sessions, key=priority) if day == now.date() else sessions[0])
            if sessions
            else None
        )
        memorization = any(
            x["subjectKind"] == "quran-memorization"
            or any(
                t.get("activityType") == "memorization"
                and t.get("targetType") == "surah"
                for t in x["quranTargets"]
            )
            for x in sessions
        )
        discipline = p.discipline.filter(retired=False).order_by(
            "-date", "-created", "-id"
        )[:5]
        return Response(
            {
                "student": {
                    **mobile_student(p),
                    "firstName": p.first,
                    "lastName": p.last,
                    "profileImageUrl": avatar_url(p),
                },
                "requestedDate": day,
                "sessions": sessions,
                "suggestedSessionId": chosen["id"] if chosen else None,
                "lastPerformance": last_performance,
                "recentDiscipline": [
                    {
                        "id": x.id,
                        "sessionId": x.lesson_id,
                        "occurredOn": x.date,
                        "punishment": x.punishment,
                        "method": x.method,
                        "reason": x.reason,
                        "notes": x.notes,
                    }
                    for x in discipline
                ],
                "quranContinuation": continuation(q) if memorization else None,
            }
        )
