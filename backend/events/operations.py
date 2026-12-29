"""Payload-free queue diagnostics, always inside a tenant scope."""
from django.db.models import Count, Min, Q
from django.utils import timezone
from school.models import OutboxEvent, WebhookDelivery, WebhookInbox
from .outbox import require_transaction


def queue_health():
    tenant = require_transaction()
    now = timezone.now()
    local = OutboxEvent.objects.filter(tenant_id=tenant.pk)
    external = WebhookDelivery.objects.filter(tenant_id=tenant.pk)
    pending_local = Q(processed__isnull=True, dead_lettered__isnull=True)
    pending_external = Q(delivered__isnull=True, dead_lettered__isnull=True)
    ready_external = pending_external & Q(available__lte=now) & (Q(lease_until__isnull=True) | Q(lease_until__lte=now))
    outbox = local.aggregate(pending=Count('id', filter=pending_local), ready=Count('id', filter=pending_local & Q(available__lte=now)),
        completed=Count('id', filter=Q(processed__isnull=False)), dead=Count('id', filter=Q(dead_lettered__isnull=False)),
        oldest_pending=Min('occurred', filter=pending_local))
    webhooks = external.aggregate(pending=Count('id', filter=pending_external), ready=Count('id', filter=ready_external),
        leased=Count('id', filter=pending_external & Q(lease_until__gt=now)), expired_leases=Count('id', filter=pending_external & Q(lease_until__lte=now)),
        completed=Count('id', filter=Q(delivered__isnull=False)), dead=Count('id', filter=Q(dead_lettered__isnull=False)),
        oldest_pending=Min('created', filter=pending_external))
    for queue in (outbox, webhooks):
        oldest = queue.pop('oldest_pending')
        queue['oldest_pending_seconds'] = max(0, int((now-oldest).total_seconds())) if oldest else None
    return {'outbox': outbox, 'webhooks': webhooks, 'inbox_count': WebhookInbox.objects.filter(tenant_id=tenant.pk).count()}
