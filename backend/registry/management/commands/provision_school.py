from uuid import UUID
from django.core.management.base import BaseCommand

from registry.provisioning import provision


class Command(BaseCommand):
    help = "Reserve, provision, migrate, seed and verify a tenant placement."
    requires_system_checks = []

    def add_arguments(self, parser):
        parser.add_argument("slug")
        parser.add_argument("node")
        parser.add_argument("--name")
        parser.add_argument("--tenant-id",type=UUID)

    def handle(self, slug, node, **options):
        self.stdout.write(str(provision(slug, node, options["name"],options["tenant_id"])))
