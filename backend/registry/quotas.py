"""Tenant-bound governance and committed, idempotent usage accounting."""
from contextlib import contextmanager
from datetime import timedelta
from uuid import uuid4
from django.db import connections, transaction
from django.db.models import Q, Sum
from django.utils import timezone
from rest_framework.exceptions import APIException, PermissionDenied, Throttled, ValidationError
from tenancy.router import bound
from .models import PlanQuota, TenantQuotaOverride, TenantSubscription, TenantFeatureFlag, MeteringEvent, RateBucket
from .quota_rules import API_REQUESTS, USERS, Limit, resolve_limit, refill, metric_key


class QuotaExceeded(APIException):
    status_code = 429
    default_code = 'quota_exceeded'
    default_detail = 'The tenant quota has been reached.'


def key(value):
    try:
        return metric_key(value)
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc


def entitlements(now=None):
    now = now or timezone.now()
    tenant = bound()
    sub = TenantSubscription.objects.filter(tenant_id=tenant.pk, started_at__lte=now).filter(
        Q(ends_at__isnull=True) | Q(ends_at__gt=now)).select_related('plan').order_by('-started_at', '-id').first()
    plan = sub.plan if sub else None
    rpm = max(1, plan.requests_per_minute) if plan else 120
    return {'tenantId': tenant.pk, 'planCode': plan.code if plan else 'FREE',
            'requestsPerMinute': rpm, 'burstRequests': max(rpm, plan.burst_requests) if plan else 120,
            'jobRetryLimit': max(0, plan.job_retry_limit) if plan else 5,
            'allowIsolatedDb': bool(plan and plan.allow_isolated_db),
            'maxUsers': plan.max_users if plan else -1,
            'featureFlags': dict(TenantFeatureFlag.objects.filter(tenant_id=tenant.pk).values_list('feature_key', 'is_enabled')),
            'planId': plan.pk if plan else None}


def require_feature(feature):
    if not entitlements()['featureFlags'].get(key(feature), False):
        raise PermissionDenied('Feature is not enabled for this school.')


def effective_limits(snapshot, now):
    limits = {USERS: Limit(snapshot['maxUsers'])}
    if snapshot['planId']:
        limits.update({row.metric_key: Limit(row.limit, row.window_seconds) for row in PlanQuota.objects.filter(plan_id=snapshot['planId'])})
    overrides = TenantQuotaOverride.objects.filter(tenant_id=bound().pk).filter(Q(expires__isnull=True) | Q(expires__gt=now))
    for row in overrides:
        limits[row.metric_key] = resolve_limit(limits.get(row.metric_key, Limit()), row.override_limit)
    return limits


@contextmanager
def meter_scope(write=False):
    """Independent control transaction; never leak RLS context to a pooled connection."""
    tenant = bound()
    if connections['default'].in_atomic_block:
        raise RuntimeError('Metering requires its own control transaction.')
    with transaction.atomic(using='default', durable=True):
        with connections['default'].cursor() as cur:
            cur.execute("SELECT set_config('school.metering_tenant', %s, true)", [str(tenant.pk)])
            if write:
                cur.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))', ['metering:' + str(tenant.pk)])
        yield tenant


def _usage(metric, now, window=None):
    if metric == USERS:
        from school.models import Account
        return Account.objects.filter(tenant_id=bound().pk).count()
    rows = MeteringEvent.objects.filter(tenant_id=bound().pk, metric_key=metric, occurred__lte=now)
    if window is not None:
        rows = rows.filter(occurred__gt=now-timedelta(seconds=window))
    return rows.aggregate(total=Sum('quantity'))['total'] or 0


def usage(metric, window=None):
    with meter_scope():
        return _usage(key(metric), timezone.now(), window)


def summary():
    with meter_scope():
        now = timezone.now()
        since = now - timedelta(days=30)
        rows = MeteringEvent.objects.filter(tenant_id=bound().pk, occurred__gt=since, occurred__lte=now).values('metric_key').annotate(total=Sum('quantity')).order_by('metric_key')
        return {'sinceUtc': since, 'metrics': [{'metricKey': row['metric_key'], 'usage': row['total']} for row in rows]}


def snapshots(metric=None):
    with meter_scope():
        now = timezone.now()
        snapshot = entitlements(now)
        limits = effective_limits(snapshot, now)
        if metric is not None:
            metric = key(metric)
            limits = {metric: limits.get(metric, Limit())}
        rows = []
        for name, limit in sorted(limits.items()):
            used = _usage(name, now, limit.window)
            rows.append({'metricKey': name, 'currentUsage': used, 'limit': limit.value,
                         'exceeded': limit.exceeded(used), 'isOverridden': limit.overridden})
        return {**snapshot, 'quotas': rows}


def _append(metric, quantity, event_key, now, limits):
    query = MeteringEvent.objects.filter(tenant_id=bound().pk, metric_key=metric, idempotency_key=event_key)
    old = query.first()
    if old:
        if old.quantity != quantity:
            raise ValidationError('Idempotency key was reused with a different quantity.')
        return False
    limit = limits.get(metric, Limit())
    if limit.value >= 0 and limit.exceeded(_usage(metric, now, limit.window), quantity):
        raise QuotaExceeded()
    MeteringEvent.objects.create(tenant_id=bound().pk, metric_key=metric, quantity=quantity, idempotency_key=event_key, occurred=now)
    return True


def consume(metric, quantity, event_key):
    """Trusted server-side operation; no client-supplied metering endpoint."""
    metric = key(metric)
    if metric in (USERS, API_REQUESTS) or type(quantity) is not int or not 1 <= quantity <= 2**63-1 or not isinstance(event_key, str) or not 1 <= len(event_key) <= 128:
        raise ValidationError('Invalid metering event.')
    with meter_scope(write=True):
        now = timezone.now()
        return _append(metric, quantity, event_key, now, effective_limits(entitlements(now), now))


def admit_request():
    with meter_scope(write=True) as tenant:
        now = timezone.now()
        snapshot = entitlements(now)
        minute = int(now.timestamp()) // 60
        rpm, capacity = snapshot['requestsPerMinute'], snapshot['burstRequests']
        bucket, _ = RateBucket.objects.get_or_create(tenant_id=tenant.pk, defaults={'tokens': capacity, 'minute': minute})
        tokens = refill(bucket.tokens, bucket.minute, minute, rpm, capacity)
        if tokens < 1:
            raise Throttled(wait=60 - int(now.timestamp()) % 60)
        _append(API_REQUESTS, 1, uuid4().hex, now, effective_limits(snapshot, now))
        bucket.tokens, bucket.minute = tokens - 1, max(minute, bucket.minute)
        bucket.save(update_fields=['tokens', 'minute'])


def guard_account_creation():
    """Same school transaction as account insert; concurrent creators serialize."""
    tenant = bound()
    if not connections[tenant.node].in_atomic_block:
        raise RuntimeError('Account quota requires a school transaction.')
    with connections[tenant.node].cursor() as cur:
        cur.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))', ['account-quota:' + str(tenant.pk)])
    now = timezone.now()
    limit = effective_limits(entitlements(now), now)[USERS]
    if limit.value >= 0 and limit.exceeded(_usage(USERS, now)):
        raise QuotaExceeded()
