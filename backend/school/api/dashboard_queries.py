from datetime import timedelta
from django.db.models import Count, Q, Value, CharField, IntegerField
from django.db.models.fields.json import KeyTextTransform
from django.db.models.functions import Coalesce, Cast
from school.models import Discipline, Group, Lesson, Mark, Occurrence, Teacher
from .common import admin, groups, teacher
from .directory import visible_students
from .print_reports import name
from .schedule import session_data


def attendance_week(scope, sessions, today):
    first = today - timedelta(days=6)
    counts = (
        Mark.objects.filter(
            student__in=scope,
            lesson__in=sessions,
            removed=False,
            date__range=(first, today),
        )
        .values("date")
        .annotate(
            p=Count("pk", filter=Q(status="p")), a=Count("pk", filter=Q(status="a"))
        )
    )
    days = {x["date"]: (x["p"], x["a"]) for x in counts}
    trend = []
    for i in range(7):
        day = first + timedelta(days=i)
        p, a = days.get(day, (0, 0))
        trend.append(
            {
                "date": day,
                "present": p,
                "absent": a,
                "total": p + a,
                "attendanceRate": round(100 * p / (p + a), 1) if p + a else 0,
            }
        )
    return trend


def dashboard_overview(user, today):
    """Read the dashboard inside the current tenant transaction."""
    scope = visible_students(user)
    active = scope.filter(active=True)
    if user.role.lower() == "student":
        visible = Group.objects.filter(id__in=scope.values("group_id"))
        teachers = Teacher.objects.filter(assignments__group__in=visible).distinct()
    else:
        visible = groups(user)
        teachers = (
            Teacher.objects.all()
            if admin(user)
            else Teacher.objects.filter(pk=teacher(user).id)
        )
    sessions = Lesson.objects.filter(group__in=visible).select_related(
        "group", "subject", "teacher"
    )
    trend = attendance_week(scope, sessions, today)
    current = trend[-1]
    overrides = Occurrence.objects.filter(date=today)
    scheduled = (
        Q(weekday=today.weekday())
        | Q(id__in=overrides.filter(cancelled=False).values("lesson_id"))
    ) & ~Q(id__in=overrides.filter(cancelled=True).values("lesson_id"))
    levels = (
        active.annotate(
            label=Coalesce(
                "qlevel__name",
                KeyTextTransform("level", "details"),
                Value("غير محدد"),
                output_field=CharField(),
            )
        )
        .values("qlevel_id", "label")
        .annotate(value=Count("id"))
        .order_by("-value", "label")[:8]
    )
    legacy = Coalesce(
        KeyTextTransform("subject", "details"),
        Value("hifz"),
        output_field=CharField(),
    )
    subjects = (
        sessions.annotate(
            key=Coalesce("subject__code", legacy),
            label=Coalesce("subject__name", legacy),
        )
        .values("key", "label")
        .annotate(value=Count("pk"))
        .order_by("-value", "label")[:8]
    )
    leaders = active.annotate(
        juz=Coalesce(
            Cast(KeyTextTransform("memorizedJuz", "details"), IntegerField()),
            Value(0),
        )
    ).order_by("-juz", "id")[:5]
    recent = []
    for row in sessions.order_by("-created", "-id")[:5]:
        data = session_data(row)
        recent.append(
            {
                k: data[k]
                for k in (
                    "id",
                    "groupId",
                    "groupName",
                    "day",
                    "startTime",
                    "period",
                    "sessionSubjectId",
                    "subject",
                    "subjectName",
                    "subjectIcon",
                    "subjectKind",
                    "surah",
                )
            }
            | {"durationMinutes": row.minutes}
        )
    student_counts = active.aggregate(
        activeStudents=Count("pk"),
        studentsWithoutGroup=Count("pk", filter=Q(group_id=None)),
    )
    session_counts = sessions.aggregate(
        sessions=Count("pk"),
        sessionsToday=Count("pk", filter=scheduled),
    )
    return {
        **student_counts,
        "activeTeachers": teachers.filter(active=True).count(),
        "groups": visible.count(),
        **session_counts,
        "absentToday": current["absent"],
        "presentToday": current["present"],
        "attendanceRecordedToday": current["total"],
        "attendanceRateToday": current["attendanceRate"],
        "disciplineLast30Days": Discipline.objects.filter(
            retired=False,
            student__in=scope,
            date__range=(today - timedelta(days=29), today),
        ).count(),
        "attendanceTrend": trend,
        "studentsByQuranLevel": [
            {
                "key": str(x["qlevel_id"])
                if x["qlevel_id"]
                else "legacy:" + x["label"],
                "label": x["label"],
                "value": x["value"],
            }
            for x in levels
        ],
        "sessionsBySubject": list(subjects),
        "topStudents": [
            {
                "id": x.id,
                "fullName": name(x),
                "groupName": x.group.name if x.group else None,
                "memorizedJuz": x.juz,
            }
            for x in leaders
        ],
        "recentSessions": recent,
    }
