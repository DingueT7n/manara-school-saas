from getpass import getpass
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.contrib.auth.hashers import make_password
from registry.governance import require_operator
from registry.models import PlatformAccount, PlatformRole
from platform_api.access import ADMIN


class Command(BaseCommand):
    help = 'Create an initial platform administrator with maintenance credentials (password prompted).'

    def add_arguments(self, parser):
        parser.add_argument('email')

    def handle(self, email, **kwargs):
        require_operator()
        email = email.strip().lower()
        try:
            validate_email(email)
        except ValidationError as exc:
            raise CommandError('Invalid email') from exc
        password = getpass('Platform password: ')
        if not 12 <= len(password) <= 256 or password.isdecimal() or password != getpass('Confirm: '):
            raise CommandError('Use a matching password of 12–256 characters (not only digits).')
        try:
            PlatformAccount.objects.create(email=email, full_name='Platform administrator', role=PlatformRole.objects.get(pk=ADMIN), password_hash=make_password(password))
        except (IntegrityError, PlatformRole.DoesNotExist) as exc:
            raise CommandError('Admin already exists or platform bootstrap is missing.') from exc
        self.stdout.write('Platform administrator created.')
