"""Owner-only governance writes and tenant-filtered read projections.

The web process has SELECT only on these control-plane tables. This is not a
platform-admin authentication service; mutations require maintenance credentials.
"""
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from .models import SubscriptionPlan, Tenant, TenantFeatureFlag, TenantSubscription
from tenancy.router import bound


def require_operator():
    if not any(alias.startswith('ddl_') for alias in settings.DATABASES):
        raise ValidationError('Use the separately credentialed maintenance settings.')


def feature_key(value):
    key = value.strip().lower()
    if not key or len(key) > 128:
        raise ValidationError('Feature key must contain 1–128 characters.')
    return key


@transaction.atomic(using='default')
def save_plan(code, name, price, max_users, isolated=False, rpm=600, burst=0, retries=10):
    require_operator()
    code, name = code.strip().upper(), name.strip()
    if not code or len(code) > 32 or not name or len(name) > 128:
        raise ValidationError('Plan code and name are required (32/128 characters maximum).')
    plan = SubscriptionPlan.objects.filter(code=code).first() or SubscriptionPlan(code=code)
    plan.name, plan.monthly_price, plan.max_users = name, price, max_users
    plan.allow_isolated_db, plan.requests_per_minute = isolated, max(1, rpm)
    plan.burst_requests, plan.job_retry_limit = burst, max(0, retries)
    plan.full_clean()
    plan.save()
    return plan


@transaction.atomic(using='default')
def replace_subscription(slug, code, ends_at=None):
    """Activate immediately, replacing the current plan; serialize per school."""
    require_operator()
    tenant = Tenant.objects.select_for_update().get(slug=slug)
    plan = SubscriptionPlan.objects.get(code=code.strip().upper())
    now = timezone.now()
    if ends_at is not None and (timezone.is_naive(ends_at) or ends_at <= now):
        raise ValidationError('End must be a timezone-aware future datetime.')
    # Reject future reservations rather than corrupting their date ranges.
    if TenantSubscription.objects.filter(tenant=tenant, started_at__gte=now).exists():
        raise ValidationError('Future reservations must be reconciled first.')
    TenantSubscription.objects.filter(tenant=tenant).filter(
        Q(ends_at__isnull=True) | Q(ends_at__gt=now)
    ).update(ends_at=now, updated=now)
    return TenantSubscription.objects.create(tenant=tenant, plan=plan, started_at=now, ends_at=ends_at)


@transaction.atomic(using='default')
def set_flag(slug, key, enabled):
    require_operator()
    tenant = Tenant.objects.select_for_update().get(slug=slug)
    key = feature_key(key)
    if enabled is None:
        TenantFeatureFlag.objects.filter(tenant=tenant, feature_key=key).delete()
        return None
    if not isinstance(enabled, bool):
        raise ValidationError('Flag value must be boolean.')
    return TenantFeatureFlag.objects.update_or_create(tenant=tenant, feature_key=key, defaults={'is_enabled': enabled})[0]


def current_subscription():
    now = timezone.now()
    sub = TenantSubscription.objects.filter(tenant_id=bound().id, started_at__lte=now).filter(
        Q(ends_at__isnull=True) | Q(ends_at__gt=now)
    ).select_related('plan').order_by('-started_at', '-id').first()
    return {
        'active': sub is not None,
        'subscriptionId': sub.id if sub else None,
        'planId': sub.plan_id if sub else None,
        'planCode': sub.plan.code if sub else None,
        'planName': sub.plan.name if sub else None,
        'startedAt': sub.started_at if sub else None,
        'endsAt': sub.ends_at if sub else None,
        'createdUtc': sub.created if sub else None,
        'updatedUtc': sub.updated if sub else None,
    }


def flags():
    return [{'featureKey': row.feature_key, 'isEnabled': row.is_enabled} for row in
            TenantFeatureFlag.objects.filter(tenant_id=bound().id).order_by('feature_key')]
