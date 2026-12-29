from rest_framework import serializers as s
from rest_framework.response import Response
from identity.views import Protected
from school.models import Configuration, Exam, Reference, Teacher
from school.references import seed_references
from .academic import require_admin
from .common import OK, admin, groups, teacher, uuid_value
from .directory import filtered_students, mobile_student, avatar_url
from .schedule import lessons, session_data


def limit(r, default, maximum):
    value = s.IntegerField().run_validation(r.query_params.get("limit", default))
    return max(1, min(maximum, value))


class Lookups(Protected):
    def initialize(self, r, **kw):
        require_admin(r.user)
        Configuration.objects.select_for_update().get()
        seed_references()
        return Response(OK)

    def references(self, r, **kw):
        result = {
            "groups": [],
            "teachers": list(
                Teacher.objects.filter(active=True)
                .order_by("name", "id")
                .values("id", "name")
            ),
            "quranLevels": [],
            "schoolLevels": [],
            "subjects": [],
            "sessionSubjects": [],
        }
        actor = None if admin(r.user) else teacher(r.user).id
        for g in (
            groups(r.user)
            .prefetch_related("assignments__teacher")
            .order_by("name", "id")
        ):
            links = list(g.assignments.all())
            primary = next((x for x in links if x.primary), None)
            can_edit = actor is None or bool(primary and primary.teacher_id == actor)
            result["groups"].append(
                {
                    "id": g.id,
                    "name": g.name,
                    "level": g.details.get("level", ""),
                    "room": g.details.get("room"),
                    "teacherId": primary.teacher_id if primary else None,
                    "teacherName": primary.teacher.name if primary else None,
                    "teacherIds": [x.teacher_id for x in links],
                    "canEditGroup": can_edit,
                    "canManageSessions": can_edit
                    or any(x.teacher_id == actor and x.sessions for x in links),
                }
            )
        q = Reference.objects.all()
        if not s.BooleanField().run_validation(
            r.query_params.get("includeInactive", False)
        ):
            q = q.filter(retired=False)
        keys = {
            "quran": "quranLevels",
            "school": "schoolLevels",
            "subject": "subjects",
            "session": "sessionSubjects",
        }
        for row in q.order_by("details__sortOrder", "name", "id"):
            data = {
                "id": row.id,
                "name": row.name,
                "isActive": not row.retired,
                "sortOrder": row.details.get("sortOrder", 0),
            }
            if row.family in ("quran", "school"):
                data["isDefault"] = row.details.get("isDefault", False)
            if row.family == "session":
                data.update(
                    code=row.code,
                    icon=row.details.get("icon"),
                    kind=row.details["kind"],
                )
            result[keys[row.family]].append(data)
        return Response(result)

    def student_lookup(self, r, **kw):
        rows = filtered_students(r).order_by("last", "first", "id")[
            : limit(r, 50, 500 if r.query_params.get("groupId") else 100)
        ]
        return Response(
            [
                {
                    **mobile_student(row),
                    "profileImageUrl": avatar_url(row),
                    "memorizedJuz": row.details.get("memorizedJuz", 0),
                }
                for row in rows
            ]
        )

    def session_lookup(self, r, **kw):
        q = lessons(r.user)
        if group := r.query_params.get("groupId"):
            q = q.filter(group_id=uuid_value(group))
        result = []
        for row in q.order_by("weekday", "start", "id")[: limit(r, 500, 500)]:
            data = session_data(row)
            result.append(
                {
                    k: data[k]
                    for k in (
                        "id",
                        "groupId",
                        "groupName",
                        "teacherId",
                        "teacherName",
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
        return Response(result)

    def exam_lookup(self, r, **kw):
        q = Exam.objects.select_related("group").filter(
            retired=False, group__in=groups(r.user)
        )
        if group := r.query_params.get("groupId"):
            q = q.filter(group_id=uuid_value(group))
        if search := r.query_params.get("search"):
            q = q.filter(title__icontains=search)
        return Response(
            [
                {
                    "id": x.id,
                    "title": x.title,
                    "type": x.kind,
                    "groupId": x.group_id,
                    "groupName": x.group.name,
                    "examDate": x.date,
                    "maxScore": x.maximum,
                }
                for x in q.order_by("-date", "id")[: limit(r, 100, 200)]
            ]
        )
