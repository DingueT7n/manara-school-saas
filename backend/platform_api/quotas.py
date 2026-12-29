"""Platform-only quota configuration; no access to tenant metering rows."""
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers as s
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from registry.models import PlanQuota, SubscriptionPlan, Tenant, TenantQuotaOverride
from registry.quota_rules import USERS, metric_key
from . import auth, services
from .views import Base, validated


def clean_key(value):
    try:
        return metric_key(value)
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc


class PlanInput(s.Serializer):
    metricKey = s.CharField(max_length=128)
    limit = s.IntegerField(min_value=-1, max_value=2**63-1)
    windowSeconds = s.IntegerField(min_value=1, max_value=2147483647, required=False, allow_null=True, default=None)
    description = s.CharField(max_length=500, allow_blank=True, allow_null=True, default='')

    def validate(self, data):
        data['metricKey'] = clean_key(data['metricKey'])
        if data['metricKey'] == USERS and data['windowSeconds'] is not None:
            raise ValidationError('The account count is a gauge and cannot have a rolling window.')
        return data


class OverrideInput(s.Serializer):
    metricKey = s.CharField(max_length=128)
    overrideLimit = s.IntegerField(min_value=-1, max_value=2**63-1)
    reason = s.CharField(max_length=500, allow_blank=True, allow_null=True, default='')
    expiresUtc = s.DateTimeField(required=False, allow_null=True, default=None)

    def validate_metricKey(self, value):
        return clean_key(value)

    def validate_expiresUtc(self, value):
        if value is not None and value <= timezone.now():
            raise ValidationError('Expiration must be in the future.')
        return value


def plan_data(row):
    return {'planId': row.plan_id, 'metricKey': row.metric_key, 'limit': row.limit,
            'windowSeconds': row.window_seconds, 'description': row.description or None,
            'createdUtc': row.created, 'updatedUtc': row.updated}


def override_data(row):
    return {'tenantId': row.tenant_id, 'metricKey': row.metric_key, 'overrideLimit': row.override_limit,
            'reason': row.reason or None, 'expiresUtc': row.expires, 'createdUtc': row.created, 'updatedUtc': row.updated}


class Plans(Base):
    def get(self, request, plan_id):
        auth.require(request)
        get_object_or_404(SubscriptionPlan, pk=plan_id)
        return Response([plan_data(row) for row in PlanQuota.objects.filter(plan_id=plan_id).order_by('metric_key')])

    @transaction.atomic
    def post(self, request, plan_id):
        auth.require(request, sensitive=True)
        plan = get_object_or_404(SubscriptionPlan.objects.select_for_update(), pk=plan_id)
        data = validated(PlanInput, request.data)
        row, _ = PlanQuota.objects.update_or_create(plan=plan, metric_key=data['metricKey'], defaults={
            'limit': data['limit'], 'window_seconds': data['windowSeconds'], 'description': data['description'] or ''})
        services.audit(request.user, 'platform.quota.plan.upsert', plan_id, metricKey=row.metric_key, limit=row.limit)
        return Response(plan_data(row))

    @transaction.atomic
    def delete(self, request, plan_id, metric):
        auth.require(request, sensitive=True)
        get_object_or_404(SubscriptionPlan.objects.select_for_update(), pk=plan_id)
        row = get_object_or_404(PlanQuota, plan_id=plan_id, metric_key=clean_key(metric))
        row.delete()
        services.audit(request.user, 'platform.quota.plan.delete', plan_id, metricKey=row.metric_key)
        return Response(status=204)


class Overrides(Base):
    def get(self, request, tenant_id):
        auth.require(request)
        get_object_or_404(Tenant, pk=tenant_id)
        return Response([override_data(row) for row in TenantQuotaOverride.objects.filter(tenant_id=tenant_id).order_by('metric_key')])

    @transaction.atomic
    def post(self, request, tenant_id):
        auth.require(request, sensitive=True)
        # A SELECT FOR UPDATE on Tenant is permitted by the lifecycle column grants.
        tenant = get_object_or_404(Tenant.objects.select_for_update(), pk=tenant_id)
        data = validated(OverrideInput, request.data)
        row, _ = TenantQuotaOverride.objects.update_or_create(tenant=tenant, metric_key=data['metricKey'], defaults={
            'override_limit': data['overrideLimit'], 'reason': data['reason'] or '', 'expires': data['expiresUtc']})
        services.audit(request.user, 'platform.quota.override.upsert', tenant_id, tenant=tenant_id, metricKey=row.metric_key, limit=row.override_limit)
        return Response(override_data(row))

    @transaction.atomic
    def delete(self, request, tenant_id, metric):
        auth.require(request, sensitive=True)
        get_object_or_404(Tenant.objects.select_for_update(), pk=tenant_id)
        row = get_object_or_404(TenantQuotaOverride, tenant_id=tenant_id, metric_key=clean_key(metric))
        row.delete()
        services.audit(request.user, 'platform.quota.override.delete', tenant_id, tenant=tenant_id, metricKey=row.metric_key)
        return Response(status=204)
