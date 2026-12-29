"""A bounded, tenant-aware polling worker. No owner or platform credentials."""
import time
from collections import Counter
from django.core.exceptions import PermissionDenied
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections
from events.outbox import process_one
from registry.models import Tenant
from tenancy.context import worker_scope
from tenancy.errors import BoundaryError


class Command(BaseCommand):
    help = 'Process local transactional outbox events with fair per-tenant batches.'

    def add_arguments(self, parser):
        parser.add_argument('--once', action='store_true')
        parser.add_argument('--batch', type=int, default=20)
        parser.add_argument('--interval', type=float, default=2)

    def handle(self, *args, **opts):
        if not 1 <= opts['batch'] <= 100 or not 0.1 <= opts['interval'] <= 60:
            raise CommandError('Batch must be 1–100; interval must be 0.1–60 seconds.')
        while True:
            close_old_connections()
            result = Counter()
            placements = Tenant.objects.filter(state='active').order_by('id').values_list('id', 'version')
            for tenant_id, version in list(placements):
                for _ in range(opts['batch']):
                    try:
                        with worker_scope(tenant_id, version):
                            status = process_one()
                    except (BoundaryError, PermissionDenied):
                        result['placement_skipped'] += 1
                        break
                    result[status] += 1
                    if status == 'idle':
                        break
            if opts['once'] or any(result[k] for k in ('processed', 'retry', 'dead_lettered', 'placement_skipped')):
                self.stdout.write(str(dict(result)))
            if opts['once']:
                return
            time.sleep(opts['interval'])
