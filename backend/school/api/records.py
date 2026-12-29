from decimal import Decimal
from django.db.models import Avg, Count
from django.utils import timezone
from rest_framework import serializers as s
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from identity.views import Protected
from school.models import Fee, Exam, Score, Discipline, Lesson, Student
from .common import (
    admin,
    array,
    groups,
    item,
    optional,
    page,
    permitted_group,
    text,
    uuid_value,
    OK,
)
from .directory import students, visible_students


def number(value, maximum=None, minimum=Decimal("0")):
    return s.DecimalField(
        max_digits=10, decimal_places=2, min_value=minimum, max_value=maximum
    ).run_validation(value)


def staff(user):
    if user.role.lower() not in ("admin", "teacher"):
        raise PermissionDenied()


def retired(row):
    row.retired = True
    row.modified = timezone.now()
    row.save()
    return Response(OK)


def date(value):
    return s.DateField(allow_null=True).run_validation(value)


def stamp(row):
    return {"id": row.id, "createdAtUtc": row.created, "lastModifiedUtc": row.modified}


def fee_data(row):
    student = row.student
    return {
        **stamp(row),
        "studentId": student.id,
        "studentFirstName": student.first,
        "studentLastName": student.last,
        "groupId": student.group_id,
        "groupName": student.group.name if student.group else None,
        "month": row.month,
        "status": row.status,
        "payDate": row.pay_date,
        "amount": row.amount,
        "method": row.method,
    }


class Fees(Protected):
    def collection(self, r, **kw):
        if r.method == "GET":
            q = Fee.objects.filter(
                retired=False,
                student__in=(
                    visible_students(r.user) if r.method == "GET" else students(r.user)
                ),
            ).select_related("student__group")
            for key in ("month", "status"):
                if val := r.query_params.get(key):
                    q = q.filter(**{key: val})
            if val := r.query_params.get("groupId"):
                q = q.filter(student__group_id=uuid_value(val))
            return page(r, q, fee_data)
        return self.write(r, Fee())

    def change(self, r, id, **kw):
        row = item(
            Fee.objects.select_for_update().filter(
                retired=False,
                student__in=(
                    visible_students(r.user) if r.method == "GET" else students(r.user)
                ),
            ),
            id,
        )
        if r.method == "DELETE":
            if not admin(r.user):
                raise PermissionDenied()
            return retired(row)
        row.modified = timezone.now()
        return self.write(r, row)

    def write(self, r, row):
        staff(r.user)
        d = r.data
        row.student = item(students(r.user), d.get("studentId", row.student_id))
        row.month = text(d.get("month", row.month), 80)
        row.amount = number(d.get("amount", row.amount))
        aliases = {
            "paid": "paid",
            "مدفوع": "paid",
            "pending": "pending",
            "غير مدفوع": "pending",
            "معلق": "pending",
            "cancelled": "cancelled",
            "canceled": "cancelled",
            "ملغي": "cancelled",
        }
        status = aliases.get(str(d.get("status", "")).lower())
        row.status = status or row.status
        if status == "pending":
            row.pay_date = None
        elif d.get("payDate") is not None:
            row.pay_date = date(d["payDate"])
        row.method = optional(d.get("method", row.method), 100)
        row.save()
        return Response(fee_data(row))


def exam_data(row):
    avg = row.scores.aggregate(v=Avg("value"))["v"]
    result = (
        "لم يُصحَّح بعد"
        if avg is None
        else next(
            label
            for threshold, label in (
                (16, "ممتاز"),
                (14, "جيد جداً"),
                (12, "جيد"),
                (10, "مقبول"),
                (0, "ضعيف"),
            )
            if avg >= threshold
        )
    )
    return {
        **stamp(row),
        "title": row.title,
        "type": row.kind,
        "examDate": row.date,
        "groupId": row.group_id,
        "groupName": row.group.name,
        "maxScore": row.maximum,
        "avgScore": avg or 0,
        "result": result,
    }


def score_data(row):
    return {
        **stamp(row),
        "examId": row.exam_id,
        "studentId": row.student_id,
        "studentFirstName": row.student.first,
        "studentLastName": row.student.last,
        "score": row.value,
        "notes": row.notes,
        "examTitle": row.exam.title,
        "examType": row.exam.kind,
        "examDate": row.exam.date,
        "examMaxScore": row.exam.maximum,
    }


