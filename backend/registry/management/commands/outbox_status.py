"""Trusted operator diagnostics; deliberately not a cross-plane HTTP route."""
import json
from uuid import UUID
from django.core.management.base import BaseCommand, CommandError
from events.outbox import health, replay
from registry.models import Tenant
from school.models import OutboxEvent
from tenancy.context import worker_scope


class Command(BaseCommand):
    help = 'Inspect one active school’s outbox or replay a dead-lettered local event.'

    def add_arguments(self, parser):
        parser.add_argument('school')
        parser.add_argument('--dead-letters', action='store_true')
        parser.add_argument('--replay', type=UUID)

    def handle(self, *args, **opts):
        tenant = Tenant.objects.filter(slug=opts['school'], state='active').first()
        if not tenant:
            raise CommandError('Active school not found.')
        if opts['dead_letters'] and opts['replay']:
            raise CommandError('Select either listing or replay.')
        with worker_scope(tenant.pk, tenant.version):
            if opts['replay']:
                if not replay(opts['replay']):
                    raise CommandError('Dead-lettered event not found in this school.')
                result = {'replayed': str(opts['replay'])}
            elif opts['dead_letters']:
                result = list(OutboxEvent.objects.filter(tenant_id=tenant.pk, dead_lettered__isnull=False)
                              .order_by('-dead_lettered').values('id','event_type','attempts','dead_lettered','error')[:100])
            else:
                result = health()
        self.stdout.write(json.dumps(result, default=str))
