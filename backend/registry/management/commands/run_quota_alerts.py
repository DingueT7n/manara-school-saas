"""Periodic tenant quota observation. No external I/O or privileged DB role."""
import json
import time
from collections import Counter
from django.core.exceptions import PermissionDenied
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections
from events.quota_alerts import scan
from registry.models import Tenant
from tenancy.context import worker_scope
from tenancy.errors import BoundaryError


class Command(BaseCommand):
    help = 'Observe active tenant quotas and queue threshold notifications.'

    def add_arguments(self, parser):
        parser.add_argument('--once', action='store_true')
        parser.add_argument('--interval', type=int, default=60)

    def handle(self, *args, **opts):
        if not 10 <= opts['interval'] <= 3600:
            raise CommandError('Interval must be 10–3600 seconds.')
        while True:
            close_old_connections()
            counts = Counter()
            for tenant_id, version in list(Tenant.objects.filter(state='active').order_by('id').values_list('id', 'version')):
                try:
                    with worker_scope(tenant_id, version):
                        result = scan()
                    counts.update(result)
                    counts['tenants'] += 1
                except (BoundaryError, PermissionDenied):
                    counts['placement_skipped'] += 1
            self.stdout.write(json.dumps({'worker': 'quota_alerts', **counts}, sort_keys=True))
            if opts['once']:
                return
            time.sleep(opts['interval'])
