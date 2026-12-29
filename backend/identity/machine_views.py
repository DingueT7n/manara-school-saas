"""Human-only management endpoints. Raw secrets are returned exactly once."""
from datetime import timedelta
from uuid import uuid4

from django.utils import timezone
from rest_framework import serializers as s
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from school.models import ServicePrincipal, TenantApiKey
from .access import permissions, require
from .machine import lock_policy
from .machine_rules import issue, fingerprint, scopes
from .views import Protected


class KeyInput(s.Serializer):
    name = s.CharField(max_length=100)
    scopes = s.ListField(child=s.CharField(max_length=100), allow_empty=False, max_length=2)
    expiresAtUtc = s.DateTimeField(required=False, allow_null=True)


class PrincipalInput(s.Serializer):
    name = s.CharField(max_length=100)
    description = s.CharField(max_length=500, allow_blank=True, allow_null=True, required=False)
    allowedScopes = s.ListField(child=s.CharField(max_length=100), allow_empty=False, max_length=2)
    expiresAtUtc = s.DateTimeField(required=False, allow_null=True)


class RotateInput(KeyInput):
    revokeExistingKeys = s.BooleanField(required=False)


def valid(serializer, data):
    obj = serializer(data=data)
    obj.is_valid(raise_exception=True)
    return obj.validated_data


def expiry(value):
    if value is not None and value <= timezone.now():
        raise ValidationError({'expiresAtUtc': 'Expiry must be in the future.'})
    return value


def grants(values, user, parent=None):
    allowed = permissions(user)
    if parent is not None:
        allowed &= set(parent.allowed_scopes)
    try:
        return scopes(values, allowed)
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc


def key_data(row, raw=None):
    result = {'id': row.pk, 'name': row.name, 'keyPrefix': row.prefix, 'scopes': row.scopes,
              'createdAtUtc': row.created, 'expiresAtUtc': row.expires}
    if raw is not None:
        return {**result, 'apiKey': raw}
    return {**result, 'servicePrincipalId': row.principal_id, 'isRevoked': row.revoked is not None,
            'lastUsedAtUtc': row.last_used, 'revokedAtUtc': row.revoked}


def principal_data(row):
    return {'id': row.pk, 'clientId': str(row.pk), 'name': row.name, 'description': row.description,
            'allowedScopes': row.allowed_scopes, 'isActive': row.active, 'createdAtUtc': row.created,
            'expiresAtUtc': row.expires, 'lastAuthenticatedAtUtc': row.last_authenticated,
            'lastAuthenticatedFromIp': None}


def lookup(model, id):
    row = model.objects.filter(pk=id).first()
    if not row:
        raise NotFound()
    return row


def create_key(user, data, policy, parent=None):
    if not policy['allowTenantApiKeys'] or (parent is not None and not policy['allowServicePrincipals']):
        raise PermissionDenied('Machine credential creation is disabled by security policy.')
    expires = expiry(data.get('expiresAtUtc'))
    if parent is not None:
        if not parent.active or (parent.expires and parent.expires <= timezone.now()):
            raise PermissionDenied('Service principal is inactive or expired.')
        if expires is None:
            expires = timezone.now() + timedelta(days=policy['defaultServicePrincipalKeyExpiryDays'])
        if parent.expires:
            expires = min(expires, parent.expires)
    scope = grants(data['scopes'], user, parent)
    if TenantApiKey.objects.filter(name=data['name']).exists():
        raise ValidationError({'name': 'A key with this name already exists.'})
    from tenancy.router import bound
    kid = uuid4()
    raw = issue(bound().pk, kid)
    row = TenantApiKey.objects.create(id=kid, name=data['name'], principal=parent,
                                     prefix=raw[:45], secret_hash=fingerprint(raw), scopes=scope,
                                     expires=expires, created_by=user.pk)
    return row, raw


class ApiKeys(Protected):
    def collection(self, r, **kw):
        require(r.user, 'tenant:api_keys:read' if r.method == 'GET' else 'tenant:api_keys:manage')
        if r.method == 'GET':
            return Response([key_data(row) for row in TenantApiKey.objects.order_by('created', 'id')])
        policy = lock_policy()
        row, raw = create_key(r.user, valid(KeyInput, r.data), policy)
        return Response(key_data(row, raw))

    def revoke(self, r, id, **kw):
        require(r.user, 'tenant:api_keys:manage')
        lock_policy()
        row = lookup(TenantApiKey, id)
        if row.revoked is None:
            row.revoked = timezone.now()
            row.save(update_fields=['revoked'])
        return Response({'success': True})


class ServicePrincipals(Protected):
    def collection(self, r, **kw):
        require(r.user, 'service_principals:read' if r.method == 'GET' else 'service_principals:manage')
        if r.method == 'GET':
            return Response([principal_data(row) for row in ServicePrincipal.objects.order_by('created', 'id')])
        policy = lock_policy()
        if not policy['allowServicePrincipals']:
            raise PermissionDenied('Service principal creation is disabled by security policy.')
        data = valid(PrincipalInput, r.data)
        scope = grants(data['allowedScopes'], r.user)
        if ServicePrincipal.objects.filter(name=data['name']).exists():
            raise ValidationError({'name': 'A service principal with this name already exists.'})
        row = ServicePrincipal.objects.create(name=data['name'], description=data.get('description') or '',
                                               allowed_scopes=scope, expires=expiry(data.get('expiresAtUtc')))
        return Response(principal_data(row))

    def deactivate(self, r, id, **kw):
        require(r.user, 'service_principals:manage')
        lock_policy()
        row = lookup(ServicePrincipal, id)
        row.active = False
        row.save(update_fields=['active'])
        TenantApiKey.objects.filter(principal=row, revoked__isnull=True).update(revoked=timezone.now())
        return Response({'success': True})

    def keys(self, r, id, **kw):
        require(r.user, 'service_principals:manage')
        policy = lock_policy()
        parent = lookup(ServicePrincipal, id)
        rotating = self.action == 'rotate'
        data = valid(RotateInput if rotating else KeyInput, r.data)
        row, raw = create_key(r.user, data, policy, parent)
        if rotating and data.get('revokeExistingKeys', policy['rotateServicePrincipalSecretsRevokesPreviousKeys']):
            TenantApiKey.objects.filter(principal=parent, revoked__isnull=True).exclude(pk=row.pk).update(revoked=timezone.now())
        return Response(key_data(row, raw))

    rotate = keys
