from getpass import getpass
from django.core.management.base import BaseCommand
from registry.models import Tenant
from tenancy.context import worker_scope
from identity.accounts import create_account
from identity.security import email


class Command(BaseCommand):
    help = "Bootstrap a tenant-local school owner using a password prompt."

    def add_arguments(self, parser):
        parser.add_argument("slug")
        parser.add_argument("email")

    def handle(self, slug, **options):
        tenant = Tenant.objects.get(slug=slug)
        with worker_scope(tenant.id, tenant.version):
            user = create_account(
                "email",
                email(options),
                getpass(),
                "Admin",
                "School",
                "Admin",
                owner=True,
            )
            self.stdout.write(str(user.id))
