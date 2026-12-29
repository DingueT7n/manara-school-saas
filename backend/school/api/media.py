from uuid import uuid4
from django.http import HttpResponse
from rest_framework.exceptions import PermissionDenied, NotFound
from rest_framework.response import Response
from identity.management import normalized_photo
from identity.views import Protected
from school.models import Account, Teacher
from .common import admin, item, teacher
from .directory import avatar_url, visible_students


def image_response(data):
    return HttpResponse(
        bytes(data) if data else b"",
        status=200 if data else 204,
        content_type="image/jpeg",
        headers={
            "Cache-Control": "private, no-store, max-age=0",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
        },
    )


def school_photo(user, file_id):
    row = (
        visible_students(user)
        .filter(photo_id=file_id)
        .only("photo", "group_id")
        .select_related(None)
        .first()
    )
    if row:
        return image_response(row.photo)
    qs = Teacher.objects.filter(photo_id=file_id)
    if not admin(user):
        if user.role.lower() == "teacher":
            qs = qs.filter(pk=teacher(user).pk)
        elif user.role.lower() == "student":
            qs = qs.filter(
                assignments__group__in=visible_students(user).values("group_id")
            )
        else:
            raise NotFound()
    row = qs.only("photo").first()
    if not row:
        raise NotFound()
    return image_response(row.photo)


class ProfileMedia(Protected):
    def student(self, r, id=None, **kw):
        q = visible_students(r.user)
        if r.method == "GET":
            return image_response(item(q, id).photo)
        q = q.select_for_update(of=("self",))
        if id is None:
            if r.user.role.lower() != "student":
                raise PermissionDenied()
            row = q.first()
            if row is None:
                raise PermissionDenied()
        else:
            if not admin(r.user) and r.user.role.lower() != "teacher":
                raise PermissionDenied()
            row = item(q, id)
        return self.write(r, row)

    def teacher_photo(self, r, id, **kw):
        if not admin(r.user) and teacher(r.user).pk != id:
            raise PermissionDenied()
        return self.write(r, item(Teacher.objects.select_for_update(), id))

    def write(self, r, row):
        row.photo = (
            None if r.method == "DELETE" else normalized_photo(r.FILES.get("image"))
        )
        row.photo_id = uuid4() if row.photo else None
        row.save(update_fields=["photo", "photo_id"])
        if row.account_id:
            owner = Account.objects.select_for_update().get(pk=row.account_id)
            owner.preferences["avatarFileId"] = (
                str(row.photo_id) if row.photo_id else None
            )
            owner.save(update_fields=["preferences"])
        return Response(
            {
                "fileId": row.photo_id,
                "url": avatar_url(row),
                "isDefault": row.photo_id is None,
            }
        )
