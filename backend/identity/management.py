import io
import json
import re
from PIL import Image
from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework.exceptions import ValidationError, PermissionDenied, NotFound
from rest_framework.response import Response
from school.models import (
    Account,
    SchoolRole,
    LoginSession,
    Configuration,
    IdentityTicket,
)
from .access import (
    ADMIN,
    assignable,
    role_named,
    permissions,
    require,
    policy,
    DEFAULT_POLICY,
)
from .security import string, email, uuid_value
from .tokens import invalidate
from .tickets import mint
from .views import Protected, OK


def normalized_photo(upload):
    if upload is None or upload.size > 2 * 1024 * 1024:
        raise ValidationError("An image up to 2 MiB is required.")
    try:
        with Image.open(upload) as image:
            if (
                image.format not in {"JPEG", "PNG", "WEBP"}
                or image.width * image.height > 4000000
            ):
                raise ValidationError("Unsupported image size or format.")
            image.thumbnail((512, 512))
            out = io.BytesIO()
            image.convert("RGB").save(out, "JPEG", quality=85)
            return out.getvalue()
    except (OSError, ValueError, Image.DecompressionBombError):
        raise ValidationError("Invalid image.")


def page(request, query, serialize):
    try:
        size = max(1, min(100, int(request.query_params.get("pageSize", 25))))
    except ValueError:
        raise ValidationError("Invalid page size.")
    total = (
        query.count()
        if request.query_params.get("includeTotalCount", "").lower() == "true"
        else None
    )
    cursor = request.query_params.get("cursor")
    if cursor:
        query = query.filter(pk__gt=uuid_value(cursor))
    rows = list(query.order_by("pk")[: size + 1])
    more = len(rows) > size
    return Response(
        {
            "items": [serialize(x) for x in rows[:size]],
            "hasNextPage": more,
            "nextCursor": str(rows[size - 1].pk) if more else None,
            "totalCount": total,
        }
    )


def profile(user):
    data = {
        name: user.profile.get(name)
        for name in (
            "displayName",
            "userName",
            "bio",
            "customLink",
            "isMale",
            "profession",
        )
    }
    return {
        **data,
        "id": user.id,
        "email": user.email,
        "phoneNumber": user.phone,
        "profileImageUrl": f"/api/files/{user.id}" if user.photo else None,
    }


class Profile(Protected):
    def me(self, r, **kw):
        return Response(profile(r.user))

    def edit(self, r, **kw):
        for k in (
            "displayName",
            "userName",
            "bio",
            "customLink",
            "isMale",
            "profession",
        ):
            if k not in r.data:
                continue
            v = r.data[k]
            if v is not None and (
                not isinstance(v, bool)
                if k == "isMale"
                else not isinstance(v, str) or len(v) > 1000
            ):
                raise ValidationError({k: "Invalid profile value."})
            r.user.profile[k] = v
        r.user.save(update_fields=["profile"])
        return Response(profile(r.user))

    def photo(self, r, **kw):
        if r.method == "DELETE":
            r.user.photo = None
        else:
            r.user.photo = normalized_photo(r.FILES.get("image"))
        r.user.save(update_fields=["photo"])
        return Response(
            {
                "fileId": r.user.id if r.user.photo else None,
                "url": profile(r.user)["profileImageUrl"]
                or "/images/profiles/student-profile.svg",
                "isDefault": not bool(r.user.photo),
            }
        )

    def file(self, r, id, **kw):
        if id != r.user.id or not r.user.photo:
            from school.api.media import school_photo

            return school_photo(r.user, id)
        return HttpResponse(
            bytes(r.user.photo),
            content_type="image/jpeg",
            headers={"Cache-Control": "private, no-store"},
        )

    def preferences(self, r, **kw):
        raw = r.data.get("preferencesJson") or "{}"
        try:
            if (
                not isinstance(raw, str)
                or len(raw) > 16384
                or not isinstance(json.loads(raw), dict)
            ):
                raise ValueError()
        except ValueError:
            raise ValidationError("Invalid preferences JSON.")
        avatar = r.data.get("avatarFileId")
        if avatar and (uuid_value(avatar) != r.user.id or not r.user.photo):
            from school.models import Student, Teacher

            if not any(
                model.objects.filter(
                    account=r.user, photo_id=uuid_value(avatar)
                ).exists()
                for model in (Student, Teacher)
            ):
                raise ValidationError("Unknown avatar.")
        r.user.preferences = {"preferencesJson": raw, "avatarFileId": avatar}
        r.user.save(update_fields=["preferences"])
        return Response(
            {
                "userId": r.user.id,
                **r.user.preferences,
                "avatarUrl": f"/api/files/{avatar}" if avatar else None,
            }
        )


