from django.contrib.auth.hashers import make_password
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.db.models.deletion import ProtectedError
from django.shortcuts import get_object_or_404
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import ValidationError
from registry.models import (PlatformAccount, PlatformAudit, PlatformRole, PlatformSession,
    SubscriptionPlan, Tenant, TenantFeatureFlag, TenantLifecycleEvent, TenantSubscription)
from . import serializers as s, services as svc, auth
from .access import ADMIN, BUILT_INS, PERMISSIONS


def validated(cls, data):
    serializer = cls(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


class Base(APIView):
    def handle_exception(self, exc):
        if isinstance(exc, IntegrityError):
            exc = svc.Conflict()
        return super().handle_exception(exc)


class Anonymous(Base):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get_authenticate_header(self, request):
        return "Bearer"

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        auth.reject_tenant(request)
        auth.rate_limit('ip:' + request.META.get('REMOTE_ADDR', 'unknown'), 60)


class Login(Anonymous):
    def post(self, request):
        data = validated(s.Login, request.data)
        email = data['email'].strip().lower()
        auth.rate_limit('email:' + email, 10)
        return Response(auth.login(email, data['password']))


class Refresh(Anonymous):
    def post(self, request):
        data = validated(s.Refresh, request.data)
        return Response(auth.refresh(data['refreshToken'], data['expiredAccessToken']))


class Logout(Base):
    def post(self, request):
        PlatformSession.objects.filter(pk=request.auth.pk).update(revoked=True)
        return Response(status=204)


class Plans(Base):
    def get(self, request, pk=None):
        auth.require(request)
        if pk:
            return Response(svc.plan_data(get_object_or_404(SubscriptionPlan, pk=pk)))
        return Response([svc.plan_data(row) for row in SubscriptionPlan.objects.order_by('code')])

    def post(self, request):
        auth.require(request, sensitive=True)
        return Response(svc.plan_data(svc.write_plan(request.user, validated(s.PlanInput, request.data))), status=201)

    def put(self, request, pk):
        auth.require(request, sensitive=True)
        return Response(svc.plan_data(svc.write_plan(request.user, validated(s.PlanInput, request.data), pk)))

    @transaction.atomic
    def delete(self, request, pk):
        auth.require(request, sensitive=True)
        plan = get_object_or_404(SubscriptionPlan.objects.select_for_update(), pk=pk)
        try:
            plan.delete()
        except ProtectedError:
            raise svc.Conflict('A plan referenced by subscription history cannot be deleted.')
        svc.audit(request.user, 'platform.plan.delete', pk)
        return Response(status=204)


class Subscriptions(Base):
    def get(self, request, pk=None):
        auth.require(request)
        rows = TenantSubscription.objects.select_related('plan')
        if pk:
            return Response(svc.subscription_data(get_object_or_404(rows, pk=pk)))
        return Response([svc.subscription_data(row) for row in rows.order_by('-started_at', '-pk')])

    def post(self, request):
        auth.require(request, sensitive=True)
        return Response(svc.subscription_data(svc.create_subscription(request.user, validated(s.SubscriptionInput, request.data))), status=201)

    def put(self, request, pk):
        auth.require(request, sensitive=True)
        return Response(svc.subscription_data(svc.update_subscription(request.user, pk, validated(s.SubscriptionUpdate, request.data))))

    @transaction.atomic
    def delete(self, request, pk):
        auth.require(request, sensitive=True)
        tenant, sub = svc.locked_subscription(pk)
        svc.audit(request.user, 'platform.subscription.delete', pk, tenant.pk, planId=str(sub.plan_id),
                  startedAt=sub.started_at.isoformat(), endsAt=sub.ends_at.isoformat() if sub.ends_at else None)
        sub.delete()
        return Response(status=204)


class Flags(Base):
    def get(self, request, tenant_id):
        auth.require(request)
        tenant = get_object_or_404(Tenant, pk=tenant_id)
        return Response([svc.flag_data(row) for row in TenantFeatureFlag.objects.filter(tenant=tenant).order_by('feature_key')])

    @staticmethod
    def key(value):
        normalized = value.strip().lower()
        if not normalized or len(normalized) > 128:
            raise ValidationError('Invalid feature key.')
        return normalized

    @transaction.atomic
    def put(self, request, tenant_id, feature):
        auth.require(request, sensitive=True)
        tenant = get_object_or_404(Tenant.objects.select_for_update(), pk=tenant_id)
        key = self.key(feature)
        enabled = validated(s.FlagInput, request.data)['isEnabled']
        row, _ = TenantFeatureFlag.objects.update_or_create(tenant=tenant, feature_key=key, defaults={'is_enabled': enabled})
        svc.audit(request.user, 'platform.feature.upsert', key, tenant.pk, enabled=enabled)
        return Response(svc.flag_data(row))

    @transaction.atomic
    def delete(self, request, tenant_id, feature):
        auth.require(request, sensitive=True)
        tenant = get_object_or_404(Tenant.objects.select_for_update(), pk=tenant_id)
        key = self.key(feature)
        TenantFeatureFlag.objects.filter(tenant=tenant, feature_key=key).delete()
        svc.audit(request.user, 'platform.feature.delete', key, tenant.pk)
        return Response(status=204)


def page(rows, request, mapper):
    data = validated(s.Page, request.query_params)
    start = (data['page'] - 1) * data['pageSize']
    return {'items': [mapper(row) for row in rows[start:start+data['pageSize']]], 'total': rows.count(),
            'page': data['page'], 'pageSize': data['pageSize']}


class Tenants(Base):
    def get(self, request, tenant_id=None, paged=False):
        auth.require(request, 'platform:tenants:read')
        if tenant_id:
            return Response(svc.tenant_data(get_object_or_404(Tenant, pk=tenant_id)))
        rows = Tenant.objects.order_by('slug')
        if paged:
            search = validated(s.Page, request.query_params)['search']
            if search:
                rows = rows.filter(Q(slug__icontains=search) | Q(name__icontains=search))
            return Response(page(rows, request, svc.tenant_data))
        return Response({'items': [svc.tenant_data(row) for row in rows], 'total': rows.count()})


class TenantHealth(Base):
    def get(self, request, tenant_id):
        auth.require(request, 'platform:tenants:read')
        tenant = get_object_or_404(Tenant, pk=tenant_id)
        event = TenantLifecycleEvent.objects.filter(tenant=tenant).order_by('-occurred').first()
        verified = tenant.step == 'verified'
        active = tenant.state == 'active' and verified
        return Response({'tenantId': tenant.pk, 'identifier': tenant.slug, 'status': svc.STATUS[tenant.state],
                         'placement': tenant.mode, 'region': None, 'canLogin': active, 'canReadWrite': active,
                         'canRunJobs': active, 'provisioningComplete': verified, 'lastProvisioningError': None,
                         'lastAppliedMigration': None, 'updatedAtUtc': tenant.updated_at,
                         'lastLifecycleEventAtUtc': event.occurred if event else None,
                         'lastLifecycleReason': event.reason if event else None, 'databaseDroppedAtUtc': None})


class Lifecycle(Base):
    def get(self, request, tenant_id):
        auth.require(request, 'platform:tenants:read')
        tenant = get_object_or_404(Tenant, pk=tenant_id)
        return Response([svc.event_data(row) for row in TenantLifecycleEvent.objects.filter(tenant=tenant).order_by('-occurred')])

    def post(self, request, tenant_id, action):
        auth.require(request, sensitive=True)
        return Response(svc.transition(request.user, tenant_id, action, validated(s.LifecycleInput, request.data)))


class Catalog(Base):
    def get(self, request):
        auth.require(request)
        return Response({'permissions': PERMISSIONS, 'builtInRoles': BUILT_INS})


def role_data(role):
    return {'name': role.pk, 'permissions': role.permissions, 'isAdministrator': role.pk == ADMIN}


class Roles(Base):
    def get(self, request):
        auth.require(request)
        return Response([role_data(row) for row in PlatformRole.objects.order_by('name')])

    @transaction.atomic
    def post(self, request):
        auth.require(request, sensitive=True)
        data = validated(s.RoleInput, request.data)
        if PlatformRole.objects.filter(name__iexact=data['name']).exists():
            raise svc.Conflict('Role already exists.')
        role = PlatformRole.objects.create(name=data['name'], permissions=sorted(set(data['permissions'])))
        svc.audit(request.user, 'platform.access.role.create', role.pk)
        return Response(status=204)

    @transaction.atomic
    def put(self, request, name):
        auth.require(request, sensitive=True)
        if not name.startswith('Platform.'):
            raise ValidationError('Only delegated platform roles can be edited.')
        role = get_object_or_404(PlatformRole.objects.select_for_update(), pk=name)
        role.permissions = sorted(set(validated(s.RolePermissions, request.data)['permissions']))
        role.save(update_fields=['permissions'])
        svc.audit(request.user, 'platform.access.role.permissions.update', role.pk)
        return Response(status=204)


def staff_data(user):
    return {'id': user.pk, 'email': user.email, 'userName': user.full_name, 'roles': [user.role_id]}


class Staff(Base):
    def get(self, request, paged=False):
        auth.require(request)
        rows = PlatformAccount.objects.order_by('email')
        search = validated(s.Page, request.query_params)['search']
        if search:
            rows = rows.filter(Q(email__icontains=search) | Q(full_name__icontains=search))
        result = page(rows, request, staff_data)
        return Response(result if paged else result['items'])

    @transaction.atomic
    def post(self, request):
        auth.require(request, sensitive=True)
        data = validated(s.StaffInput, request.data)
        role = get_object_or_404(PlatformRole, pk=data['role'])
        email = data['email'].strip().lower()
        user = PlatformAccount.objects.create(email=email, full_name=data['fullName'], password_hash=make_password(data['password']), role=role)
        svc.audit(request.user, 'platform.access.user.create', user.pk)
        return Response(str(user.pk), status=201)

    @transaction.atomic
    def put(self, request, pk):
        auth.require(request, sensitive=True)
        role = get_object_or_404(PlatformRole, pk=validated(s.RoleAssignment, request.data)['role'])
        user = get_object_or_404(PlatformAccount.objects.select_for_update(), pk=pk)
        if not user.role_id.startswith('Platform.'):
            raise ValidationError('Administrator roles cannot be assigned or changed here.')
        user.role = role
        user.save(update_fields=['role'])
        PlatformSession.objects.filter(account=user).update(revoked=True)
        svc.audit(request.user, 'platform.access.user.role.assign', user.pk)
        return Response(status=204)


class Audit(Base):
    def get(self, request):
        auth.require(request, 'platform:operations:read')
        try:
            take = int(request.query_params.get('take', '100'))
            if not 1 <= take <= 100:
                raise ValueError()
        except ValueError:
            raise ValidationError('take must be between 1 and 100.')
        return Response([{'id': row.pk, 'tenantId': row.tenant_id, 'actorEmail': row.actor_email,
                          'action': row.action, 'resource': row.resource, 'succeeded': True,
                          'occurredUtc': row.occurred, 'correlationId': None} for row in PlatformAudit.objects.order_by('-occurred')[:take]])


class ProvisioningStatus(Base):
    def get(self, request, tenant_id):
        auth.require(request, 'platform:tenants:read')
        tenant = get_object_or_404(Tenant, pk=tenant_id)
        checkpoints = ['reserved', 'database_ready', 'schema_ready', 'seeded', 'verified']
        index = checkpoints.index(tenant.step) if tenant.step in checkpoints else -1
        from django.utils import timezone
        return Response({'tenantId': tenant.pk, 'tenantStatus': svc.STATUS[tenant.state],
            'provisioningCompleted': tenant.step == 'verified', 'latestJob': None,
            'currentSteps': [{'stepName': step, 'status': 'Completed' if i <= index else 'Pending',
                              'attemptCount': None, 'lastAttemptUtc': None, 'completedUtc': None}
                             for i, step in enumerate(checkpoints)], 'generatedUtc': timezone.now()})
