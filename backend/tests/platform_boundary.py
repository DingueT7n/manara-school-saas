"""Run under the restricted school process, never platform settings."""
import sys
import unittest
from pathlib import Path
import django

django.setup()
from django.db import DatabaseError, transaction
from django.test import override_settings
from rest_framework.test import APIClient
from registry.models import PlatformAccount, PlatformSession, Tenant, TenantFeatureFlag


class PlatformBoundary(unittest.TestCase):
    def test_school_role_cannot_read_platform_credentials_or_write_registry(self):
        for model in (PlatformAccount, PlatformSession):
            with self.assertRaises(DatabaseError), transaction.atomic():
                model.objects.count()
        with self.assertRaises(DatabaseError), transaction.atomic():
            Tenant.objects.filter(slug='alpha').update(state='suspended')
        with self.assertRaises(DatabaseError), transaction.atomic():
            TenantFeatureFlag.objects.filter(tenant__slug='alpha').update(is_enabled=False)
        with override_settings(ALLOWED_HOSTS=['testserver']):
            self.assertEqual(APIClient().get('/api/platform/plans').status_code, 404)


if __name__ == '__main__':
    with override_settings(ALLOWED_HOSTS=['testserver']):
        client = APIClient()
        if sys.argv[1] == 'school-token':
            response = client.post('/api/identity/login/email', {'email': 'alpha-admin@example.test', 'password': 'Governance-demo-test-42'}, format='json')
            assert response.status_code == 200, response.status_code
            print(response.json()['auth']['jwtToken']['token'])
        else:
            token = Path(sys.argv[2]).read_text()
            client.credentials(HTTP_AUTHORIZATION='Bearer ' + token)
            assert client.get('/api/tenant/subscription').status_code == 401
