from uuid import uuid4
from django.db.models import Q
from rest_framework import serializers as s
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from identity.views import Protected
from school.models import Account, Assignment, Group, Student, Teacher, Reference
from .common import (
    AVATAR,
    OK,
    admin,
    array,
    groups,
    integer,
    item,
    optional,
    page,
    permitted_group,
    teacher,
    text,
    uuid_value,
)


def avatar_url(row):
    return f"/api/files/{row.photo_id}" if row.photo_id else AVATAR


def assignments(g):
    return [
        {
            "teacherId": x.teacher_id,
            "teacherName": x.teacher.name,
            "isPrimary": x.primary,
            "canManageAttendance": x.attendance,
            "canManageAssessments": x.assessments,
            "canManageSessions": x.sessions,
        }
        for x in g.assignments.all()
    ]


def group_data(g):
    links = assignments(g)
    primary = next((x for x in links if x["isPrimary"]), {})
    return {
        "id": g.id,
        "name": g.name,
        "teacherId": primary.get("teacherId"),
        "teacherName": primary.get("teacherName"),
        "teachers": links,
        "level": g.details.get("level", ""),
        "room": g.details.get("room"),
        "sessPerWeek": g.details.get("sessPerWeek", 0),
        "scheduleTime": g.details.get("scheduleTime"),
        "studentsCount": g.student_set.count(),
        "sessionsCount": g.lessons.count(),
        "createdAtUtc": g.created,
        "lastModifiedUtc": None,
    }


def replace_assignments(group, records, primary_id):
    values = {}
    for raw in array(records):
        key = uuid_value(raw.get("teacherId"))
        if key in values:
            raise ValidationError("Duplicate group teacher.")
        values[key] = {
            field: s.BooleanField().run_validation(raw.get(alias, False))
            for field, alias in (
                ("primary", "isPrimary"),
                ("attendance", "canManageAttendance"),
                ("sessions", "canManageSessions"),
                ("assessments", "canManageAssessments"),
            )
        }
    if primary_id:
        primary_id = uuid_value(primary_id)
        values.setdefault(primary_id, {})["primary"] = True
    if sum(bool(v.get("primary")) for v in values.values()) > 1:
        raise ValidationError("A group can have only one primary teacher.")
    if Teacher.objects.filter(pk__in=values, active=True).count() != len(values):
        raise ValidationError("Unknown or inactive teacher.")
    group.assignments.all().delete()
    Assignment.objects.bulk_create(
        [Assignment(group=group, teacher_id=k, **v) for k, v in values.items()]
    )


class GroupView(Protected):
    def collection(self, r, **kw):
        if r.method == "GET":
            return page(
                r, groups(r.user).prefetch_related("assignments__teacher"), group_data
            )
        g = Group(name=text(r.data.get("name"), 150))
        return self.write(r, g, True)

    def single(self, r, id, **kw):
        g = item(Group.objects.select_for_update(), id)
        if r.method == "DELETE":
            if not admin(r.user):
                raise PermissionDenied()
            if g.student_set.exists() or g.lessons.exists():
                raise ValidationError(
                    "Reassign students and sessions before deleting this group."
                )
            g.assignments.all().delete()
            g.delete()
            return Response(OK)
        permitted_group(r.user, g.id, "primary")
        return self.write(r, g, False)

    def write(self, r, g, new):
        if "name" in r.data:
            g.name = text(r.data["name"], 150)
        for k in ("room", "level", "scheduleTime", "sessPerWeek"):
            if k in r.data:
                g.details[k] = (
                    integer(r.data[k], 0, 100)
                    if k == "sessPerWeek"
                    else optional(r.data[k])
                )
        g.save()
        if admin(r.user):
            if new or "teacherId" in r.data or "teachers" in r.data:
                replace_assignments(
                    g, r.data.get("teachers") or [], r.data.get("teacherId")
                )
        elif new:
            replace_assignments(g, [], teacher(r.user).id)
        elif {"teacherId", "teachers"} & r.data.keys():
            raise PermissionDenied(
                "Administrator required for teacher assignment changes."
            )
        return Response(group_data(g))


def teacher_data(t):
    return {
        "id": t.id,
        "name": t.name,
        "status": "active" if t.active else "inactive",
        "createdAtUtc": t.created,
        "lastModifiedUtc": None,
        "profileImageUrl": avatar_url(t),
        "groups": [
            {"id": a.group_id, "name": a.group.name}
            for a in t.assignments.select_related("group")
        ],
        **{
            k: t.details.get(k)
            for k in (
                "phone",
                "degree",
                "position",
                "memorization",
                "hireDate",
                "salary",
            )
        },
    }


