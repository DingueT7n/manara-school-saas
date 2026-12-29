"""Disposable PostgreSQL integration tests using the real runtime role."""
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4
import django

django.setup()
from django.core.exceptions import PermissionDenied
from django.db import DatabaseError, connections, transaction
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from events.outbox import password_changed, process_one, replay
from identity.accounts import create_account
from registry.models import Tenant
from school.models import Account, Notification, OutboxEvent, OutboxReceipt
from tenancy.context import worker_scope


class OutboxIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enterClassContext(override_settings(ALLOWED_HOSTS=['testserver', 'localhost']))
        cls.alpha, cls.beta, cls.gamma = [Tenant.objects.get(slug=s) for s in ('alpha','beta','gamma')]
        # Prior identity tests may already have queued reset notifications.
        for tenant in (cls.alpha, cls.beta, cls.gamma):
            for _ in range(100):
                with worker_scope(tenant.pk, tenant.version):
                    if process_one() == 'idle':
                        break
            else:
                raise AssertionError('Unexpected fixture backlog')

    def scope(self, t):
        return worker_scope(t.pk, t.version)

    def client(self, slug, email=None, password='Governance-demo-test-42'):
        c = APIClient()
        r = c.post('/api/identity/login/email', {'email':email or f'{slug}-admin@example.test','password':password}, format='json')
        self.assertEqual(r.status_code, 200)
        c.credentials(HTTP_AUTHORIZATION='Bearer ' + r.json()['auth']['jwtToken']['token'])
        return c

    def test_01_transaction_and_concurrent_delivery(self):
        with self.scope(self.alpha):
            subject = Account.objects.get(email='alpha-admin@example.test').pk
        with self.assertRaises(RuntimeError):
            with self.scope(self.alpha):
                event = password_changed(subject).pk
                raise RuntimeError('simulate business rollback')
        with self.scope(self.alpha):
            self.assertFalse(OutboxEvent.objects.filter(pk=event).exists())
            event = password_changed(subject).pk
        with self.scope(self.beta):
            self.assertFalse(OutboxEvent.objects.filter(pk=event).exists())
            self.assertEqual(process_one(), 'idle')
            with self.assertRaises(DatabaseError), transaction.atomic(using=self.beta.node):
                OutboxEvent.objects.create(tenant_id=self.alpha.pk, event_type='forbidden')
            with self.assertRaises(DatabaseError), transaction.atomic(using=self.beta.node):
                OutboxReceipt.objects.create(event_id=event, consumer='forbidden')
        self.assertFalse(OutboxEvent.objects.using(self.alpha.node).filter(pk=event).exists())
        def attempt(_):
            try:
                with self.scope(self.alpha):
                    return process_one()
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(attempt, range(2))), ['idle','processed'])
        with self.scope(self.alpha):
            self.assertEqual(Notification.objects.filter(event_id=event).count(),1)
            self.assertEqual(OutboxReceipt.objects.filter(event_id=event).count(),1)
            with self.assertRaises(DatabaseError), transaction.atomic(using=self.alpha.node):
                OutboxEvent.objects.filter(pk=event).delete()
            # Simulate redelivery of an already acknowledged event after user deletion.
            Notification.objects.filter(event_id=event).delete()
            OutboxEvent.objects.filter(pk=event).update(processed=None)
        with self.scope(self.alpha):
            self.assertEqual(process_one(),'processed')
            self.assertFalse(Notification.objects.filter(event_id=event).exists())
        with self.assertRaises(PermissionDenied):
            with worker_scope(self.alpha.pk, self.alpha.version+1):
                pass

    def test_02_retry_rollback_dead_letter_replay(self):
        with self.scope(self.gamma):
            subject = Account.objects.get(email='gamma-admin@example.test').pk
            event = password_changed(subject)
            event.max_retries=1
            event.save(update_fields=['max_retries'])
            event_id = event.pk
        def fail(row):
            Notification.objects.create(subject=subject,event_id=row.pk,title='temporary',body='rollback')
            raise ValueError('sensitive error should not be persisted')
        with patch('events.outbox.notify',side_effect=fail):
            with self.scope(self.gamma):
                self.assertEqual(process_one(),'retry')
                self.assertFalse(Notification.objects.filter(event_id=event_id).exists())
                row=OutboxEvent.objects.get(pk=event_id)
                self.assertEqual((row.attempts,row.error),(1,'handler_failed'))
                self.assertGreater(row.available,timezone.now())
            with self.scope(self.gamma):
                self.assertEqual(process_one(),'idle')
                OutboxEvent.objects.filter(pk=event_id).update(available=timezone.now()-timedelta(seconds=1))
            with self.scope(self.gamma):
                self.assertEqual(process_one(),'dead_lettered')
                self.assertFalse(OutboxReceipt.objects.filter(event_id=event_id).exists())
        with self.scope(self.alpha):
            self.assertFalse(replay(event_id))
        with self.scope(self.gamma):
            self.assertTrue(replay(event_id))
        with self.scope(self.gamma):
            self.assertEqual(process_one(),'processed')
            self.assertEqual(Notification.objects.filter(event_id=event_id).count(),1)
            self.assertFalse(replay(event_id))

    def test_03_password_producer_and_private_notifications(self):
        address='outbox-user@example.test'
        password='Outbox-demo-password-42'
        changed='Outbox-new-password-43'
        with self.scope(self.alpha):
            subject = create_account('email',address,password,'Teacher','Outbox','User').pk
        c=self.client('alpha',address,password)
        path='/api/notifications'
        self.assertEqual(c.put('/api/identity/password',{'currentPassword':password,'newPassword':changed,'confirmNewPassword':changed},format='json').status_code,200)
        c=self.client('alpha',address,changed)
        self.assertEqual(c.get(path).json()['items'],[])
        with self.scope(self.alpha):
            self.assertTrue(OutboxEvent.objects.filter(payload={'subject':str(subject)},processed__isnull=True).exists())
            password_changed(subject)
        for _ in range(2):
            with self.scope(self.alpha):
                self.assertEqual(process_one(),'processed')
        result=c.get(path,{'pageSize':1}).json()
        first=result['items'][0]['id']
        self.assertTrue(result['hasNextPage'])
        second=c.get(path,{'pageSize':1,'cursor':result['nextCursor']}).json()['items'][0]['id']
        self.assertNotEqual(first,second)
        for other in (self.client('alpha'),self.client('beta')):
            self.assertEqual(other.patch(path+'/'+first+'/read',{},format='json').status_code,404)
            self.assertEqual(other.get(path,{'cursor':result['nextCursor']}).status_code,400)
            self.assertEqual(other.delete(path+'/bulk',{'notificationIds':[first]},format='json').status_code,404)
        self.assertEqual(c.patch(path+'/'+first+'/read',{},format='json').status_code,204)
        self.assertTrue(c.get(path).json()['items'][0]['isRead'])
        self.assertEqual(c.patch(path+'/read-all',{},format='json').status_code,204)
        self.assertTrue(all(n['isRead'] for n in c.get(path).json()['items']))
        self.assertEqual(c.delete(path+'/bulk',{'notificationIds':[first]},format='json').status_code,204)
        self.assertEqual(c.delete(path+'/all').status_code,204)
        self.assertEqual(c.get(path).json()['items'],[])
