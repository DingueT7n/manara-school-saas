from django.core.management.base import BaseCommand
from registry.models import Tenant
from tenancy.context import worker_scope
from identity.tickets import deliver_one


class Command(BaseCommand):
    help = "Deliver pending school identity email from the transactional outbox."

    def handle(self, **options):
        for tenant in Tenant.objects.filter(state="active"):
            while True:
                with worker_scope(tenant.id, tenant.version):
                    if not deliver_one():
                        break
