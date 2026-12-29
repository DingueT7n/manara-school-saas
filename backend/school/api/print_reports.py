from calendar import monthrange
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from io import BytesIO
from zoneinfo import ZoneInfo
from django.db.models import Count, Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers as s
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from identity.views import Protected
from school.models import Configuration, Discipline, Group, Mark, Student, Teacher
from .academic import require_admin
from .attendance import recorded
from .common import groups, item, page, uuid_value
from .directory import filtered_students, students, visible_students, readable_groups
from .schedule import lessons, session_data


def school_now():
    zone = Configuration.objects.get().values.get("SchoolTimezone", "Africa/Algiers")
    return timezone.localtime(timezone.now(), ZoneInfo(zone))


def branding(school):
    return {"tenantName": school.name or school.slug, "tenantLogoUrl": None}


def name(student):
    return f"{student.first} {student.last}"


def lesson_row(row):
    data = session_data(row)
    return {
        key: data[key]
        for key in (
            "groupId",
            "groupName",
            "day",
            "startTime",
            "period",
            "subjectName",
            "subjectIcon",
            "teacherName",
            "notes",
        )
    } | {
        "sessionId": row.id,
        "durationMinutes": row.minutes,
        "room": row.group.details.get("room"),
    }


def progress(mark):
    values = mark.progress if mark else []
    result = {
        k: [v for v in values if v["activityType"] == k]
        for k in ("memorization", "revision", "matn")
    }
    label = ((mark.legacy.get("hifzSurah") or "") if mark else "").strip()
    if label and not result["memorization"]:

        def parse(key):
            try:
                return int(mark.legacy[key])
            except (TypeError, ValueError, KeyError):
                return None

        first, last = parse("hifzFrom"), parse("hifzTo")
        display = (
            f"{label}، الآيات {first}-{last}"
            if first is not None and last is not None
            else label
        )
        result["memorization"].append(
            {
                "id": "00000000-0000-0000-0000-000000000000",
                "activityType": "memorization",
                "targetType": "surah",
                "outcome": "completed",
                "surahNumber": None,
                "surahNameArabic": label,
                "surahNameEnglish": None,
                "fromAyah": first,
                "toAyah": last,
                "hizbNumber": None,
                "displayReference": display,
                "notes": None,
                "sortOrder": -1,
            }
        )
    return result


def teacher_row(t):
    return {
        "id": t.id,
        "name": t.name,
        **{
            k: t.details.get(k) for k in ("phone", "degree", "position", "memorization")
        },
    }


def print_students(q):
    q = q.annotate(
        p=Count(
            "marks", distinct=True, filter=Q(marks__removed=False, marks__status="p")
        ),
        a=Count(
            "marks", distinct=True, filter=Q(marks__removed=False, marks__status="a")
        ),
        d=Count("discipline", distinct=True, filter=Q(discipline__retired=False)),
    )
    for x in q:
        yield {
            "id": x.id,
            "code": x.code,
            "fullName": name(x),
            "dateOfBirth": x.details.get("dob"),
            "groupName": x.group.name if x.group else None,
            "schoolLevel": x.details.get("schoolLevel"),
            "quranLevel": x.details.get("level"),
            "sex": x.details.get("sex"),
            "guardianName": x.details.get("guardian"),
            "guardianPhone": x.details.get("phone"),
            "presentCount": x.p,
            "absentCount": x.a,
            "disciplineCount": x.d,
        }


def history_row(m):
    lesson = lesson_row(m.lesson)
    return {
        "attendanceId": m.id,
        "studentId": m.student_id,
        "sessionId": m.lesson_id,
        "date": m.date,
        "status": m.status,
        "groupName": lesson["groupName"],
        "sessionDay": lesson["day"],
        "sessionStartTime": lesson["startTime"],
        "subjectName": lesson["subjectName"],
        "attendanceNotes": m.legacy.get("hifzNotes"),
        "recordedBy": recorded(m),
        **progress(m),
    }


def report_range(r, now):
    end = (
        min(s.DateField().run_validation(r.query_params["toDate"]), now.date())
        if "toDate" in r.query_params
        else now.date()
    )
    previous = end.replace(day=1) - timedelta(days=1)
    start = (
        s.DateField().run_validation(r.query_params["fromDate"])
        if "fromDate" in r.query_params
        else previous.replace(
            day=min(end.day, monthrange(previous.year, previous.month)[1])
        )
    )
    if not 0 <= (end - start).days <= 366:
        raise ValidationError(
            "Select an ordered attendance range of at most 366 days apart."
        )
    return start, end


