"""Recipient-only bell notifications, using the legacy cursor response shape."""
from django.core import signing
from django.db.models import Q
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from identity.views import Protected
from identity.security import uuid_value
from school.models import Notification
from tenancy.router import bound
from .rules import cursor_values

SALT = 'school-notifications-cursor-v1'


def response(row):
    return {'id': row.pk, 'title': row.title, 'body': row.body, 'isRead': row.is_read,
            'createdUtc': row.created, 'type': 100, 'data': None}


class Notifications(Protected):
    def own(self, r):
        return Notification.objects.filter(tenant_id=bound().pk, subject=r.user.pk)

    def collection(self, r, **kw):
        try:
            size = int(r.query_params.get('pageSize', '20'))
            if not 1 <= size <= 100:
                raise ValueError()
        except (ValueError, TypeError):
            raise ValidationError('pageSize must be between 1 and 100.')
        query = self.own(r)
        if cursor := r.query_params.get('cursor'):
            try:
                if len(cursor) > 2048:
                    raise ValueError()
                tenant, subject, created, pk = cursor_values(signing.loads(cursor, salt=SALT, max_age=86400))
                if tenant != bound().pk or subject != r.user.pk:
                    raise ValueError()
            except (signing.BadSignature, ValueError, TypeError, AttributeError, OverflowError):
                raise ValidationError('Invalid notification cursor.')
            query = query.filter(Q(created__lt=created) | Q(created=created, id__lt=pk))
        rows = list(query.order_by('-created', '-id')[:size+1])
        more = len(rows) > size
        rows = rows[:size]
        last = rows[-1] if more else None
        next_cursor = signing.dumps({'tenant': str(bound().pk), 'subject': str(r.user.pk), 'created': last.created.isoformat(), 'id': str(last.pk)}, salt=SALT) if last else None
        return Response({'items': [response(row) for row in rows], 'nextCursor': next_cursor, 'hasNextPage': more, 'totalCount': None})

    def read(self, r, id, **kw):
        if not self.own(r).filter(pk=id).update(is_read=True):
            raise NotFound()
        return Response(status=204)

    def read_all(self, r, **kw):
        self.own(r).update(is_read=True)
        return Response(status=204)

    def delete_all(self, r, **kw):
        self.own(r).delete()
        return Response(status=204)

    def delete_many(self, r, **kw):
        raw = r.data.get('notificationIds') if isinstance(r.data, dict) else None
        if not isinstance(raw, list) or not 1 <= len(raw) <= 100:
            raise ValidationError('Provide 1 to 100 notification IDs.')
        ids = set(uuid_value(value) for value in raw)
        rows = self.own(r).filter(pk__in=ids)
        # Do not silently delete a partial set when a requested row is not owned.
        if len(list(rows.select_for_update().values_list('pk', flat=True))) != len(ids):
            raise NotFound()
        rows.delete()
        return Response(status=204)
