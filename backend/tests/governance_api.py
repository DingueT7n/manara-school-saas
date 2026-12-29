import unittest
import django

django.setup()
from django.core.exceptions import ValidationError
from django.db import DatabaseError, transaction
from django.test import override_settings
from rest_framework.test import APIClient
from identity.accounts import create_account
from registry.governance import set_flag
from registry.models import Tenant, TenantFeatureFlag
from tenancy.context import worker_scope


class GovernanceContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.enterClassContext(override_settings(ALLOWED_HOSTS=['testserver', 'localhost']))
        cls.password = 'Governance-demo-test-42'
        for tenant in Tenant.objects.all():
            with worker_scope(tenant.id, tenant.version):
                for role in ('Admin', 'Teacher'):
                    create_account('email', f'{tenant.slug}-{role.lower()}@example.test', cls.password, role, 'Demo', role)

    def client_for(self, slug, role='admin'):
        client = APIClient()
        response = client.post('/api/identity/login/email', {'email': f'{slug}-{role}@example.test', 'password': self.password}, format='json')
        self.assertEqual(response.status_code, 200)
        client.credentials(HTTP_AUTHORIZATION='Bearer ' + response.json()['auth']['jwtToken']['token'])
        return client

    def test_scoped_reads_and_empty_subscription(self):
        for slug, code, enabled in [('alpha', 'PREMIUM', True), ('beta', 'BASIC', False), ('gamma', None, None)]:
            client = self.client_for(slug)
            for prefix in ['/api/', f'/api/t/{slug}/']:
                sub = client.get(prefix + 'tenant/subscription')
                self.assertEqual(sub.status_code, 200)
                self.assertEqual(sub.json()['planCode'], code)
                self.assertEqual(sub.json()['active'], code is not None)
                flags = client.get(prefix + 'tenant/feature-flags')
                self.assertEqual(flags.status_code, 200)
                self.assertEqual(flags.json(), [] if enabled is None else [{'featureKey': 'reports', 'isEnabled': enabled}])

    def test_authorization_and_write_denials(self):
        client = self.client_for('alpha')
        self.assertEqual(client.get('/api/t/beta/tenant/subscription').status_code, 403)
        self.assertEqual(client.get('/api/tenant/feature-flags', HTTP_X_TENANT='beta').status_code, 403)
        self.assertEqual(self.client_for('alpha', 'teacher').get('/api/tenant/feature-flags').status_code, 403)
        self.assertEqual(client.put('/api/tenant/feature-flags', {}, format='json').status_code, 405)
        self.assertIn(APIClient().get('/api/tenant/subscription').status_code, (401, 403))
        with self.assertRaises(ValidationError):
            set_flag('alpha', 'reports', False)
        with self.assertRaises(DatabaseError), transaction.atomic(using='default'):
            TenantFeatureFlag.objects.filter(tenant__slug='alpha').update(is_enabled=False)