def detail_rows(people, scope, start, end, now):
    sessions = {row.id: row for row in scope}
    schedule = set()
    for row in sessions.values():
        day = max(start, row.created.date())
        day += timedelta(days=(row.weekday - day.weekday()) % 7)
        while day <= end:
            if day != now.date() or datetime.combine(day, row.start) + timedelta(
                minutes=row.minutes
            ) <= now.replace(tzinfo=None):
                schedule.add((row.pk, day))
            day += timedelta(days=7)
    if max(1, len(people)) * len(schedule) > 50_000:
        raise ValidationError("Reduce the attendance range or group size.")
    ids = [p.pk for p in people]
    marks = defaultdict(dict)
    for m in Mark.objects.filter(
        student_id__in=ids,
        lesson_id__in=sessions,
        date__range=(start, end),
        removed=False,
    ):
        marks[m.student_id][m.lesson_id, m.date] = m
    discipline = defaultdict(list)
    for d in Discipline.objects.filter(
        student_id__in=ids,
        lesson_id__in=sessions,
        date__range=(start, end),
        retired=False,
    ).order_by("created", "id"):
        discipline[d.student_id, d.lesson_id, d.date].append(
            {
                "id": d.id,
                "occurredOn": d.date,
                "punishment": d.punishment,
                "method": d.method,
                "reason": d.reason,
                "notes": d.notes,
            }
        )
    result = {}
    for person in people:
        keys = {
            (pk, day)
            for pk, day in schedule
            if day >= person.created.date() and sessions[pk].group_id == person.group_id
        } | marks[person.pk].keys()
        rows = []
        for pk, day in sorted(
            keys, key=lambda k: (-k[1].toordinal(), sessions[k[0]].start, k[0])
        ):
            row = lesson_row(sessions[pk])
            m = marks[person.pk].get((pk, day))
            rows.append(
                {
                    "sessionId": pk,
                    "attendanceId": m.id if m else None,
                    "date": day,
                    "status": m.status if m else "unknown",
                    "isMarked": bool(m),
                    "sessionDay": row["day"],
                    "sessionStartTime": row["startTime"],
                    "sessionNotes": row["notes"],
                    "attendanceNotes": m.legacy.get("hifzNotes") if m else None,
                    **{
                        k: row[k]
                        for k in (
                            "groupName",
                            "durationMinutes",
                            "subjectName",
                            "teacherName",
                            "room",
                        )
                    },
                    **progress(m),
                    "discipline": discipline[person.pk, pk, day],
                }
            )
        result[person.pk] = rows
    return result