class Exams(Protected):
    def collection(self, r, **kw):
        if r.method == "GET":
            q = Exam.objects.filter(
                group__in=groups(r.user), retired=False
            ).select_related("group")
            if val := r.query_params.get("groupId"):
                q = q.filter(group_id=uuid_value(val))
            return page(r, q, exam_data)
        return self.write(r, Exam())

    def change(self, r, id, **kw):
        row = item(Exam.objects.select_for_update().filter(retired=False), id)
        permitted_group(r.user, row.group_id, "assessments")
        if r.method == "DELETE":
            if not admin(r.user):
                raise PermissionDenied()
            return retired(row)
        row.modified = timezone.now()
        return self.write(r, row)

    def write(self, r, row):
        group = item(groups(r.user, "assessments"), r.data.get("groupId", row.group_id))
        if row.group_id and row.group_id != group.id and row.scores.exists():
            raise ValidationError("A graded exam cannot change groups.")
        row.group = group
        row.maximum = number(
            r.data.get("maxScore", row.maximum), minimum=Decimal(".01")
        )
        if row.scores.filter(value__gt=row.maximum).exists():
            raise ValidationError("Existing score exceeds the new maximum.")
        row.title = text(r.data.get("title") or row.title or "امتحان")
        row.kind = text(r.data.get("type") or row.kind or "عام", 100)
        if "examDate" in r.data:
            row.date = date(r.data["examDate"])
        row.save()
        return Response(exam_data(row))

    def scores(self, r, id, **kw):
        qs = Exam.objects.filter(retired=False, group__in=groups(r.user))
        row = item(qs.select_for_update() if r.method == "POST" else qs, id)
        if r.method == "POST":
            permitted_group(r.user, row.group_id, "assessments")
            rows = array(r.data.get("scores"))
            ids = [uuid_value(x.get("studentId")) for x in rows]
            if len(set(ids)) != len(ids):
                raise ValidationError("Duplicate score for a student.")
            if Student.objects.filter(pk__in=ids, group_id=row.group_id).count() != len(
                ids
            ):
                raise PermissionDenied()
            scores = [
                Score(
                    student_id=pk,
                    exam=row,
                    value=number(x.get("score"), row.maximum),
                    notes=optional(x.get("notes"), 1000),
                )
                for pk, x in zip(ids, rows)
            ]
            row.scores.all().delete()
            Score.objects.bulk_create(scores)
        results = [
            score_data(x)
            for x in row.scores.select_related("student", "exam").order_by(
                "-value", "id"
            )
        ]
        if r.method == "GET":
            return Response(results)
        summary = exam_data(row)
        return Response(
            {
                "examId": row.id,
                "avgScore": summary["avgScore"],
                "result": summary["result"],
                "scores": results,
            }
        )


def discipline_data(row):
    return {
        **stamp(row),
        "studentId": row.student_id,
        "studentName": f"{row.student.first} {row.student.last}",
        "sessionId": row.lesson_id,
        "occurredOn": row.date,
        "punishment": row.punishment,
        "method": row.method,
        "reason": row.reason,
        "notes": row.notes,
        "createdBy": row.actor_id,
    }


class DisciplineView(Protected):
    def scoped(self, r):
        q = Discipline.objects.filter(
            retired=False,
            student__in=(
                visible_students(r.user) if r.method == "GET" else students(r.user)
            ),
        ).select_related("student")
        if val := r.query_params.get("studentId"):
            q = q.filter(student_id=uuid_value(val))
        for key, field in (("from", "date__gte"), ("to", "date__lte")):
            if val := r.query_params.get(key):
                q = q.filter(**{field: date(val)})
        if val := r.query_params.get("method"):
            q = q.filter(method=val)
        return q

    def collection(self, r, **kw):
        if r.method == "GET":
            return page(r, self.scoped(r), discipline_data)
        return self.write(
            r,
            Discipline(
                actor=r.user, student=item(students(r.user), r.data.get("studentId"))
            ),
        )

    def change(self, r, id, **kw):
        row = item(self.scoped(r), id)
        if r.method == "GET":
            return Response(discipline_data(row))
        if r.method == "DELETE":
            if not admin(r.user):
                raise PermissionDenied()
            return retired(row)
        row.modified = timezone.now()
        return self.write(r, row)

    def write(self, r, row):
        staff(r.user)
        d = r.data
        row.date = s.DateField().run_validation(d.get("occurredOn", row.date))
        row.punishment = text(d.get("punishment", row.punishment), 300)
        row.method = text(d.get("method", row.method), 200)
        row.reason = text(d.get("reason", row.reason), 1000)
        row.notes = optional(d.get("notes", row.notes), 2000)
        if "sessionId" in d:
            row.lesson = (
                item(
                    Lesson.objects.filter(group_id=row.student.group_id), d["sessionId"]
                )
                if d["sessionId"]
                else None
            )
        row.save()
        return Response(discipline_data(row))

    def summary(self, r, **kw):
        staff(r.user)
        q = self.scoped(r)
        top = (
            q.values("student_id", "student__first", "student__last")
            .annotate(n=Count("id"))
            .order_by("-n", "student_id")
        )
        return Response(
            {
                "totalRecords": q.count(),
                "uniqueStudents": q.values("student_id").distinct().count(),
                "byMethod": list(
                    q.values("method")
                    .annotate(count=Count("id"))
                    .order_by("-count", "method")
                ),
                "topStudents": [
                    {
                        "studentId": x["student_id"],
                        "studentName": x["student__first"] + " " + x["student__last"],
                        "count": x["n"],
                    }
                    for x in top[:10]
                ],
            }
        )
