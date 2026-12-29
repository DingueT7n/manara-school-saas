import json
from django.core.management.base import BaseCommand, CommandError
from events.operations import queue_health
from registry.models import Tenant
from tenancy.context import worker_scope


class Command(BaseCommand):
    help = 'Show payload-free queue diagnostics for one active school.'

    def add_arguments(self, parser):
        parser.add_argument('school')
        parser.add_argument('--fail-on-dead', action='store_true')

    def handle(self, *args, **opts):
        tenant = Tenant.objects.filter(slug=opts['school'], state='active').first()
        if not tenant:
            raise CommandError('Active school not found.')
        with worker_scope(tenant.pk, tenant.version):
            result = queue_health()
        self.stdout.write(json.dumps(result, sort_keys=True))
        if opts['fail_on_dead'] and (result['outbox']['dead'] or result['webhooks']['dead']):
            raise CommandError('Dead-lettered work requires investigation.')
