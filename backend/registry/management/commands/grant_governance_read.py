from django.core.management.base import BaseCommand, CommandError
from django.core.exceptions import ValidationError
from registry.governance import require_operator
from registry.models import Tenant
from school.models import SchoolRole
from tenancy.context import worker_scope


class Command(BaseCommand):
    help = 'Explicitly grant feature flag read access to an existing school role.'

    def add_arguments(self, parser):
        parser.add_argument('slug')
        parser.add_argument('role')

    def handle(self, slug, role, **options):
        try:
            require_operator()
            tenant = Tenant.objects.get(slug=slug)
            with worker_scope(tenant.id, tenant.version):
                row = SchoolRole.objects.select_for_update().get(name__iexact=role)
                row.permissions = sorted(set(row.permissions) | {'feature_flags:read'})
                row.save(update_fields=['permissions'])
        except (ValidationError, Tenant.DoesNotExist, SchoolRole.DoesNotExist) as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write('Feature flag read permission granted.')
