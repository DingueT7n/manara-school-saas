"""Machine-only authentication for explicitly opted-in read endpoints."""
from dataclasses import dataclass
from uuid import UUID

from django.core.exceptions import PermissionDenied as DjangoDenied
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from rest_framework.views import APIView

from school.models import Configuration, TenantApiKey, ServicePrincipal
from tenancy.context import active_tenant, worker_scope
from tenancy.errors import BoundaryError
from tenancy.views import SchoolAPIView
from .access import DEFAULT_POLICY
from .http import selectors
from .machine_rules import parse, matches
from .security import rate_limit
from .tokens import BearerAuthentication


@dataclass(frozen=True)
class MachineIdentity:
    tenant_id: UUID
    key_id: UUID
    scopes: frozenset
    principal_id: UUID | None

    @property
    def is_authenticated(self):
        return True


def denied():
    return AuthenticationFailed('Invalid or unavailable machine credential.')


def lock_policy():
    # Same row is updated by the existing security-policy API. This serializes
    # credential changes and authentication for one tenant, not all tenants.
    return DEFAULT_POLICY | Configuration.objects.select_for_update().get().security


class MachineAuthentication(BaseAuthentication):
    def authenticate_header(self, request):
        return 'Bearer, ApiKey'

    def authenticate(self, request):
        header = request.headers.get('X-Api-Key')
        parts = get_authorization_header(request).split()
        if header is None and (not parts or parts[0].lower() != b'apikey'):
            return None
        if header is not None and parts:
            raise denied()
        if header is None:
            if len(parts) != 2:
                raise denied()
            try:
                header = parts[1].decode('ascii')
            except UnicodeError:
                raise denied()
        rate_limit('machine-auth:' + request.META.get('REMOTE_ADDR', 'unknown'), 300, 60)
        try:
            tid, kid = parse(header)
        except ValueError:
            raise denied()
        view = request.parser_context['view']
        if request.method not in {'GET', 'HEAD'} or not view.machine_scope:
            raise denied()
        # Selectors are consistency checks only; identity comes from the secret.
        try:
            tenant = active_tenant(tid)
            view.school = view._school_stack.enter_context(worker_scope(tid, tenant.version))
        except (BoundaryError, DjangoDenied):
            raise denied()
        policy = lock_policy()
        if not policy['allowTenantApiKeys']:
            raise denied()
        now = timezone.now()
        row = TenantApiKey.objects.filter(pk=kid, tenant_id=tid).first()
        if not row or not matches(header, row.secret_hash) or row.revoked or (row.expires and row.expires <= now):
            raise denied()
        grants = set(row.scopes)
        principal = None
        if row.principal_id:
            principal = ServicePrincipal.objects.filter(pk=row.principal_id, tenant_id=tid, active=True).first()
            if not policy['allowServicePrincipals'] or not principal or (principal.expires and principal.expires <= now):
                raise denied()
            grants &= set(principal.allowed_scopes)
        if any(v != tenant.slug for v in selectors(request, view.kwargs)):
            raise PermissionDenied('School selector does not match the credential.')
        if view.machine_scope not in grants:
            raise PermissionDenied('Insufficient machine scope.')
        row.last_used = now
        row.save(update_fields=['last_used'])
        if principal:
            principal.last_authenticated = now
            principal.save(update_fields=['last_authenticated'])
        actor = MachineIdentity(tid, kid, frozenset(grants), row.principal_id)
        return actor, actor


class MachineReadView(SchoolAPIView):
    authentication_classes = [MachineAuthentication, BearerAuthentication]
    machine_scope = None

    def perform_authentication(self, request):
        # DRF invokes the machine authenticator only on these explicit views.
        APIView.perform_authentication(self, request)
        if isinstance(request.auth, MachineIdentity):
            from registry.quotas import admit_request
            admit_request()
        else:
            super().perform_authentication(request)
