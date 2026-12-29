import time
from collections import Counter
from django.core.exceptions import PermissionDenied
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections
from registry.models import Tenant
from tenancy.context import worker_scope
from tenancy.errors import BoundaryError
from events.webhooks import claim_one, dispatch, finish, cipher


class Command(BaseCommand):
    help = 'Claim and dispatch tenant webhooks outside database transactions.'

    def add_arguments(self, parser):
        parser.add_argument('--once', action='store_true')
        parser.add_argument('--batch', type=int, default=10)
        parser.add_argument('--interval', type=float, default=2)

    def handle(self, *args, **opts):
        from django.conf import settings
        if not settings.SCHOOL_WEBHOOK_HOSTS:
            raise CommandError('No webhook destinations configured.')
        try:
            cipher()
        except ValueError as exc:
            raise CommandError(str(exc)) from exc
        if not 1 <= opts['batch'] <= 100 or not 0.1 <= opts['interval'] <= 60:
            raise CommandError('Invalid batch or interval.')
        while True:
            close_old_connections()
            counts = Counter()
            for id, version in list(Tenant.objects.filter(state='active').order_by('id').values_list('id','version')):
                for _ in range(opts['batch']):
                    try:
                        with worker_scope(id, version):
                            claim = claim_one()
                        if claim is None:
                            break
                        if claim == 'dead_lettered':
                            counts[claim] += 1
                            continue
                        status, error = dispatch(claim)
                        with worker_scope(id, version):
                            counts[finish(claim, status, error)] += 1
                    except (BoundaryError, PermissionDenied):
                        counts['placement_skipped'] += 1
                        break
            if counts or opts['once']:
                self.stdout.write(str(dict(counts)))
            if opts['once']:
                return
            time.sleep(opts['interval'])
