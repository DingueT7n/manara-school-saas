from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from identity.views import Protected
from .common import admin
from .directory import filtered_students, avatar_url


class Reports(Protected):
    def student_list(self, r, **kw):
        if not admin(r.user):
            raise PermissionDenied()
        from .print_reports import print_students

        q = filtered_students(r).order_by("last", "first", "id")
        count = q.count()
        rows = list(print_students(q[:5000]))
        return Response(
            {
                "branding": {
                    "tenantName": self.school.name or self.school.slug,
                    "tenantLogoUrl": None,
                },
                "totalCount": count,
                "students": rows,
                "isTruncated": count > len(rows),
            }
        )

    def cards(self, r, id=None, **kw):
        from .common import item, page

        def project(row):
            return {
                "id": row.id,
                "code": row.code,
                "firstName": row.first,
                "lastName": row.last,
                "fullName": f"{row.first} {row.last}",
                "dateOfBirth": row.details.get("dob"),
                "sex": row.details.get("sex"),
                "quranLevel": row.details.get("level"),
                "schoolLevel": row.details.get("schoolLevel"),
                "groupId": row.group_id,
                "groupName": row.group.name if row.group else None,
                "profileImageUrl": avatar_url(row),
                "guardianName": row.details.get("guardian"),
                "guardianPhone": row.details.get("phone"),
            }

        query = filtered_students(r)
        branding = {
            "tenantName": self.school.name or self.school.slug,
            "tenantLogoUrl": None,
        }
        if id:
            return Response({"branding": branding, "student": project(item(query, id))})
        return Response({"branding": branding, **page(r, query, project).data})

    def top(self, r, **kw):
        from django.db.models import IntegerField, Value
        from django.db.models.functions import Cast, Coalesce
        from django.db.models.fields.json import KeyTextTransform
        from .directory import student_data
        from .lookups import limit

        q = (
            filtered_students(r)
            .filter(active=True)
            .annotate(
                juz=Coalesce(
                    Cast(KeyTextTransform("memorizedJuz", "details"), IntegerField()),
                    Value(0),
                )
            )
        )
        return Response(
            [
                student_data(x)
                for x in q.order_by("-juz", "last", "first", "id")[: limit(r, 5, 20)]
            ]
        )
