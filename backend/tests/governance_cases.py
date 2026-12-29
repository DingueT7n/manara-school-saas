"""Owner-side fixture and checks, called by verify.py in maintenance mode."""
from decimal import Decimal
from datetime import timedelta
from django.core.exceptions import ValidationError
from django.utils import timezone
from registry.governance import save_plan, replace_subscription, set_flag
from registry.models import TenantSubscription


def seed():
    basic = save_plan(' basic ', ' Basic ', Decimal('10.00'), 50, rpm=0, retries=-1)
    assert (basic.code, basic.name, basic.requests_per_minute, basic.job_retry_limit) == ('BASIC', 'Basic', 1, 0)
    basic = save_plan('BASIC', 'Basic', Decimal('10.00'), 50, rpm=600)
    premium = save_plan('PREMIUM', 'Premium', Decimal('25.00'), 250, isolated=True)
    assert save_plan('premium', 'Premium', Decimal('25.00'), 250, isolated=True).id == premium.id
    old = replace_subscription('alpha', 'basic')
    current = replace_subscription('alpha', 'premium')
    old.refresh_from_db()
    assert old.ends_at == current.started_at
    try:
        replace_subscription('alpha', 'basic', timezone.now() - timedelta(days=1))
    except ValidationError:
        pass
    else:
        raise AssertionError('Invalid end date was accepted')
    assert TenantSubscription.objects.get(pk=current.id).ends_at is None
    replace_subscription('beta', 'basic')
    set_flag('alpha', ' REPORTS ', True)
    set_flag('alpha', 'reports', True)
    set_flag('beta', 'reports', False)
    set_flag('alpha', 'temporary', True)
    set_flag('alpha', 'temporary', None)
