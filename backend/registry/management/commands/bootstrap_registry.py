from django.core.management.base import BaseCommand

from registry.provisioning import migrate_registry


class Command(BaseCommand):
    help = "Create or reconcile the school control database and its read-only runtime role."
    requires_system_checks = []

    def handle(self, *args, **options):
        migrate_registry()
        self.stdout.write("Registry ready")
