import calendar
from datetime import datetime
from uuid import UUID
from django.core import signing
from django.db.models import Q
from rest_framework import serializers as s
from rest_framework.exceptions import PermissionDenied, NotFound, ValidationError
from rest_framework.response import Response
from school.models import Teacher, Group, Assignment
from tenancy.router import bound

DAYS = list(calendar.day_name)
ARABIC_DAYS = "الاثنين الثلاثاء الأربعاء الخميس الجمعة السبت الأحد".split()
AVATAR = "/images/profiles/student-profile.svg"
OK = {"message": "Operation successful"}


def day_number(value):
    aliases = {k.lower(): i for i, k in enumerate(DAYS)}
    aliases.update({k: i for i, k in enumerate(ARABIC_DAYS)})
    aliases.update({"الإثنين": 0, "الاربعاء": 2, "الاحد": 6})
    if not isinstance(value, str) or value.strip().lower() not in aliases:
        raise ValidationError({"day": "Invalid weekday."})
    return aliases[value.strip().lower()]


def uuid_value(value):
    return s.UUIDField().run_validation(value)


def item(query, key):
    obj = query.filter(pk=uuid_value(key)).first()
    if obj is None:
        raise NotFound()
    return obj


def admin(user):
    return user.role.lower() == "admin"


def teacher(user):
    if user.role.lower() != "teacher":
        raise PermissionDenied()
    row = Teacher.objects.filter(
        Q(account_id=user.pk) | Q(account_id__isnull=True, id=user.pk), active=True
    ).first()
    if not row:
        raise PermissionDenied("An active teacher profile is required.")
    return row


def groups(user, cap=None):
    if admin(user):
        return Group.objects.all()
    matches = Assignment.objects.filter(teacher=teacher(user))
    if cap:
        matches = matches.filter(Q(primary=True) | Q(**{cap: True}))
    return Group.objects.filter(id__in=matches.values("group_id"))


def permitted_group(user, key, cap=None):
    if not groups(user, cap).filter(pk=key).exists():
        raise PermissionDenied("Group assignment does not permit this operation.")


def page(request, query, project, limit=100, default=25):
    size = s.IntegerField(min_value=1).run_validation(
        request.query_params.get("pageSize", default)
    )
    size = min(limit, size)
    total = (
        query.count()
        if request.query_params.get("includeTotalCount", "").lower() == "true"
        else None
    )
    cursor = request.query_params.get("cursor")
    salt = f"school:{bound().id}:{query.model._meta.label_lower}"
    if cursor:
        try:
            stamp, pk = signing.loads(cursor, salt=salt)
            stamp = datetime.fromisoformat(stamp)
            pk = UUID(pk)
        except (ValueError, TypeError, signing.BadSignature):
            raise ValidationError({"cursor": "Invalid cursor."})
        query = query.filter(Q(created__lt=stamp) | Q(created=stamp, id__lt=pk))
    rows = list(query.order_by("-created", "-id")[: size + 1])
    more = len(rows) > size
    cursor = (
        signing.dumps(
            [rows[size - 1].created.isoformat(), str(rows[size - 1].pk)], salt=salt
        )
        if more
        else None
    )
    return Response(
        {
            "items": [project(row) for row in rows[:size]],
            "hasNextPage": more,
            "nextCursor": cursor,
            "totalCount": total,
        }
    )


def text(value, maxlen=200):
    return s.CharField(max_length=maxlen).run_validation(value)


def optional(value, maxlen=200):
    return s.CharField(
        max_length=maxlen, allow_null=True, allow_blank=True
    ).run_validation(value)


def integer(value, lo, hi):
    return s.IntegerField(min_value=lo, max_value=hi).run_validation(value)


def array(value):
    if not isinstance(value, list) or any(not isinstance(v, dict) for v in value):
        raise ValidationError("Expected an array of objects.")
    return value