class TeacherView(Protected):
    def collection(self, r, **kw):
        if r.method == "GET":
            q = (
                Teacher.objects.all()
                if admin(r.user)
                else Teacher.objects.filter(pk=teacher(r.user).id)
            )
            return page(r, q, teacher_data)
        return self.write(r, Teacher())

    def single(self, r, id, **kw):
        if not admin(r.user):
            raise PermissionDenied()
        t = item(Teacher.objects.select_for_update(), id)
        if r.method == "DELETE":
            t.active = False
            t.save()
            return Response(OK)
        return self.write(r, t)

    def write(self, r, t):
        if not admin(r.user):
            raise PermissionDenied()
        data = r.data
        t.name = text(data.get("name", t.name), 160)
        if "identityUserId" in data:
            t.account = (
                item(
                    Account.objects.filter(active=True, role__iexact="teacher"),
                    data["identityUserId"],
                )
                if data["identityUserId"]
                else None
            )
            if (
                t.account
                and Teacher.objects.filter(account=t.account).exclude(pk=t.pk).exists()
            ):
                raise ValidationError("Teacher account already linked.")
        if "status" in data:
            t.active = (
                s.ChoiceField(["active", "inactive"]).run_validation(data["status"])
                == "active"
            )
        for k in ("phone", "degree", "position", "memorization", "hireDate", "salary"):
            if k in data:
                t.details[k] = data[k]
        t.save()
        return Response(teacher_data(t))


def students(user):
    q = Student.objects.select_related("group").defer("photo")
    return q if admin(user) else q.filter(group__in=groups(user))


def visible_students(user):
    if user.role.lower() == "student":
        return (
            Student.objects.filter(account=user, active=True)
            .select_related("group")
            .defer("photo")
        )
    return students(user)


def readable_groups(user):
    if user.role.lower() == "student":
        return Group.objects.filter(pk__in=visible_students(user).values("group_id"))
    return groups(user)


def filtered_students(r):
    q = visible_students(r.user)
    if group := r.query_params.get("groupId"):
        q = q.filter(group_id=uuid_value(group))
    if search := r.query_params.get("search", "").strip():
        q = q.filter(
            Q(code__istartswith=search)
            | Q(first__istartswith=search)
            | Q(last__istartswith=search)
        )
    for key, field in (("quranLevelId", "qlevel_id"), ("schoolLevelId", "slevel_id")):
        if value := r.query_params.get(key):
            q = q.filter(**{field: uuid_value(value)})
    for key in ("level", "motherStatus", "sex"):
        value = r.query_params.get("gender") if key == "sex" else None
        if value := value or r.query_params.get(key):
            q = q.filter(**{"details__" + key: value})
    if value := r.query_params.get("status"):
        q = q.filter(
            active=s.ChoiceField(["active", "inactive"]).run_validation(value)
            == "active"
        )
    if any(key in r.query_params for key in ("minAge", "maxAge")):
        from calendar import monthrange
        from zoneinfo import ZoneInfo
        from django.utils import timezone
        from school.models import Configuration

        today = timezone.localdate(
            timezone=ZoneInfo(
                Configuration.objects.get().values.get(
                    "SchoolTimezone", "Africa/Algiers"
                )
            )
        )
        low = integer(r.query_params.get("minAge", 0), 0, 150)
        high = integer(r.query_params.get("maxAge", 150), low, 150)

        def cutoff(age):
            year = today.year - age
            return today.replace(
                year=year, day=min(today.day, monthrange(year, today.month)[1])
            ).isoformat()

        q = q.filter(details__dob__gt=cutoff(high + 1), details__dob__lte=cutoff(low))
    return q


def mobile_student(a):
    return {
        "id": a.id,
        "code": a.code,
        "fullName": f"{a.first} {a.last}".strip(),
        "groupId": a.group_id,
        "groupName": a.group.name if a.group else None,
        "quranLevel": a.details.get("level"),
        "schoolLevel": a.details.get("schoolLevel"),
        "profileImageUrl": avatar_url(a) if a.photo_id else None,
    }


STUDENT_FIELDS = "dob birthPlace sex level schoolLevel guardian phone address fatherJob motherName motherJob motherStatus healthStatus".split()


def student_data(a):
    return {
        "id": a.id,
        "code": a.code,
        "firstName": a.first,
        "lastName": a.last,
        "groupId": a.group_id,
        "status": "active" if a.active else "inactive",
        "createdAtUtc": a.created,
        "lastModifiedUtc": None,
        "profileImageUrl": avatar_url(a),
        "group": {"id": a.group_id, "name": a.group.name} if a.group else None,
        "quranLevelId": a.qlevel_id,
        "schoolLevelId": a.slevel_id,
        "memorizedJuz": a.details.get("memorizedJuz", 0),
        "siblingsCount": a.details.get("siblingsCount", 0),
        "parentSpaceRegistered": a.details.get("parentSpaceRegistered", False),
        **{k: a.details.get(k) for k in STUDENT_FIELDS},
    }


