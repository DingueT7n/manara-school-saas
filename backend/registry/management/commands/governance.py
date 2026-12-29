from decimal import Decimal
from django.core.exceptions import ValidationError, ObjectDoesNotExist
from django.core.management.base import BaseCommand, CommandError
from django.utils.dateparse import parse_datetime
from registry.governance import save_plan, replace_subscription, set_flag


class Command(BaseCommand):
    help = 'Manage subscription plans, immediate subscriptions and feature flags as a trusted operator.'

    def add_arguments(self, parser):
        commands = parser.add_subparsers(dest='operation', required=True)
        plan = commands.add_parser('plan')
        plan.add_argument('code')
        plan.add_argument('name')
        plan.add_argument('--price', type=Decimal, required=True)
        plan.add_argument('--max-users', type=int, required=True)
        plan.add_argument('--isolated', action='store_true')
        plan.add_argument('--rpm', type=int, default=600)
        plan.add_argument('--burst', type=int, default=0)
        plan.add_argument('--retries', type=int, default=10)
        sub = commands.add_parser('subscribe')
        sub.add_argument('slug')
        sub.add_argument('code')
        sub.add_argument('--ends-at')
        flag = commands.add_parser('flag')
        flag.add_argument('slug')
        flag.add_argument('key')
        flag.add_argument('value', choices=['on', 'off', 'delete'])

    def handle(self, operation, **o):
        try:
            if operation == 'plan':
                result = save_plan(o['code'], o['name'], o['price'], o['max_users'], o['isolated'], o['rpm'], o['burst'], o['retries'])
            elif operation == 'subscribe':
                end = parse_datetime(o['ends_at']) if o['ends_at'] else None
                if o['ends_at'] and end is None:
                    raise ValidationError('Invalid ISO-8601 datetime.')
                result = replace_subscription(o['slug'], o['code'], end)
            else:
                result = set_flag(o['slug'], o['key'], {'on': True, 'off': False, 'delete': None}[o['value']])
        except (ValidationError, ObjectDoesNotExist, ValueError) as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(str(result.pk) if result else 'deleted')
