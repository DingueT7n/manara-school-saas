"""Disposable PostgreSQL integration checks. All external HTTP is mocked."""
import time
import unittest
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4
import django

django.setup()
from cryptography.fernet import Fernet
from django.db import DatabaseError, transaction
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from events.webhook_rules import signature
from events.webhooks import claim_one, dispatch, finish, seal
from registry.models import Tenant
from school.models import WebhookDelivery, WebhookEndpoint, WebhookInbox
from tenancy.context import worker_scope


class WebhookIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enterClassContext(override_settings(ALLOWED_HOSTS=['testserver'], SCHOOL_WEBHOOK_HOSTS={'hooks.example.test'}, SCHOOL_WEBHOOK_KEY=Fernet.generate_key().decode()))
        cls.alpha, cls.beta, cls.gamma = [Tenant.objects.get(slug=s) for s in ('alpha','beta','gamma')]

    def scope(self, t):
        return worker_scope(t.pk, t.version)

    def client(self, slug):
        c = APIClient()
        r = c.post('/api/identity/login/email', {'email':f'{slug}-admin@example.test','password':'Governance-demo-test-42'}, format='json')
        self.assertEqual(r.status_code, 200)
        c.credentials(HTTP_AUTHORIZATION='Bearer ' + r.json()['auth']['jwtToken']['token'])
        return c

    def test_endpoint_leases_and_replay(self):
        client, other = self.client('alpha'), self.client('beta')
        secret = 'synthetic-secret-not-for-production-1234'
        r = client.post('/api/webhooks/endpoints', {'url':'https://hooks.example.test/receive','secret':secret}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertNotIn(secret, str(r.data))
        endpoint = r.json()['id']
        self.assertEqual(other.post(f'/api/tenant/webhooks/{endpoint}/test', {}, format='json').status_code, 404)
        r = client.post(f'/api/tenant/webhooks/{endpoint}/test', {}, format='json')
        self.assertEqual(r.status_code, 202, r.data)
        id = r.json()['deliveryId']
        with self.scope(self.alpha):
            self.assertNotEqual(WebhookEndpoint.objects.get(pk=endpoint).secret_ciphertext, secret)
            WebhookDelivery.objects.filter(pk=id).update(max_retries=1)
            first = claim_one()
            self.assertEqual(str(first.id), id)
            self.assertIsNone(claim_one())
            with self.assertRaises(RuntimeError):
                dispatch(first)
        with self.scope(self.beta):
            self.assertFalse(WebhookDelivery.objects.filter(pk=id).exists())
            with self.assertRaises(DatabaseError), transaction.atomic(using=self.beta.node):
                WebhookDelivery.objects.create(endpoint_id=endpoint, event_type='webhook.test')
        with self.scope(self.alpha):
            WebhookDelivery.objects.filter(pk=id).update(lease_until=timezone.now()-timedelta(seconds=1))
            second = claim_one()
            self.assertNotEqual(first.token, second.token)
            self.assertEqual(finish(first, 200, ''), 'stale_lease')
        with patch('events.webhooks.send', return_value=503) as transport:
            status, error = dispatch(second)
            self.assertEqual(status, 503)
            headers = transport.call_args.args[3]
            self.assertEqual(headers['X-Webhook-Idempotency-Key'], id)
        with self.scope(self.alpha):
            self.assertEqual(finish(second, status, error), 'dead_lettered')
        path = f'/api/tenant/webhooks/deliveries/{id}/replay'
        replay = client.post(path, {'idempotencyKey':'retry-1'}, format='json')
        self.assertEqual(replay.status_code, 202)
        self.assertEqual(replay.json()['deliveryId'], client.post(path, {'idempotencyKey':'retry-1'}, format='json').json()['deliveryId'])
        with self.scope(self.alpha):
            claim = claim_one()
        with patch('events.webhooks.send', return_value=204):
            status, error = dispatch(claim)
        with self.scope(self.alpha):
            self.assertEqual(finish(claim,status,error), 'delivered')

    def test_ingress_dedup_and_isolation(self):
        secret = 'another-synthetic-secret-for-test-only-123'
        provider = 'test-' + uuid4().hex[:8]
        r = self.client('gamma').post('/api/webhooks/inbound/configurations', {'provider':provider,'secret':secret}, format='json')
        self.assertEqual(r.status_code,200,r.data)
        anonymous = APIClient()
        body = b'{"event":"synthetic"}'
        timestamp, message = str(int(time.time())), 'message-1'
        headers = {'HTTP_X_WEBHOOK_TIMESTAMP':timestamp,'HTTP_X_WEBHOOK_MESSAGE_ID':message,
                   'HTTP_X_WEBHOOK_SIGNATURE':signature(secret,timestamp,message,body)}
        path = f'/api/inbound/webhooks/gamma/{provider}'
        first = anonymous.post(path, body, content_type='application/json', **headers)
        self.assertEqual(first.status_code,202,first.content)
        duplicate = anonymous.post(path, body, content_type='application/json', **headers)
        self.assertEqual(duplicate.status_code,200)
        self.assertTrue(duplicate.json()['duplicate'])
        self.assertEqual(anonymous.post(path, body, content_type='application/json', **(headers | {'HTTP_X_WEBHOOK_MESSAGE_ID':'message-2'})).status_code,403)
        self.assertEqual(anonymous.post(f'/api/inbound/webhooks/alpha/{provider}', body, content_type='application/json', **headers).status_code,403)
        with self.scope(self.gamma):
            self.assertEqual(WebhookInbox.objects.filter(provider=provider).count(),1)
        with self.scope(self.alpha):
            self.assertEqual(WebhookInbox.objects.filter(provider=provider).count(),0)
