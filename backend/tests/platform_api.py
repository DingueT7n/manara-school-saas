"""Platform-plane integration contracts using the independently restricted database login."""
import os
import unittest
from datetime import timedelta
from pathlib import Path
import django

django.setup()
from django.conf import settings
from django.db import DatabaseError, connection, transaction
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from registry.models import PlatformSession, Tenant, TenantSubscription, PlatformAudit
from tests.platform_cases import PASSWORD

PREFIX = '/api/platform/'


class PlatformAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.enterClassContext(override_settings(ALLOWED_HOSTS=['testserver']))

    def login(self, email='platform@example.test'):
        client = APIClient()
        response = client.post(PREFIX + 'identity/login/email', {'email': email, 'password': PASSWORD}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        data = response.json()
        client.credentials(HTTP_AUTHORIZATION='Bearer ' + data['jwtToken']['token'])
        return client, data

    def test_01_plane_separation_and_permissions(self):
        self.assertEqual(list(settings.DATABASES), ['default'])
        anonymous = APIClient()
        self.assertEqual(anonymous.get(PREFIX + 'plans').status_code, 401)
        self.assertEqual(anonymous.post(PREFIX + 'identity/login/email', {'email':'platform@example.test','password':'wrong'}, format='json').status_code, 401)
        anonymous.credentials(HTTP_AUTHORIZATION='Bearer ' + os.environ['SCHOOL_TEST_TOKEN'])
        self.assertEqual(anonymous.get(PREFIX + 'plans').status_code, 401)
        client, data = self.login()
        Path(os.environ['SCHOOL_TEST_TOKEN_PATH']).write_text(data['jwtToken']['token'])
        self.assertEqual(client.get('/api/tenant/subscription').status_code, 404)
        self.assertEqual(client.get(PREFIX + 'plans', HTTP_X_TENANT='alpha').status_code, 403)
        monitor, _ = self.login('monitor@example.test')
        self.assertEqual(monitor.get(PREFIX + 'tenants/page?page=1&pageSize=1').json()['total'], 3)
        self.assertEqual(monitor.get(PREFIX + 'plans').status_code, 403)
        self.assertEqual(monitor.post(PREFIX + 'plans', {}, format='json').status_code, 403)
        with self.assertRaises(DatabaseError), transaction.atomic():
            with connection.cursor() as cur:
                cur.execute('SELECT * FROM registry_membership')
        with self.assertRaises(DatabaseError), transaction.atomic():
            Tenant.objects.filter(slug='alpha').update(node='single')

    def test_02_plan_subscription_and_flag_crud(self):
        client, _ = self.login()
        payload = {'code':' phase6b ', 'name':'Demo tier','monthlyPrice':'12.50','maxUsers':100,
                   'allowIsolatedDb':False,'requestsPerMinute':600,'burstRequests':0,'jobRetryLimit':10}
        response = client.post(PREFIX + 'plans', payload, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        plan = response.json(); pid = plan['id']
        self.assertEqual(plan['code'], 'PHASE6B')
        self.assertEqual(client.post(PREFIX + 'plans', payload, format='json').status_code, 409)
        self.assertEqual(client.put(PREFIX + 'plans/' + pid, {**payload,'name':'Updated'}, format='json').json()['name'], 'Updated')
        self.assertEqual(client.post(PREFIX + 'plans/' + pid, payload, format='json').status_code, 405)
        tenant = Tenant.objects.get(slug='gamma'); tid = str(tenant.pk)
        body = {'tenantId':tid,'planId':pid,'startedAt':None,'endsAt':None}
        one = client.post(PREFIX+'subscriptions', body, format='json')
        self.assertEqual(one.status_code, 201, one.data)
        two = client.post(PREFIX+'subscriptions', body, format='json')
        self.assertEqual(two.status_code, 201, two.data)
        first, second = one.json()['id'], two.json()['id']
        self.assertIsNotNone(TenantSubscription.objects.get(pk=first).ends_at)
        self.assertEqual(client.put(PREFIX+'subscriptions/'+first, {'planId':pid,'endsAt':None}, format='json').status_code, 409)
        self.assertEqual(client.delete(PREFIX+'plans/'+pid).status_code, 409)
        flag = PREFIX + f'tenants/{tid}/feature-flags/PORTFOLIO'
        self.assertEqual(client.put(flag, {'isEnabled':True}, format='json').json()['featureKey'], 'portfolio')
        self.assertEqual(client.delete(flag).status_code, 204)
        for sid in (first,second):
            self.assertEqual(client.delete(PREFIX+'subscriptions/'+sid).status_code, 204)
        self.assertEqual(client.delete(PREFIX+'plans/'+pid).status_code, 204)
        self.assertTrue(PlatformAudit.objects.filter(action='platform.subscription.create',tenant_id=tenant.pk).exists())

    def test_03_lifecycle_idempotency_stale_state_and_restore(self):
        client, _ = self.login()
        tenant = Tenant.objects.get(slug='gamma'); root = PREFIX + f'tenants/{tenant.pk}/'
        stamp = client.get(root+'health').json()['updatedAtUtc']
        request = {'reason':'Synthetic lifecycle test','idempotencyKey':'phase6b-suspend','expectedUpdatedUtc':stamp}
        result = client.post(root+'suspend', request, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.json()['status'],'Suspended')
        self.assertEqual(client.post(root+'suspend', request, format='json').json(), result.json())
        self.assertEqual(client.post(root+'unsuspend', request, format='json').status_code, 409)
        self.assertEqual(client.post(root+'unsuspend', {**request,'idempotencyKey':'stale'}, format='json').status_code, 409)
        self.assertFalse(client.get(root+'health').json()['canLogin'])
        for action, expected in [('lock','Locked'),('archive','SoftDeleted'),('restore','Active')]:
            body = {**request,'idempotencyKey':'phase6b-'+action,'expectedUpdatedUtc':client.get(root+'health').json()['updatedAtUtc']}
            self.assertEqual(client.post(root+action, body, format='json').json()['status'], expected)
        tenant.refresh_from_db()
        self.assertEqual(tenant.state,'active')
        self.assertEqual(len(client.get(root+'lifecycle-events').json()), 4)

    def test_04_delegated_role_management(self):
        client, _ = self.login()
        self.assertEqual(client.post(PREFIX+'access/roles', {'name':'Platform.Portfolio','permissions':['platform:tenants:read']}, format='json').status_code, 204)
        response = client.post(PREFIX+'access/users', {'email':'staff@example.test','fullName':'Demo Staff','password':PASSWORD,'role':'Platform.Portfolio'}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        staff, _ = self.login('staff@example.test')
        self.assertEqual(staff.get(PREFIX+'tenants').status_code, 200)
        self.assertEqual(staff.get(PREFIX+'access/users').status_code, 403)
        self.assertEqual(client.put(PREFIX+'access/users/'+response.json()+'/role', {'role':'PlatformAdmin'}, format='json').status_code, 400)
        self.assertEqual(client.put(PREFIX+'access/users/'+response.json()+'/role', {'role':'Platform.Operations'}, format='json').status_code, 204)
        self.assertEqual(staff.get(PREFIX+'tenants').status_code, 401)

    def test_05_refresh_replay_recent_password_and_logout(self):
        client, data = self.login()
        refresh = {'refreshToken':data['refreshToken']['token'],'expiredAccessToken':data['jwtToken']['token']}
        anonymous = APIClient()
        rotated = anonymous.post(PREFIX+'identity/refresh', refresh, format='json')
        self.assertEqual(rotated.status_code, 200, rotated.data)
        self.assertEqual(client.get(PREFIX+'plans').status_code, 401)
        client.credentials(HTTP_AUTHORIZATION='Bearer '+rotated.json()['jwtToken']['token'])
        self.assertEqual(client.get(PREFIX+'plans').status_code, 200)
        self.assertEqual(anonymous.post(PREFIX+'identity/refresh', refresh, format='json').status_code, 401)
        self.assertEqual(client.get(PREFIX+'plans').status_code, 401)
        client, _ = self.login()
        PlatformSession.objects.filter(revoked=False).update(password_verified_at=timezone.now()-timedelta(minutes=6))
        self.assertEqual(client.get(PREFIX+'plans').status_code, 200)
        self.assertEqual(client.post(PREFIX+'plans', {}, format='json').status_code, 403)
        self.assertEqual(client.post(PREFIX+'identity/logout').status_code, 204)
        self.assertEqual(client.get(PREFIX+'plans').status_code, 401)

    def test_06_quota_configuration(self):
        from registry.models import SubscriptionPlan, MeteringEvent
        client, _ = self.login()
        monitor, _ = self.login('monitor@example.test')
        plan = SubscriptionPlan.objects.get(code='PREMIUM')
        tenant = Tenant.objects.get(slug='alpha')
        base = PREFIX + f'quotas/plans/{plan.pk}'
        metric = 'quota:platform_test'
        payload = {'metricKey': metric, 'limit': 4, 'windowSeconds': 3600}
        self.assertEqual(monitor.post(base, payload, format='json').status_code, 403)
        self.assertEqual(client.post(base, {**payload,'limit':-2}, format='json').status_code, 400)
        self.assertEqual(client.post(base, payload, format='json').status_code, 200)
        self.assertEqual(client.post(base, {**payload,'limit':7}, format='json').json()['limit'], 7)
        self.assertTrue(any(x['metricKey']==metric for x in client.get(base).json()))
        overrides = PREFIX + f'quotas/tenants/{tenant.pk}'
        self.assertEqual(client.post(overrides, {'metricKey':metric,'overrideLimit':2}, format='json').status_code, 200)
        self.assertTrue(any(x['metricKey']==metric for x in client.get(overrides).json()))
        self.assertEqual(client.delete(overrides+'/'+metric).status_code, 204)
        self.assertEqual(client.delete(base+'/'+metric).status_code, 204)
        with self.assertRaises(DatabaseError), transaction.atomic():
            MeteringEvent.objects.count()