class Sessions(Protected):
    def rows(self, r, **kw):
        return Response(
            [
                {
                    "familyId": s.id,
                    "createdAtUtc": s.created,
                    "expiresAtUtc": s.expires,
                    "isActive": not s.revoked and s.expires > timezone.now(),
                }
                for s in LoginSession.objects.filter(subject=r.user.id)
            ]
        )

    def details(self, r, **kw):
        return Response(
            [
                {
                    "sessionId": s.id,
                    "createdAtUtc": s.created,
                    "lastUsedAtUtc": s.last_used,
                    "expiresAtUtc": s.expires,
                    "isActive": not s.revoked and s.expires > timezone.now(),
                    "isCurrent": s.id == r.auth.session_id,
                    "hasDeviceBinding": False,
                    "hasUserAgentBinding": False,
                }
                for s in LoginSession.objects.filter(subject=r.user.id)
            ]
        )

    def revoke(self, r, **kw):
        rows = LoginSession.objects.filter(subject=r.user.id)
        if r.data.get("revokeAll") is not True:
            rows = rows.filter(id=uuid_value(r.data.get("familyId")))
        rows.update(revoked=True)
        return Response(OK)

    def single(self, r, sessionId, **kw):
        if not LoginSession.objects.filter(subject=r.user.id, id=sessionId).update(
            revoked=True
        ):
            raise NotFound()
        return Response(OK)

    def others(self, r, **kw):
        LoginSession.objects.filter(subject=r.user.id).exclude(
            pk=r.auth.session_id
        ).update(revoked=True)
        return Response(OK)

    def policies(self, r, **kw):
        require(
            r.user,
            "tenant:settings:manage" if r.method == "PUT" else "tenant:settings:read",
        )
        if r.method == "PUT":
            vals = {k: r.data.get(k) for k in DEFAULT_POLICY}
            days = vals["defaultServicePrincipalKeyExpiryDays"]
            if (
                any(type(vals[k]) is not type(v) for k, v in DEFAULT_POLICY.items())
                or not 1 <= days <= 3650
            ):
                raise ValidationError("Invalid security policy.")
            Configuration.objects.update(security=vals)
        return Response(policy())


