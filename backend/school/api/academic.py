from collections import defaultdict
from decimal import Decimal
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from django.utils import timezone
from rest_framework import serializers as s
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from identity.views import Protected
from school.models import AcademicRecord, Configuration, Grade, Reference
from .common import admin, array, integer, item, optional, text, uuid_value, OK
from .directory import students, visible_students
from .records import number, stamp


def require_admin(user):
    if not admin(user):
        raise PermissionDenied()


class Config(Protected):
    def config(self, r, **kw):
        q = Configuration.objects
        if r.method == "PUT":
            require_admin(r.user)
            row = q.select_for_update().get()
            fields = s.DictField(
                child=s.CharField(max_length=4000, allow_blank=True)
            ).run_validation(r.data.get("values"))
            for key, value in fields.items():
                key = text(key, 128)
                if key.lower() == "schooltimezone":
                    key = "SchoolTimezone"
                    try:
                        ZoneInfo(value)
                    except (ValueError, ZoneInfoNotFoundError):
                        raise ValidationError({"SchoolTimezone": "Unknown timezone."})
                row.values[key] = value
            row.save(update_fields=["values"])
        else:
            row = q.get()
        return Response({"values": {"SchoolTimezone": "Africa/Algiers", **row.values}})


def reference_data(row):
    d = row.details
    data = {
        **stamp(row),
        "code": row.code,
        "name": row.name,
        "description": d.get("description"),
        "sortOrder": d.get("sortOrder", 0),
        "isActive": not row.retired,
    }
    if row.family == "session":
        data.update(
            icon=d.get("icon"), kind=d["kind"], sessionsCount=row.lessons.count()
        )
    elif row.family == "subject":
        data["gradesCount"] = row.grades.filter(record__retired=False).count()
    else:
        data.update(
            kind=row.family,
            isDefault=d.get("isDefault", False),
            studentsCount=(
                row.qstudents if row.family == "quran" else row.sstudents
            ).count(),
        )
    return data


class References(Protected):
    families = ()

    def collection(self, r, **kw):
        q = Reference.objects.filter(family__in=self.families)
        if r.method == "GET":
            if not s.BooleanField().run_validation(
                r.query_params.get("includeInactive", False)
            ):
                q = q.filter(retired=False)
            if len(self.families) > 1 and r.query_params.get("kind"):
                q = q.filter(family=r.query_params["kind"])
            return Response(
                [
                    reference_data(x)
                    for x in q.order_by("details__sortOrder", "name", "id")
                ]
            )
        require_admin(r.user)
        family = (
            self.families[0]
            if len(self.families) == 1
            else s.ChoiceField(self.families).run_validation(r.data.get("kind"))
        )
        return self.write(r, Reference(family=family, code=uuid4().hex))

    def change(self, r, id, **kw):
        require_admin(r.user)
        row = item(
            Reference.objects.select_for_update().filter(family__in=self.families), id
        )
        row.modified = timezone.now()
        if r.method == "DELETE":
            row.retired = True
            row.save()
            return Response(reference_data(row))
        return self.write(r, row)

    def write(self, r, row):
        d = r.data
        row.name = text(d.get("name", row.name), 180)
        if (
            Reference.objects.filter(family=row.family, name__iexact=row.name)
            .exclude(pk=row.pk)
            .exists()
        ):
            raise ValidationError({"name": "Name already in use."})
        for key in ("description", "icon"):
            if key in d:
                row.details[key] = optional(d[key], 500)
        if "sortOrder" in d:
            row.details["sortOrder"] = integer(d["sortOrder"], 0, 2147483647)
        if "isActive" in d:
            row.retired = not s.BooleanField().run_validation(d["isActive"])
        if row.family == "session":
            row.details["kind"] = s.ChoiceField(
                ["general", "quran-memorization", "quran-revision", "matn"]
            ).run_validation(d.get("kind", row.details.get("kind", "general")))
        if row.family in ("quran", "school") and "isDefault" in d:
            Configuration.objects.select_for_update().get()
            row.details["isDefault"] = s.BooleanField().run_validation(d["isDefault"])
            if row.details["isDefault"]:
                for other in Reference.objects.filter(
                    family=row.family, details__isDefault=True
                ).exclude(pk=row.pk):
                    other.details["isDefault"] = False
                    other.save(update_fields=["details"])
        row.save()
        return Response(reference_data(row))


class Levels(References):
    families = ("quran", "school")


class Subjects(References):
    families = ("subject",)


class SessionSubjects(References):
    families = ("session",)


def weighted(grades):
    if grades:
        return round(
            sum(g["normalizedScore"] * g["coefficient"] for g in grades)
            / sum(g["coefficient"] for g in grades),
            2,
        )


