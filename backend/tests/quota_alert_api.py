"""PostgreSQL integration: atomic observation, isolation, local delivery and monitoring."""
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4
import django

django.setup()
from django.db import connections
from django.utils import timezone
from events.operations import queue_health
from events.outbox import process_one
from events.quota_alert_rules import QUOTA_THRESHOLD
from events.quota_alerts import scan
from registry.alert_rules import DEFAULT_ALERTS
from registry.models import Tenant
from registry.quotas import snapshots
from school.models import Account, Configuration, Notification, OutboxEvent, WebhookDelivery, WebhookEndpoint
from tenancy.context import worker_scope


class QuotaAlertIntegration(unittest.TestCase):
    def test_atomic_crossings_and_isolation(self):
        alpha, beta, gamma = [Tenant.objects.get(slug=s) for s in ('alpha','beta','gamma')]
        def scope(t):
            return worker_scope(t.pk, t.version)
        metric = 'quota:scanner_test'
        policy = DEFAULT_ALERTS | {'enabled': True, 'sendWebhook': True}
        with scope(alpha):
            # Read real quotas under the runtime role before controlling time/usage for the test.
            self.assertIn('quotas', snapshots())
            Configuration.objects.update(quota_alerts=policy, quota_alert_state={})
            endpoint, wildcard, inactive = [WebhookEndpoint.objects.create(url='https://hooks.example.test/receive', secret_ciphertext='not-used-in-this-test', fingerprint=uuid4().hex, event_filter=f, active=a) for f,a in [(QUOTA_THRESHOLD,True),('*',True),(QUOTA_THRESHOLD,False)]]
            owners = set(Account.objects.filter(active=True, owner=True).values_list('id', flat=True))
            self.assertTrue(owners)
        def snapshot(used):
            return {'quotas':[{'metricKey':metric,'currentUsage':used,'limit':100}], 'jobRetryLimit':2}
        with patch('events.quota_alerts.snapshots', return_value=snapshot(80)):
            with self.assertRaises(RuntimeError), scope(alpha):
                self.assertEqual(scan()['alerts'],1)
                raise RuntimeError('simulate rollback')
            with scope(alpha):
                self.assertFalse(OutboxEvent.objects.filter(event_type=QUOTA_THRESHOLD).exists())
                self.assertEqual(Configuration.objects.get().quota_alert_state,{})
                self.assertFalse(WebhookDelivery.objects.filter(endpoint_id=endpoint.pk).exists())
            def attempt(_):
                try:
                    with scope(alpha):
                        return scan()['alerts']
                finally:
                    connections.close_all()
            with ThreadPoolExecutor(max_workers=2) as pool:
                self.assertEqual(sorted(pool.map(attempt,range(2))),[0,1])
        with scope(alpha):
            event = OutboxEvent.objects.get(event_type=QUOTA_THRESHOLD)
            delivery = WebhookDelivery.objects.get(endpoint_id=endpoint.pk)
            self.assertEqual(delivery.payload,event.payload)
            self.assertEqual(delivery.max_retries,2)
            self.assertFalse(WebhookDelivery.objects.filter(endpoint_id__in=[wildcard.pk,inactive.pk]).exists())
            before = queue_health()
            WebhookDelivery.objects.filter(pk=delivery.pk).update(lease_token=uuid4(), lease_until=timezone.now()-timedelta(seconds=1))
            after = queue_health()
            self.assertEqual(after['webhooks']['expired_leases'],before['webhooks']['expired_leases']+1)
        for _ in range(100):
            with scope(alpha):
                process_one()
                if OutboxEvent.objects.get(pk=event.pk).processed:
                    self.assertEqual(set(Notification.objects.filter(event_id=event.pk).values_list('subject',flat=True)),owners)
                    break
        else:
            self.fail('Quota event not processed')
        for tenant in (beta,gamma):
            with scope(tenant):
                self.assertFalse(OutboxEvent.objects.filter(pk=event.pk).exists())
                self.assertFalse(WebhookDelivery.objects.filter(pk=delivery.pk).exists())
                self.assertFalse(Notification.objects.filter(event_id=event.pk).exists())
        for used, expected in [(90,0),(100,1),(70,0),(80,1)]:
            with patch('events.quota_alerts.snapshots', return_value=snapshot(used)), scope(alpha):
                self.assertEqual(scan()['alerts'],expected)
        with scope(alpha):
            self.assertEqual(OutboxEvent.objects.filter(event_type=QUOTA_THRESHOLD).count(),3)
            Configuration.objects.update(quota_alerts=DEFAULT_ALERTS)
            self.assertEqual(scan()['alerts'],0)
            self.assertEqual(Configuration.objects.get().quota_alert_state,{})
            WebhookEndpoint.objects.filter(pk__in=[endpoint.pk,wildcard.pk,inactive.pk]).update(active=False)

    def test_real_metering_snapshot(self):
        # The quota fixture and tests run immediately before this module in verify.py.
        alpha = Tenant.objects.get(slug='alpha')
        with worker_scope(alpha.pk, alpha.version):
            Configuration.objects.update(quota_alerts=DEFAULT_ALERTS | {'enabled': True}, quota_alert_state={})
            self.assertEqual(snapshots('quota:test_events')['quotas'][0]['currentUsage'],2)
            self.assertGreaterEqual(scan()['alerts'],1)
            self.assertTrue(OutboxEvent.objects.filter(event_type=QUOTA_THRESHOLD, payload__metricKey='quota:test_events', payload__severity='critical').exists())
            self.assertEqual(scan()['alerts'],0)
            Configuration.objects.update(quota_alerts=DEFAULT_ALERTS)
            scan()
