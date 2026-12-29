"""Actual PostgreSQL runtime role, shared + dedicated placement, HTTP contracts."""
import unittest
from datetime import timedelta
from uuid import uuid4
import django

django.setup()
from django.db import DatabaseError, transaction
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from identity.access import DEFAULT_POLICY
from identity.machine_rules import fingerprint
from registry.alert_rules import DEFAULT_ALERTS
from registry.models import Tenant
from school.models import ServicePrincipal, TenantApiKey, Configuration
from tenancy.context import worker_scope


class MachineIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enterClassContext(override_settings(ALLOWED_HOSTS=['testserver', 'localhost']))
        cls.alpha, cls.beta, cls.gamma = [Tenant.objects.get(slug=s) for s in ('alpha','beta','gamma')]

    def human(self, slug, role='admin'):
        c = APIClient()
        r = c.post('/api/identity/login/email', {'email':f'{slug}-{role}@example.test','password':'Governance-demo-test-42'}, format='json')
        self.assertEqual(r.status_code, 200)
        c.credentials(HTTP_AUTHORIZATION='Bearer ' + r.json()['auth']['jwtToken']['token'])
        return c

    def machine(self, raw, authorization=False):
        c = APIClient()
        c.credentials(**({'HTTP_AUTHORIZATION': 'ApiKey ' + raw} if authorization else {'HTTP_X_API_KEY': raw}))
        return c

    def request(self, c, method, path, body=None, status=200, **headers):
        r = getattr(c, method)(path, **headers) if method == 'get' else getattr(c, method)(path, body or {}, format='json', **headers)
        self.assertEqual(r.status_code, status, f'{method} {path}: {r.status_code}')
        return r.json() if r.content else None

    def test_credentials_lifecycle_and_boundaries(self):
        alpha, beta, gamma = (self.human(t.slug) for t in (self.alpha,self.beta,self.gamma))
        teacher = self.human('alpha','teacher')
        api = '/api/security/api-keys'
        sp = '/api/tenant/service-principals'
        flags = '/api/tenant/feature-flags'
        metering = '/api/tenant/metering/governance'
        policy_path = '/api/tenant/security/policies'
        key_input = {'name':'monitor', 'scopes':['feature_flags:read']}
        self.request(alpha,'post',api,key_input,status=403)
        self.request(teacher,'get',api,status=403)
        try:
            for c in (alpha,beta,gamma):
                self.request(c,'put',policy_path,DEFAULT_POLICY | {'allowTenantApiKeys':True,'allowServicePrincipals':True})
            self.request(alpha,'post',api,{'name':'bad','scopes':['*']},status=400)
            self.request(alpha,'post',api,key_input | {'expiresAtUtc':(timezone.now()-timedelta(days=1)).isoformat()},status=400)
            key = self.request(alpha,'post',api,key_input)
            raw = key['apiKey']
            m = self.machine(raw)
            self.assertEqual(self.request(m,'get',flags), [{'featureKey':'reports','isEnabled':True}])
            self.request(self.machine(raw,True),'get',flags)
            self.request(m,'get',metering,status=403)
            self.request(m,'get','/api/t/beta/tenant/feature-flags',status=403)
            self.request(m,'get','/api/t/gamma/tenant/feature-flags',status=403)
            self.request(m,'get',api,status=401)
            self.request(m,'get','/api/v1/students',status=401)
            self.request(m,'get',flags,status=401,HTTP_AUTHORIZATION='Bearer conflicting')
            self.request(m,'post',flags,{},status=401)
            self.request(self.machine(raw[:-1]+('0' if raw[-1]!='0' else '1')),'get',flags,status=401)
            self.request(beta,'post',api+'/'+key['id']+'/revoke',status=404)
            self.assertFalse(any('apiKey' in row or 'secret_hash' in row for row in self.request(alpha,'get',api)))
            with worker_scope(self.alpha.pk,self.alpha.version):
                self.assertEqual(TenantApiKey.objects.get(pk=key['id']).secret_hash,fingerprint(raw))
            with worker_scope(self.beta.pk,self.beta.version):
                self.assertFalse(TenantApiKey.objects.filter(pk=key['id']).exists())
            self.assertEqual(TenantApiKey.objects.using(self.alpha.node).count(),0)
            principal = self.request(alpha,'post',sp,{'name':'integration','allowedScopes':['tenant:metering:read']})
            parent = sp+'/'+principal['id']
            self.request(alpha,'post',parent+'/keys',key_input,status=400)
            first = self.request(alpha,'post',parent+'/keys',{'name':'first','scopes':['tenant:metering:read']})
            self.assertIsNotNone(first['expiresAtUtc'])
            self.assertEqual(self.request(self.machine(first['apiKey']),'get',metering)['tenantId'],str(self.alpha.pk))
            second = self.request(alpha,'post',parent+'/rotate-secret',{'name':'second','scopes':['tenant:metering:read']})
            self.request(self.machine(first['apiKey']),'get',metering,status=401)
            self.request(self.machine(second['apiKey']),'get',metering)
            self.request(alpha,'post',parent+'/deactivate')
            self.request(self.machine(second['apiKey']),'get',metering,status=401)
            self.request(alpha,'post',api+'/'+key['id']+'/revoke')
            self.request(m,'get',flags,status=401)
            live = self.request(gamma,'post',api,key_input)
            self.assertEqual(self.request(self.machine(live['apiKey']),'get',flags),[])
            with worker_scope(self.gamma.pk,self.gamma.version):
                TenantApiKey.objects.filter(pk=live['id']).update(expires=timezone.now()-timedelta(seconds=1))
            self.request(self.machine(live['apiKey']),'get',flags,status=401)
            # Database-enforced parent/tenant integrity, even with raw FK id.
            with worker_scope(self.beta.pk,self.beta.version):
                with self.assertRaises(DatabaseError), transaction.atomic(using=self.beta.node):
                    TenantApiKey.objects.create(name='cross-tenant-parent',principal_id=principal['id'],prefix='test',secret_hash='0'*64,scopes=['feature_flags:read'],created_by=uuid4())
            enabled_key = self.request(alpha,'post',api,key_input | {'name':'policy-switch'})
            self.request(alpha,'put',policy_path,DEFAULT_POLICY)
            self.request(self.machine(enabled_key['apiKey']),'get',flags,status=401)
        finally:
            for c in (alpha,beta,gamma):
                self.request(c,'put',policy_path,DEFAULT_POLICY)

    def test_quota_alert_settings(self):
        alpha,beta = self.human('alpha'),self.human('beta')
        path = '/api/tenant/quota-alerts'
        self.assertEqual(self.request(alpha,'get',path),DEFAULT_ALERTS)
        changed = DEFAULT_ALERTS | {'enabled':True,'warningThresholdPercent':75}
        try:
            self.assertEqual(self.request(alpha,'put',path,changed),changed)
            self.assertEqual(self.request(beta,'get',path),DEFAULT_ALERTS)
            self.request(alpha,'put',path,changed | {'criticalThresholdPercent':20},status=400)
            self.request(self.human('alpha','teacher'),'get',path,status=403)
            self.assertEqual(self.request(alpha,'get',path),changed)
        finally:
            self.request(alpha,'put',path,DEFAULT_ALERTS)
