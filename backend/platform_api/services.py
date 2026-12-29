"""Control-plane invariants. All callers must authorize before invoking writes."""
import hashlib
import json
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError
from registry.models import (PlatformAudit, SubscriptionPlan, Tenant, TenantSubscription,
                             TenantLifecycleEvent, TenantFeatureFlag)


class Conflict(APIException):
    status_code = 409
    default_code = 'conflict'
    default_detail = 'The resource changed or conflicts with an existing record.'


def audit(actor, action, resource, tenant=None, **details):
    PlatformAudit.objects.create(actor_email=actor.email, action=action, resource=str(resource),
                                 tenant_id=tenant, details=details)


def plan_data(plan):
    return {'id': plan.pk, 'code': plan.code, 'name': plan.name, 'monthlyPrice': plan.monthly_price,
            'maxUsers': plan.max_users, 'allowIsolatedDb': plan.allow_isolated_db,
            'requestsPerMinute': plan.requests_per_minute, 'burstRequests': plan.burst_requests,
            'jobRetryLimit': plan.job_retry_limit, 'createdUtc': plan.created, 'updatedUtc': plan.updated}


def subscription_data(sub):
    now = timezone.now()
    return {'id': sub.pk, 'tenantId': sub.tenant_id, 'planId': sub.plan_id, 'startedAt': sub.started_at,
            'endsAt': sub.ends_at, 'isActive': sub.started_at <= now and (sub.ends_at is None or sub.ends_at > now),
            'createdUtc': sub.created, 'updatedUtc': sub.updated, 'plan': plan_data(sub.plan)}


def flag_data(flag):
    return {'featureKey': flag.feature_key, 'isEnabled': flag.is_enabled, 'updatedUtc': flag.updated}


STATUS = {'active': 'Active', 'suspended': 'Suspended', 'provisioning': 'Provisioning', 'locked': 'Locked', 'archived': 'SoftDeleted'}


def tenant_data(tenant):
    return {'id': str(tenant.pk), 'identifier': tenant.slug, 'name': tenant.name or tenant.slug,
            'status': STATUS[tenant.state], 'isIsolated': tenant.mode == 'dedicated', 'region': None,
            'createdAt': tenant.created_at.isoformat(), 'updatedAtUtc': tenant.updated_at.isoformat()}


@transaction.atomic
def write_plan(actor, data, pk=None):
    code = data['code'].strip().upper()
    if len(code) > 32:
        raise ValidationError({'code': 'Normalized plan code exceeds 32 characters.'})
    plan = get_object_or_404(SubscriptionPlan.objects.select_for_update(), pk=pk) if pk else SubscriptionPlan()
    if SubscriptionPlan.objects.filter(code=code).exclude(pk=plan.pk).exists():
        raise Conflict('Plan code already exists.')
    plan.code, plan.name, plan.monthly_price = code, data['name'], data['monthlyPrice']
    plan.max_users, plan.allow_isolated_db = data['maxUsers'], data['allowIsolatedDb']
    plan.requests_per_minute, plan.burst_requests = data['requestsPerMinute'], data['burstRequests']
    plan.job_retry_limit = data['jobRetryLimit']
    plan.save()
    audit(actor, 'platform.plan.update' if pk else 'platform.plan.create', plan.pk)
    return plan


@transaction.atomic
def create_subscription(actor, data):
    # Use the same tenant-row lock as the Phase 6a owner-only replacement service.
    tenant = get_object_or_404(Tenant.objects.select_for_update(), pk=data['tenantId'])
    plan = get_object_or_404(SubscriptionPlan, pk=data['planId'])
    now = timezone.now()
    # Scheduled/backdated changes require a separate migration of the legacy reservation semantics.
    if data['startedAt'] is not None:
        raise ValidationError({'startedAt': 'Only immediate activation is supported; omit startedAt.'})
    end = data['endsAt']
    if end is not None and end <= now:
        raise ValidationError({'endsAt': 'End must be after activation.'})
    if TenantSubscription.objects.filter(tenant=tenant, started_at__gte=now).exists():
        raise Conflict('Future reservations must be reconciled first.')
    TenantSubscription.objects.filter(tenant=tenant).filter(Q(ends_at__isnull=True) | Q(ends_at__gt=now)).update(ends_at=now, updated=now)
    sub = TenantSubscription.objects.create(tenant=tenant, plan=plan, started_at=now, ends_at=end)
    audit(actor, 'platform.subscription.create', sub.pk, tenant.pk, planId=str(plan.pk))
    return sub


