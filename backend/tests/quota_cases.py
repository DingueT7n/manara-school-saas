"""Maintenance fixtures installed only after the pre-Phase-7 replay."""
from datetime import timedelta
from django.utils import timezone
from registry.models import Tenant, PlanQuota, SubscriptionPlan, TenantQuotaOverride
from registry.quota_rules import API_REQUESTS, USERS
from tenancy.context import worker_scope
from school.models import Account


def seed():
    alpha, beta = [Tenant.objects.get(slug=s) for s in ('alpha', 'beta')]
    premium = SubscriptionPlan.objects.get(code='PREMIUM')
    PlanQuota.objects.update_or_create(plan=premium, metric_key='quota:test_events', defaults={'limit': 5, 'window_seconds': 3600})
    PlanQuota.objects.update_or_create(plan=premium, metric_key='quota:concurrent_events', defaults={'limit': 1})
    TenantQuotaOverride.objects.update_or_create(tenant=alpha, metric_key='quota:test_events', defaults={'override_limit': 2})
    TenantQuotaOverride.objects.update_or_create(tenant=alpha, metric_key='quota:expired', defaults={'override_limit': 0, 'expires': timezone.now()-timedelta(days=1)})
    TenantQuotaOverride.objects.update_or_create(tenant=beta, metric_key=API_REQUESTS, defaults={'override_limit': 0})
    with worker_scope(alpha.pk, alpha.version):
        count = Account.objects.count()
    TenantQuotaOverride.objects.update_or_create(tenant=alpha, metric_key=USERS, defaults={'override_limit': count+1})