class StudentView(Protected):
    def collection(self, r, **kw):
        if r.method == "GET":
            return page(r, filtered_students(r), student_data)
        return self.write(r, Student(code="S-" + uuid4().hex[:12]))

    def single(self, r, id, **kw):
        a = item(
            visible_students(r.user)
            if r.method == "GET"
            else students(r.user).select_for_update(of=("self",)),
            id,
        )
        if r.method == "GET":
            from .attendance import read_mark
            from .academic import record_data
            from .records import fee_data, score_data, discipline_data

            visible = readable_groups(r.user)
            discipline = (
                a.discipline.filter(retired=False)
                .select_related("student")
                .order_by("-date", "-created")
            )
            return Response(
                {
                    **student_data(a),
                    "attendances": [
                        read_mark(m)
                        for m in a.marks.filter(
                            removed=False, lesson__group__in=visible
                        )
                        .select_related(
                            "actor",
                            "lesson__group",
                            "lesson__teacher",
                            "lesson__subject",
                            "student",
                        )
                        .order_by("-date", "-created")
                    ],
                    "fees": [
                        fee_data(f)
                        for f in a.fees.filter(retired=False).order_by("-created")
                    ],
                    "examScores": [
                        score_data(x)
                        for x in a.scores.filter(
                            exam__retired=False, exam__group__in=visible
                        ).select_related("exam", "student")
                    ],
                    "disciplineRecords": [discipline_data(x) for x in discipline[:20]],
                    "disciplineTotalCount": discipline.count(),
                    "academicRecords": [
                        record_data(x)
                        for x in a.academic_records.filter(retired=False)
                        .select_related("level")
                        .order_by("-current", "-year")
                    ],
                    "profileImageFileId": a.photo_id,
                    "profileImageDirectUrl": None,
                    "profileImageDirectUrlExpiresAtUtc": None,
                }
            )
        if r.method == "DELETE":
            if not admin(r.user):
                raise PermissionDenied()
            a.active = False
            a.save()
            return Response(OK)
        return self.write(r, a)

    def write(self, r, a):
        data = r.data
        if "identityUserId" in data:
            if not admin(r.user):
                raise PermissionDenied()
            a.account = (
                item(
                    Account.objects.select_for_update().filter(
                        role__iexact="student", active=True
                    ),
                    data["identityUserId"],
                )
                if data["identityUserId"]
                else None
            )
            if (
                a.account_id
                and Student.objects.filter(account=a.account).exclude(pk=a.pk).exists()
            ):
                raise ValidationError("Student account already linked.")
        if "groupId" in data:
            a.group = item(groups(r.user), data["groupId"]) if data["groupId"] else None
        if not admin(r.user):
            permitted_group(r.user, a.group_id)
        a.first = text(data.get("firstName", a.first), 128)
        a.last = text(data.get("lastName", a.last), 128)
        if data.get("code"):
            a.code = text(data["code"], 64)
        if Student.objects.filter(code=a.code).exclude(pk=a.id).exists():
            raise ValidationError("Student code already exists.")
        if data.get("status"):
            a.active = (
                s.ChoiceField(["active", "inactive"]).run_validation(data["status"])
                == "active"
            )
        for k in STUDENT_FIELDS:
            if k in data:
                a.details[k] = optional(data[k])
        for k, upper in (("memorizedJuz", 30), ("siblingsCount", 100)):
            if data.get(k) is not None:
                a.details[k] = integer(data[k], 0, upper)
        if data.get("parentSpaceRegistered") is not None:
            a.details["parentSpaceRegistered"] = s.BooleanField().run_validation(
                data["parentSpaceRegistered"]
            )
        for key, field, family, label in (
            ("quranLevelId", "qlevel", "quran", "level"),
            ("schoolLevelId", "slevel", "school", "schoolLevel"),
        ):
            if key in data:
                ref = (
                    item(
                        Reference.objects.filter(family=family, retired=False),
                        data[key],
                    )
                    if data[key]
                    else None
                )
                setattr(a, field, ref)
                a.details[label] = ref.name if ref else None
        a.save()
        if data.get("academicRecord") is not None:
            from .academic import save_record

            if not isinstance(data["academicRecord"], dict):
                raise ValidationError({"academicRecord": "Expected an object."})
            save_record(a, data["academicRecord"])
        return Response(student_data(a))
