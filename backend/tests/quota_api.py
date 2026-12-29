"""Run with actual school runtime credentials against disposable PostgreSQL."""
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from uuid import uuid4
import django

django.setup()
from django.db import DatabaseError, connections, transaction
from django.test import override_settings
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, Throttled, ValidationError
from rest_framework.test import APIClient
from identity.accounts import create_account
from registry.models import MeteringEvent, PlanQuota, RateBucket, Tenant, TenantQuotaOverride
from registry.quota_rules import API_REQUESTS, USERS
from registry.quotas import (QuotaExceeded, admit_request, consume, entitlements, meter_scope, require_feature, snapshots, usage)
from tenancy.context import worker_scope


class QuotaIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enterClassContext(override_settings(ALLOWED_HOSTS=['testserver', 'localhost']))
        cls.alpha, cls.beta, cls.gamma = [Tenant.objects.get(slug=s) for s in ('alpha', 'beta', 'gamma')]

    def client_for(self, slug):
        client = APIClient()
        response = client.post('/api/identity/login/email', {'email':f'{slug}-admin@example.test','password':'Governance-demo-test-42'}, format='json')
        self.assertEqual(response.status_code, 200)
        client.credentials(HTTP_AUTHORIZATION='Bearer ' + response.json()['auth']['jwtToken']['token'])
        return client

    def test_01_override_idempotency_and_isolation(self):
        metric = 'quota:test_events'
        with worker_scope(self.alpha.pk, self.alpha.version):
            self.assertTrue(consume(metric, 1, 'same-id'))
            self.assertFalse(consume(metric, 1, 'same-id'))
            with self.assertRaises(ValidationError):
                consume(metric, 2, 'same-id')
            self.assertTrue(consume(metric, 1, 'next-id'))
            with self.assertRaises(QuotaExceeded):
                consume(metric, 1, 'over-limit')
            self.assertEqual(usage(metric), 2)
            self.assertEqual(snapshots(metric)['quotas'][0], {'metricKey': metric, 'currentUsage': 2, 'limit': 2, 'exceeded': True, 'isOverridden': True})
            self.assertFalse(snapshots('quota:expired')['quotas'][0]['isOverridden'])
            require_feature('reports')
            with self.assertRaises(PermissionDenied):
                require_feature('missing')
            with meter_scope():
                self.assertFalse(MeteringEvent.objects.filter(tenant_id=self.beta.pk).exists())
                with self.assertRaises(DatabaseError), transaction.atomic():
                    MeteringEvent.objects.create(tenant_id=self.beta.pk, metric_key=metric, quantity=1, idempotency_key='forbidden')
        with worker_scope(self.beta.pk, self.beta.version):
            self.assertTrue(consume(metric, 1, 'same-id'))
            self.assertEqual(usage(metric), 1)
            with self.assertRaises(PermissionDenied):
                require_feature('reports')
        self.assertEqual(MeteringEvent.objects.count(), 0)
        for model in (PlanQuota, TenantQuotaOverride):
            with self.assertRaises(DatabaseError), transaction.atomic():
                model.objects.all().delete()

    def test_02_concurrent_account_limit(self):
        def attempt(index):
            try:
                with worker_scope(self.alpha.pk, self.alpha.version):
                    create_account('email', f'quota-concurrency-{index}@example.test', 'Demo-Quota-Password-42', 'Teacher', 'Quota', 'Test')
                return True
            except QuotaExceeded:
                return False
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(attempt, range(2))), [False, True])
        with worker_scope(self.alpha.pk, self.alpha.version):
            self.assertTrue(snapshots(USERS)['quotas'][0]['exceeded'])

    def test_03_http_reads_and_rate_denial(self):
        client = self.client_for('alpha')
        url = '/api/tenant/metering/'
        response = client.get(url + 'governance')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['planCode'], 'PREMIUM')
        self.assertEqual(response.json()['tenantId'], str(self.alpha.pk))
        self.assertEqual(client.get(url + 'usage/quota:test_events?windowSeconds=3600').json()['currentUsage'], 2)
        self.assertEqual(client.get(url + 'usage/quota:test_events?windowSeconds=-1').status_code, 400)
        self.assertEqual(client.get('/api/t/beta/tenant/quotas').status_code, 403)
        self.assertEqual(client.post(url + 'usage', {}, format='json').status_code, 405)
        self.assertEqual(self.client_for('beta').get('/api/tenant/quotas').status_code, 429)

    def test_04_bucket_refill_and_failed_business_charge(self):
        # Control ledger commits independently of a later business rollback.
        with worker_scope(self.gamma.pk, self.gamma.version):
            self.assertEqual(entitlements()['planCode'], 'FREE')
            now = timezone.now()
            with meter_scope(write=True):
                RateBucket.objects.update_or_create(tenant_id=self.gamma.pk, defaults={'tokens': 1, 'minute': int(now.timestamp())//60})
            with patch('registry.quotas.timezone.now', return_value=now):
                baseline = usage(API_REQUESTS)
                admit_request()
                with self.assertRaises(Throttled):
                    admit_request()
                self.assertEqual(usage(API_REQUESTS), baseline+1)
        # A deliberately failed school transaction cannot roll back a committed event.
        with self.assertRaises(ValueError), worker_scope(self.gamma.pk, self.gamma.version):
            consume('quota:rollback_test', 1, uuid4().hex)
            raise ValueError('business rollback')
        with worker_scope(self.gamma.pk, self.gamma.version):
            self.assertEqual(usage('quota:rollback_test'), 1)

    def test_05_concurrent_metering_limit(self):
        def attempt(index):
            try:
                with worker_scope(self.alpha.pk, self.alpha.version):
                    return consume('quota:concurrent_events', 1, str(index))
            except QuotaExceeded:
                return False
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(attempt, range(2))), [False, True])
        with worker_scope(self.alpha.pk, self.alpha.version):
            self.assertEqual(usage('quota:concurrent_events'), 1)
