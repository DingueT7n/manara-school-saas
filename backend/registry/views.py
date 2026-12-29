from rest_framework.response import Response
from identity.access import require
from tenancy.views import SchoolAPIView
from identity.machine import MachineReadView, MachineIdentity
from .governance import current_subscription, flags


class SubscriptionView(SchoolAPIView):
    def get(self, request, **kwargs):
        return Response(current_subscription())


class FeatureFlagsView(MachineReadView):
    machine_scope = "feature_flags:read"
    def get(self, request, **kwargs):
        if not isinstance(request.auth, MachineIdentity):
            require(request.user, 'feature_flags:read')
        return Response(flags())


from rest_framework import serializers
from . import quotas


class QuotasView(MachineReadView):
    machine_scope = "tenant:metering:read"
    def get(self, request, metric=None, **kwargs):
        result = quotas.snapshots(metric)['quotas']
        return Response(result[0] if metric is not None else result)


class MeteringView(MachineReadView):
    machine_scope = "tenant:metering:read"
    def get(self, request, metric=None, **kwargs):
        if metric is None:
            return Response(quotas.summary())
        raw = request.query_params.get('windowSeconds')
        window = None if raw is None else serializers.IntegerField(min_value=1, max_value=2147483647).run_validation(raw)
        metric = quotas.key(metric)
        return Response({'metricKey': metric, 'currentUsage': quotas.usage(metric, window), 'windowSeconds': window})


class EntitlementsView(MachineReadView):
    machine_scope = "tenant:metering:read"
    def get(self, request, **kwargs):
        return Response(quotas.snapshots())


from identity.views import Protected
from school.models import Configuration
from .alert_rules import DEFAULT_ALERTS, validate_alerts
from rest_framework.exceptions import ValidationError


class QuotaAlertsView(Protected):
    def alert_settings(self, request, **kwargs):
        require(request.user, 'tenant:settings:manage' if request.method == 'PUT' else 'tenant:settings:read')
        if request.method == 'PUT':
            try:
                values = validate_alerts(request.data)
            except ValueError as exc:
                raise ValidationError(str(exc)) from exc
            row = Configuration.objects.select_for_update().get()
            row.quota_alerts = values
            if not values['enabled']:
                row.quota_alert_state = {}
            row.save(update_fields=['quota_alerts', 'quota_alert_state'])
        else:
            row = Configuration.objects.get()
        return Response(DEFAULT_ALERTS | row.quota_alerts)