def record_data(row):
    grades = []
    by_subject = defaultdict(dict)
    for grade in row.grades.select_related("subject").order_by("term", "subject__name"):
        normalized = round(grade.value * 20 / grade.maximum, 2)
        by_subject[grade.subject_id, grade.subject.name][grade.term] = normalized
        grades.append(
            {
                "id": grade.id,
                "subjectId": grade.subject_id,
                "subjectName": grade.subject.name,
                "termNumber": grade.term,
                "score": grade.value,
                "maxScore": grade.maximum,
                "coefficient": grade.weight,
                "normalizedScore": normalized,
                "notes": grade.notes,
            }
        )
    subjects = [
        {
            "subjectId": pk,
            "subjectName": name,
            "average": round(sum(scores.values()) / len(scores), 2),
            "termScores": scores,
        }
        for (pk, name), scores in by_subject.items()
    ]
    terms = []
    for term in (1, 2, 3):
        scores = [g for g in grades if g["termNumber"] == term]
        terms.append(
            {
                "termNumber": term,
                "average": weighted(scores),
                "gradedSubjects": len(scores),
            }
        )
    return {
        **stamp(row),
        "studentId": row.student_id,
        "schoolLevelId": row.level_id,
        "schoolLevelName": row.level.name,
        "academicYear": row.year,
        "isCurrent": row.current,
        "notes": row.notes,
        "grades": grades,
        "overallAverage": weighted(grades),
        "termAverages": terms,
        "bestSubjects": sorted(subjects, key=lambda x: -x["average"])[:3],
        "weakestSubjects": sorted(subjects, key=lambda x: x["average"])[:3],
    }


def save_record(student, data, row=None):
    records = AcademicRecord.objects.filter(student=student, retired=False)
    row = row or AcademicRecord(student=student)
    year = text(data.get("academicYear"), 32)
    if records.filter(year=year).exclude(pk=row.pk).exists():
        raise ValidationError({"academicYear": "Record already exists for this year."})
    level = item(Reference.objects.filter(family="school"), data.get("schoolLevelId"))
    if level.retired and level.id != row.level_id:
        raise ValidationError({"schoolLevelId": "Inactive level."})
    existing = (
        {(g.subject_id, g.term): g for g in row.grades.all()}
        if not row._state.adding
        else {}
    )
    historical = {pk for pk, term in existing}
    retained = set()
    writes = []
    for entry in array(data.get("grades") or []):
        subject = item(
            Reference.objects.filter(family="subject"), entry.get("subjectId")
        )
        term = integer(entry.get("termNumber"), 1, 3)
        key = (subject.id, term)
        if key in retained or (subject.retired and subject.pk not in historical):
            raise ValidationError(
                {"grades": "Duplicate term grade or inactive subject."}
            )
        retained.add(key)
        grade = existing.get(key) or Grade(record=row, subject=subject, term=term)
        grade.maximum = number(
            20 if entry.get("maxScore") is None else entry["maxScore"],
            minimum=Decimal(".01"),
        )
        grade.value = number(entry.get("score"), grade.maximum)
        grade.weight = number(
            1 if entry.get("coefficient") is None else entry["coefficient"],
            Decimal("999999.99"),
            Decimal(".01"),
        )
        grade.notes = optional(entry.get("notes"), 2000)
        writes.append(grade)
    row.current = s.BooleanField().run_validation(data.get("isCurrent", row.current))
    row.year, row.level, row.notes = year, level, optional(data.get("notes"), 2000)
    if not row._state.adding:
        row.modified = timezone.now()
    if row.current:
        records.exclude(pk=row.pk).filter(current=True).update(current=False)
        student.slevel = level
        student.details["schoolLevel"] = level.name
        student.save(update_fields=["slevel", "details"])
    row.save()
    for grade in writes:
        grade.save()
    Grade.objects.filter(
        pk__in=[existing[k].pk for k in existing.keys() - retained]
    ).delete()
    return row


class Academics(Protected):
    def records(self, r, studentId, recordId=None, **kw):
        q = visible_students(r.user) if r.method == "GET" else students(r.user)
        student = item(
            q if r.method == "GET" else q.select_for_update(of=("self",)), studentId
        )
        records = AcademicRecord.objects.filter(student=student, retired=False)
        if r.method == "GET":
            return Response(
                [
                    record_data(x)
                    for x in records.select_related("level").order_by(
                        "-current", "-year"
                    )
                ]
            )
        row = item(records, recordId) if recordId else None
        if r.method == "DELETE":
            require_admin(r.user)
            row.retired = True
            row.modified = timezone.now()
            row.save()
            return Response(OK)
        return Response(record_data(save_record(student, r.data, row)))