class Directory(Protected):
    def members(self, r, **kw):
        require(r.user, "users:read")
        q = Account.objects.all()
        if search := r.query_params.get("search"):
            q = q.filter(
                Q(email__icontains=search) | Q(profile__displayName__icontains=search)
            )
        return page(
            r,
            q,
            lambda a: {
                "userId": a.id,
                "displayName": a.profile.get("displayName", ""),
                "email": a.email,
                "role": a.role,
                "isDeleted": not a.active,
                "isOwner": a.owner,
            },
        )

    def change(self, r, userId, **kw):
        require(r.user, "users:manage")
        target = (
            Account.objects.select_for_update().filter(pk=userId, active=True).first()
        )
        if not target:
            raise NotFound()
        if target.owner or target.id == r.user.id:
            raise PermissionDenied("Owner and self modifications are restricted.")
        assignable(r.user, target.role)
        if r.method == "DELETE":
            target.active = False
        else:
            target.role = assignable(r.user, r.data.get("role")).name
        invalidate(target)
        return Response(OK)

    def invitation(self, r, **kw):
        require(r.user, "users:manage")
        if r.method == "POST":
            row, raw = mint(
                "invite",
                email(r.data),
                assignable(r.user, r.data.get("role") or "Basic").name,
            )
            return self.created(row, raw)
        q = IdentityTicket.objects.filter(purpose="invite")
        if r.query_params.get("includeAccepted", "").lower() != "true":
            q = q.filter(consumed__isnull=True)
        if r.query_params.get("includeRevoked", "").lower() != "true":
            q = q.filter(revoked__isnull=True)
        return page(
            r,
            q,
            lambda i: {
                "id": i.id,
                "email": i.email,
                "role": i.role,
                "expiresAtUtc": i.expires,
                "createdAtUtc": i.created,
                "acceptedAtUtc": i.consumed,
                "revokedAtUtc": i.revoked,
            },
        )

    def created(self, row, raw):
        return Response(
            {
                "email": row.email,
                "role": row.role,
                "expiresAtUtc": row.expires,
                "invitationToken": raw,
            }
        )

    def alter_invite(self, r, id, **kw):
        require(r.user, "users:manage")
        row = (
            IdentityTicket.objects.select_for_update()
            .filter(
                purpose="invite", id=id, consumed__isnull=True, revoked__isnull=True
            )
            .first()
        )
        if not row:
            raise NotFound()
        assignable(r.user, row.role)
        row.revoked = timezone.now()
        row.save()
        if self.action == "resend":
            return self.created(*mint("invite", row.email, row.role))
        return Response(OK)

    resend = alter_invite


class Roles(Protected):
    def initial(self, r, *a, **kw):
        super().initial(r, *a, **kw)
        require(r.user, "roles:view")

    def catalog(self, r, **kw):
        return Response(sorted(ADMIN))

    def listing(self, r, **kw):
        return Response(
            [
                {
                    "id": v.id,
                    "name": v.name,
                    **(
                        {"permissions": v.permissions}
                        if self.action == "detailed"
                        else {}
                    ),
                }
                for v in SchoolRole.objects.order_by("name")
            ]
        )

    detailed = listing

    def grants(self, r):
        values = r.data.get("permissions")
        if not isinstance(values, list) or any(
            not isinstance(v, str) or v not in ADMIN for v in values
        ):
            raise ValidationError("Unknown permission.")
        if not set(values) <= permissions(r.user):
            raise PermissionDenied()
        return sorted(set(values))

    def create_role(self, r, **kw):
        require(r.user, "roles:create")
        name = string(r.data, "roleName", 64)
        if (
            not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", name)
            or SchoolRole.objects.filter(name__iexact=name).exists()
        ):
            raise ValidationError("Invalid or existing role.")
        SchoolRole.objects.create(name=name, permissions=self.grants(r))
        return Response(OK)

    def change(self, r, roleName, **kw):
        role = role_named(roleName)
        if r.method == "GET":
            return Response(role.permissions)
        require(
            r.user,
            {
                "add": "roles:permission:add",
                "remove": "roles:permission:remove",
                "change": "roles:edit",
            }[self.action],
        )
        role = SchoolRole.objects.select_for_update().get(pk=role.pk)
        if role.name == "Admin" or not set(role.permissions) <= permissions(r.user):
            raise PermissionDenied()
        if self.action == "change":
            role.permissions = self.grants(r)
        else:
            grant = string(r.data, "permission")
            if grant not in permissions(r.user) or grant not in ADMIN:
                raise PermissionDenied()
            values = set(role.permissions)
            if self.action == "add":
                values.add(grant)
            else:
                values.discard(grant)
            role.permissions = sorted(values)
        role.save(update_fields=["permissions"])
        return Response(OK)

    add = change
    remove = change
