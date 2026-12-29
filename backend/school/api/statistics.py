from collections import defaultdict
from datetime import date
from rest_framework import serializers as s
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from identity.views import Protected
from school.models import Assignment, Configuration, Group, Mark, Student, Teacher
from .academic import require_admin
from .catalog import SURAHS
from .print_reports import branding, school_now

MONTHS = (
    "جانفي فيفري مارس أفريل ماي جوان جويلية أوت سبتمبر أكتوبر نوفمبر ديسمبر".split()
)
LEVELS = {
    "ابتدائي": "primary",
    "متوسط": "middle",
    "ثانوي": "secondary",
    "جامعي": "university",
}


def memorization_points(row):
    entries = [
        p
        for p in row.progress
        if p.get("activityType") == "memorization"
        and p.get("targetType") == "surah"
        and p.get("outcome") in ("completed", "partial")
        and p.get("surahNumber")
    ]
    if not entries:
        val = str(row.legacy.get("hifzSurah") or "").strip()
        match = next(
            (
                x
                for x in SURAHS
                if val in (str(x["number"]), x["nameArabic"], x["nameEnglish"])
            ),
            None,
        )
        if match:

            def ayah(key):
                val = str(row.legacy.get(key, ""))
                return int(val) if val.isdecimal() else None

            entries = [
                {
                    "surahNumber": match["number"],
                    "fromAyah": ayah("hifzFrom"),
                    "toAyah": ayah("hifzTo"),
                }
            ]
    for entry in entries:

        def point(num, ayah):
            return {
                "date": row.date,
                "surahNumber": num,
                "surahName": SURAHS[num - 1]["nameArabic"],
                "ayah": ayah,
            }

        yield (
            point(entry["surahNumber"], entry.get("fromAyah")),
            point(
                entry.get("endSurahNumber") or entry["surahNumber"], entry.get("toAyah")
            ),
        )


class Education(Protected):
    def statistics(self, r, **kw):
        require_admin(r.user)
        end = s.DateField().run_validation(
            r.query_params.get("toDate", school_now().date())
        )
        quarter = (end.month - 1) // 3
        start = s.DateField().run_validation(
            r.query_params.get("fromDate", date(end.year, quarter * 3 + 1, 1))
        )
        if not 0 <= (end - start).days <= 366:
            raise ValidationError("Select an ordered range of at most 366 days apart.")
        months = []
        for i in range(start.year * 12 + start.month - 1, end.year * 12 + end.month):
            if MONTHS[i % 12] not in months:
                months.append(MONTHS[i % 12])
        cfg = Configuration.objects.get().values
        city = cfg.get("city") or "—"
        assigned = dict(
            Assignment.objects.filter(primary=True).values_list(
                "group_id", "teacher_id"
            )
        )
        by_teacher = defaultdict(list)
        counts = {
            k: {"male": 0, "female": 0}
            for k in ("underFive", "fiveToSix", *LEVELS.values())
        }
        for p in (
            Student.objects.filter(active=True)
            .select_related("slevel")
            .defer("photo")
            .order_by("last", "first", "id")
        ):
            if p.group_id in assigned:
                by_teacher[assigned[p.group_id]].append(p)
            sex = {"ذكر": "male", "أنثى": "female"}.get(p.details.get("sex"))
            if not sex:
                continue
            level = LEVELS.get(
                p.slevel.name if p.slevel_id else p.details.get("schoolLevel")
            )
            if level:
                counts[level][sex] += 1
            if dob := p.details.get("dob"):
                try:
                    dob = date.fromisoformat(dob)
                except ValueError:
                    continue
                age = (
                    end.year - dob.year - ((end.month, end.day) < (dob.month, dob.day))
                )
                if age < 7:
                    counts["underFive" if age < 5 else "fiveToSix"][sex] += 1
        bounds = {}
        for m in (
            Mark.objects.filter(
                student__active=True,
                student__group_id__in=assigned,
                date__range=(start, end),
                removed=False,
            )
            .order_by("date", "id")
            .iterator()
        ):
            for first, last in memorization_points(m):
                bounds[m.student_id] = (
                    bounds.get(m.student_id, (first, None))[0],
                    last,
                )
        teachers = []
        followups = []
        for t in Teacher.objects.defer("photo").order_by("name", "id"):
            people = by_teacher[t.pk]
            base = {
                "teacherId": t.id,
                "teacherName": t.name,
                "position": t.details.get("position"),
            }
            teachers.append(
                {
                    **base,
                    "studentsCount": len(people),
                    "memorization": t.details.get("memorization"),
                }
            )
            followups.append(
                {
                    **base,
                    "degree": t.details.get("degree"),
                    "trimesterNumber": quarter + 1,
                    "trimesterLabel": ["الأول", "الثاني", "الثالث", "الرابع"][quarter],
                    "year": end.year,
                    "monthsArabic": months,
                    "maleCount": sum(p.details.get("sex") == "ذكر" for p in people),
                    "femaleCount": sum(p.details.get("sex") == "أنثى" for p in people),
                    "students": [
                        {
                            "studentId": p.id,
                            "firstName": p.first,
                            "lastName": p.last,
                            "sex": p.details.get("sex"),
                            "fromPoint": bounds.get(p.id, (None, None))[0],
                            "toPoint": bounds.get(p.id, (None, None))[1],
                        }
                        for p in people
                    ],
                }
            )
        rooms = Group.objects.values_list("details__room", flat=True).distinct()
        return Response(
            {
                "branding": branding(self.school),
                "directorateTitle": f"مديرية الشؤون الدينية والاوقاف لولاية {city}",
                "documentTitle": f"بطاقة احصاء ومتابعة التعليم القراني بالمساجد والمدارس القرانية والزوايا لسنة {end.year - 1} ,{end.year}",
                "previousYear": end.year - 1,
                "currentYear": end.year,
                "fromDate": start,
                "toDate": end,
                "summary": {
                    "schoolName": cfg.get("school_name")
                    or branding(self.school)["tenantName"],
                    "city": city,
                    "classesCount": sum(bool(v) for v in rooms),
                    "groupsCount": Group.objects.count(),
                },
                "youngChildren": {k: counts[k] for k in ("underFive", "fiveToSix")},
                "enrolledStudents": {k: counts[k] for k in LEVELS.values()},
                "teachers": teachers,
                "teacherFollowUps": followups,
            }
        )
