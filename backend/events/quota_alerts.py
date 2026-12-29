"""Trusted scheduler: serialize observations and queue effects atomically."""
from registry.alert_rules import DEFAULT_ALERTS, validate_alerts
from registry.quotas import snapshots
from school.models import Configuration, OutboxEvent, WebhookEndpoint, WebhookDelivery
from .outbox import require_transaction
from .quota_alert_rules import QUOTA_THRESHOLD, transitions
from .rules import MAX_RETRIES


def scan():
    tenant = require_transaction()
    config = Configuration.objects.select_for_update().get(tenant_id=tenant.pk)
    policy = validate_alerts(DEFAULT_ALERTS | config.quota_alerts)
    if not policy['enabled']:
        if config.quota_alert_state:
            config.quota_alert_state = {}
            config.save(update_fields=['quota_alert_state'])
        return {'observed': 0, 'alerts': 0, 'webhooks': 0}
    snapshot = snapshots()
    current, alerts = transitions(snapshot['quotas'], config.quota_alert_state, policy)
    budget = min(MAX_RETRIES, snapshot['jobRetryLimit'])
    # Explicit event subscription only. Legacy wildcard endpoints must not
    # start receiving real usage data after an upgrade.
    endpoints = list(WebhookEndpoint.objects.filter(tenant_id=tenant.pk, active=True, event_filter=QUOTA_THRESHOLD).values_list('id', flat=True)) if alerts and policy['sendWebhook'] else []
    for payload in alerts:
        OutboxEvent.objects.create(tenant_id=tenant.pk, event_type=QUOTA_THRESHOLD, payload=payload, max_retries=budget)
        for endpoint_id in endpoints:
            WebhookDelivery.objects.create(tenant_id=tenant.pk, endpoint_id=endpoint_id, event_type=QUOTA_THRESHOLD, payload=payload, max_retries=budget)
    if current != config.quota_alert_state:
        config.quota_alert_state = current
        config.save(update_fields=['quota_alert_state'])
    return {'observed': len(snapshot['quotas']), 'alerts': len(alerts), 'webhooks': len(alerts)*len(endpoints)}