def locked_subscription(pk):
    initial = get_object_or_404(TenantSubscription, pk=pk)
    tenant = get_object_or_404(Tenant.objects.select_for_update(), pk=initial.tenant_id)
    sub = get_object_or_404(TenantSubscription.objects.select_for_update(), pk=pk)
    return tenant, sub


@transaction.atomic
def update_subscription(actor, pk, data):
    tenant, sub = locked_subscription(pk)
    plan = get_object_or_404(SubscriptionPlan, pk=data['planId'])
    end = data['endsAt']
    if end is not None and end <= sub.started_at:
        raise ValidationError({'endsAt': 'End must be after subscription start.'})
    overlap = TenantSubscription.objects.filter(tenant=tenant).exclude(pk=pk).filter(Q(ends_at__isnull=True) | Q(ends_at__gt=sub.started_at))
    if end is not None:
        overlap = overlap.filter(started_at__lt=end)
    if overlap.exists():
        raise Conflict('Subscription dates overlap another subscription.')
    sub.plan, sub.ends_at = plan, end
    sub.save(update_fields=['plan', 'ends_at', 'updated'])
    audit(actor, 'platform.subscription.update', sub.pk, tenant.pk, planId=str(plan.pk))
    return sub


TRANSITIONS = {'active': {'suspend': 'suspended', 'lock': 'locked', 'archive': 'archived'},
               'suspended': {'unsuspend': 'active', 'activate': 'active', 'lock': 'locked', 'archive': 'archived'},
               'locked': {'unlock': 'active', 'activate': 'active', 'archive': 'archived'},
               'archived': {'restore': 'active'}}


@transaction.atomic
def transition(actor, tenant_id, action, data):
    tenant = get_object_or_404(Tenant.objects.select_for_update(), pk=tenant_id)
    request_hash = hashlib.sha256(json.dumps({'actor': str(actor.pk), 'action': action, 'reason': data['reason'],
        'expected': data['expectedUpdatedUtc'].isoformat(), 'recreate': data['recreateDatabaseIfMissing']}, sort_keys=True).encode()).hexdigest()
    old = TenantLifecycleEvent.objects.filter(tenant=tenant, idempotency_key=data['idempotencyKey']).first()
    if old:
        if old.request_hash != request_hash:
            raise Conflict('Idempotency key was already used for a different request.')
        return old.result
    if tenant.updated_at != data['expectedUpdatedUtc']:
        raise Conflict('Tenant changed; reload its current version.')
    target = TRANSITIONS.get(tenant.state, {}).get(action)
    if not target or tenant.step != 'verified' or data['recreateDatabaseIfMissing']:
        raise Conflict('Transition is not available for this provisioning state.')
    previous = tenant.state
    tenant.state, tenant.version, tenant.updated_at = target, tenant.version + 1, timezone.now()
    tenant.save(update_fields=['state', 'version', 'updated_at'])
    result = tenant_data(tenant)
    TenantLifecycleEvent.objects.create(tenant=tenant, from_state=previous, to_state=target, reason=data['reason'], actor_email=actor.email,
        idempotency_key=data['idempotencyKey'], request_hash=request_hash, result=result)
    audit(actor, 'platform.tenant.' + action, tenant.pk, tenant.pk, reason=data['reason'], previous=previous, target=target)
    return result


def event_data(row):
    return {'id': row.pk, 'fromStatus': STATUS[row.from_state], 'toStatus': STATUS[row.to_state],
            'reason': row.reason, 'actorEmail': row.actor_email, 'occurredUtc': row.occurred}