class PrintReports(Protected):
    def group_report(self, r, groupId, **kw):
        require_admin(r.user)
        group = item(Group.objects, groupId)
        teachers = (
            Teacher.objects.filter(Q(assignments__group=group) | Q(lesson__group=group))
            .distinct()
            .order_by("name", "id")
        )
        q = (
            Student.objects.filter(group=group)
            .select_related("group")
            .order_by("last", "first", "id")
        )
        return Response(
            {
                "branding": branding(self.school),
                "groupId": group.id,
                "groupName": group.name,
                "level": group.details.get("level", ""),
                "room": group.details.get("room"),
                "sessionsPerWeek": group.details.get("sessPerWeek", 0),
                "scheduleTime": group.details.get("scheduleTime"),
                "teachers": [teacher_row(t) for t in teachers],
                "students": list(print_students(q)),
            }
        )

    def teacher_report(self, r, **kw):
        require_admin(r.user)
        rows = []
        for t in Teacher.objects.prefetch_related("assignments__group").order_by(
            "name", "id"
        ):
            rows.append(
                {
                    **teacher_row(t),
                    "status": "active" if t.active else "inactive",
                    "hireDate": t.details.get("hireDate"),
                    "groups": sorted({a.group.name for a in t.assignments.all()}),
                }
            )
        return Response({"branding": branding(self.school), "teachers": rows})

    def schedule(self, r, **kw):
        return Response(
            {
                "branding": branding(self.school),
                "sessions": [
                    lesson_row(x)
                    for x in lessons(r.user).order_by(
                        "weekday", "start", "group__name", "id"
                    )
                ],
            }
        )

    def session_report(self, r, sessionId, **kw):
        require_admin(r.user)
        row = lesson_row(item(lessons(r.user), sessionId))
        q = (
            Mark.objects.filter(lesson_id=sessionId, removed=False)
            .select_related("student")
            .order_by("-date", "student__last", "student__first", "id")
        )
        count = q.count()
        return Response(
            {
                **{
                    k: row[k]
                    for k in (
                        "sessionId",
                        "groupName",
                        "day",
                        "startTime",
                        "durationMinutes",
                        "subjectName",
                        "teacherName",
                        "room",
                    )
                },
                "branding": branding(self.school),
                "totalCount": count,
                "isTruncated": count > 10000,
                "attendance": [
                    {
                        "attendanceId": m.pk,
                        "studentId": m.student_id,
                        "studentCode": m.student.code,
                        "studentName": name(m.student),
                        "date": m.date,
                        "status": m.status,
                        "notes": m.legacy.get("hifzNotes"),
                        **progress(m),
                    }
                    for m in q[:10000]
                ],
            }
        )

    def history(self, r, studentId, **kw):
        printing = self.action == "print_history"
        if printing:
            require_admin(r.user)
        person = item(visible_students(r.user), studentId)
        q = Mark.objects.filter(
            student=person, lesson__group__in=readable_groups(r.user), removed=False
        ).select_related("lesson__teacher", "lesson__group", "lesson__subject", "actor")
        if not printing:
            return page(r, q, history_row, 400, 20)
        count = q.count()
        return Response(
            {
                "branding": branding(self.school),
                "studentId": person.id,
                "studentCode": person.code,
                "studentName": name(person),
                "groupName": person.group.name if person.group else None,
                "attendance": [
                    history_row(m)
                    for m in q.order_by("-date", "-created", "-id")[:10000]
                ],
                "totalCount": count,
                "isTruncated": count > 10000,
            }
        )

    print_history = history

    def attendance_detail(self, r, studentId=None, groupId=None, **kw):
        now = school_now()
        start, end = report_range(r, now)
        info = {"branding": branding(self.school), "fromDate": start, "toDate": end}
        if groupId:
            group = item(groups(r.user), groupId)
            people = list(
                students(r.user).filter(group=group).order_by("last", "first", "id")
            )
            rows = detail_rows(
                people, lessons(r.user).filter(group=group), start, end, now
            )
            return Response(
                {
                    **info,
                    "groupId": group.id,
                    "groupName": group.name,
                    "students": [
                        {
                            "studentId": p.id,
                            "studentName": name(p),
                            "studentCode": p.code,
                            "status": "active" if p.active else "inactive",
                            "sessions": rows[p.id],
                        }
                        for p in people
                    ],
                }
            )
        p = item(visible_students(r.user), studentId)
        from school.models import Lesson

        scope = (
            Lesson.objects.filter(group__in=readable_groups(r.user))
            .select_related("group", "subject", "teacher")
            .filter(
                Q(group_id=p.group_id)
                | Q(
                    marks__student=p,
                    marks__removed=False,
                    marks__date__range=(start, end),
                )
            )
            .distinct()
        )
        return Response(
            {
                **info,
                "studentId": p.id,
                "studentName": name(p),
                "studentCode": p.code,
                "groupName": p.group.name if p.group else None,
                "sessions": detail_rows([p], scope, start, end, now)[p.pk],
            }
        )

    def export(self, r, **kw):
        from openpyxl import Workbook
        from openpyxl.cell.cell import Cell, ILLEGAL_CHARACTERS_RE
        from openpyxl.utils import get_column_letter

        require_admin(r.user)
        q = Group.objects.prefetch_related("assignments__teacher").order_by(
            "name", "id"
        )
        if group := r.query_params.get("groupId"):
            q = q.filter(id=uuid_value(group))
        people = list(
            filtered_students(r).order_by("group__name", "last", "first", "id")[:10001]
        )
        classes = list(q[:10001])
        if max(len(people), len(classes)) > 10000:
            raise ValidationError("Export exceeds 10000 rows. Narrow the filters.")
        counts = Counter(p.group_id for p in people)
        book = Workbook()
        sheet = book.active
        sheet.title = "الطلاب"
        sheet.append(
            [
                "الرمز",
                "الاسم",
                "اللقب",
                "الفوج",
                "المستوى القرآني",
                "المستوى الدراسي",
                "الجنس",
                "الحالة",
                "الأجزاء المحفوظة",
            ]
        )

        def append(sheet, values):
            cells = []
            for v in values:
                if isinstance(v, str):
                    cell = Cell(sheet, value=ILLEGAL_CHARACTERS_RE.sub("", v))
                    cell.data_type = "s"
                    cells.append(cell)
                else:
                    cells.append(v)
            sheet.append(cells)

        for p in people:
            append(
                sheet,
                [
                    p.code,
                    p.first,
                    p.last,
                    p.group.name if p.group else None,
                    p.details.get("level"),
                    p.details.get("schoolLevel"),
                    p.details.get("sex"),
                    "active" if p.active else "inactive",
                    p.details.get("memorizedJuz", 0),
                ],
            )
        sheet = book.create_sheet("الأفواج")
        sheet.append(
            [
                "الفوج",
                "المستوى",
                "القاعة",
                "المعلم الرئيسي",
                "الحصص / الأسبوع",
                "الطلاب المطابقون للتصفية",
            ]
        )
        for g in classes:
            primary = next(
                (a.teacher.name for a in g.assignments.all() if a.primary), None
            )
            append(
                sheet,
                [
                    g.name,
                    g.details.get("level"),
                    g.details.get("room"),
                    primary,
                    g.details.get("sessPerWeek", 0),
                    counts[g.pk],
                ],
            )
        for sheet in book:
            sheet.sheet_view.rightToLeft = True
            sheet.freeze_panes = "A2"
            sheet.auto_filter.ref = sheet.dimensions
            for i in range(1, sheet.max_column + 1):
                sheet.column_dimensions[get_column_letter(i)].width = 24
        out = BytesIO()
        book.save(out)
        return HttpResponse(
            out.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "Content-Disposition": "attachment; filename=school-directory.xlsx",
                "Cache-Control": "private, no-store",
            },
        )
