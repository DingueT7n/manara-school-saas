"""Local transactional outbox: no network I/O in handlers.

Each caller/worker owns a tenant transaction. Short database-only handlers run
under the row lock; a savepoint isolates handler failures from retry bookkeeping.
"""
from datetime import timedelta
from uuid import UUID

from django.db import connections, transaction
from django.utils import timezone
from registry.quotas import entitlements
from school.models import Account, Notification, OutboxEvent, OutboxReceipt
from tenancy.router import bound
from .rules import MAX_RETRIES, exhausted, retry_delay
from .quota_alert_rules import QUOTA_THRESHOLD

PASSWORD_CHANGED = 'identity.password_changed.v1'
CONSUMER = 'local-notification.v1'


def require_transaction():
    tenant = bound()
    if not connections[tenant.node].in_atomic_block:
        raise RuntimeError('Outbox requires a school transaction.')
    return tenant


def password_changed(subject):
    tenant = require_transaction()
    subject = UUID(str(subject))
    if not Account.objects.filter(tenant_id=tenant.pk, pk=subject).exists():
        raise ValueError('Unknown notification recipient.')
    return OutboxEvent.objects.create(
        tenant_id=tenant.pk, event_type=PASSWORD_CHANGED,
        payload={'subject': str(subject)},
        max_retries=min(MAX_RETRIES, entitlements()['jobRetryLimit']),
    )


def notify(event):
    tenant = require_transaction()
    if event.event_type == QUOTA_THRESHOLD:
        payload = event.payload
        if (set(payload) != {'eventType', 'metricKey', 'currentUsage', 'limit', 'severity'}
                or payload['eventType'] != QUOTA_THRESHOLD or payload['severity'] not in ('warning', 'critical')):
            raise ValueError('Invalid quota alert.')
        for subject in Account.objects.filter(tenant_id=tenant.pk, active=True, owner=True).values_list('id', flat=True):
            Notification.objects.get_or_create(tenant_id=tenant.pk, subject=subject, event_id=event.pk,
                defaults={'title': 'School quota ' + payload['severity'],
                          'body': f"Quota {payload['metricKey']}: {payload['currentUsage']} used, limit {payload['limit']}."})
        return
    if event.event_type != PASSWORD_CHANGED or set(event.payload) != {'subject'}:
        raise ValueError('Unsupported event.')
    subject = UUID(event.payload['subject'])
    # A deactivated or removed recipient is deliberately skipped.
    if Account.objects.filter(tenant_id=tenant.pk, pk=subject, active=True).exists():
        Notification.objects.get_or_create(
            tenant_id=tenant.pk, subject=subject, event_id=event.pk,
            defaults={'title': 'Password updated', 'body': 'Your school account password was updated. Contact your school administrator if you did not make this change.'},
        )


def process_one():
    tenant = require_transaction()
    now = timezone.now()
    event = (OutboxEvent.objects.select_for_update(skip_locked=True)
             .filter(tenant_id=tenant.pk, processed__isnull=True, dead_lettered__isnull=True, available__lte=now)
             .order_by('available', 'occurred', 'id').first())
    if event is None:
        return 'idle'
    event.attempts += 1
    try:
        with transaction.atomic(using=tenant.node):
            if not OutboxReceipt.objects.filter(tenant_id=tenant.pk, event_id=event.pk, consumer=CONSUMER).exists():
                notify(event)
                OutboxReceipt.objects.create(tenant_id=tenant.pk, event_id=event.pk, consumer=CONSUMER)
    except Exception:
        # Never persist arbitrary exception messages (which may contain secrets).
        event.error = 'handler_failed'
        if exhausted(event.attempts, event.max_retries):
            event.dead_lettered = timezone.now()
            result = 'dead_lettered'
        else:
            event.available = timezone.now() + timedelta(seconds=retry_delay(event.attempts))
            result = 'retry'
    else:
        event.processed = timezone.now()
        event.error = ''
        result = 'processed'
    event.save(update_fields=['attempts', 'available', 'processed', 'dead_lettered', 'error'])
    return result


def health():
    tenant = require_transaction()
    rows = OutboxEvent.objects.filter(tenant_id=tenant.pk)
    pending = rows.filter(processed__isnull=True, dead_lettered__isnull=True)
    return {'pending': pending.count(), 'ready': pending.filter(available__lte=timezone.now()).count(),
            'processed': rows.filter(processed__isnull=False).count(),
            'deadLettered': rows.filter(dead_lettered__isnull=False).count()}


def replay(event_id):
    tenant = require_transaction()
    event = OutboxEvent.objects.select_for_update().filter(tenant_id=tenant.pk, pk=event_id, dead_lettered__isnull=False).first()
    if event is None:
        return False
    event.dead_lettered = None
    event.attempts = 0
    event.available = timezone.now()
    event.error = ''
    event.save(update_fields=['dead_lettered', 'attempts', 'available', 'error'])
    return True
