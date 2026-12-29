"""Owner-side fixtures for disposable integration cluster only."""
from django.contrib.auth.hashers import make_password
from registry.models import PlatformAccount

PASSWORD = 'Synthetic-platform-test-42'


def seed():
    PlatformAccount.objects.create(email='platform@example.test', full_name='Demo administrator',
        password_hash=make_password(PASSWORD), role_id='PlatformAdmin')
    PlatformAccount.objects.create(email='monitor@example.test', full_name='Demo monitor',
        password_hash=make_password(PASSWORD), role_id='Platform.Monitoring')
