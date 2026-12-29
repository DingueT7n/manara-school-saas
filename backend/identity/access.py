from rest_framework.exceptions import PermissionDenied, ValidationError
from school.models import Configuration, SchoolRole
from .machine_rules import MANAGEMENT, SCOPES

PROFILE = {
    "profile:view",
    "profile:edit",
    "profile:photo:upload",
    "profile:password:change",
    "profile:settings:manage",
}
ADMIN = PROFILE | {
    "users:read",
    "users:manage",
    "roles:view",
    "roles:create",
    "roles:edit",
    "roles:permission:add",
    "roles:permission:remove",
    "tenant:settings:manage",
    "tenant:settings:read",
    "feature_flags:read",
}
WEBHOOK_GRANTS = {"webhooks:read", "webhooks:write", "webhooks:inbound:manage"}
ADMIN |= MANAGEMENT | SCOPES | WEBHOOK_GRANTS

DEFAULT_POLICY = {
    "requireMfaForPrivilegedUsers": False,
    "allowTenantApiKeys": False,
    "allowServicePrincipals": False,
    "defaultServicePrincipalKeyExpiryDays": 90,
    "rotateServicePrincipalSecretsRevokesPreviousKeys": True,
}


def policy():
    return DEFAULT_POLICY | Configuration.objects.get().security


def seed_roles():
    for role, grants in (
        ("Admin", ADMIN),
        ("Teacher", PROFILE),
        ("Student", PROFILE),
        ("Basic", PROFILE),
        ("Unverified", PROFILE),
    ):
        SchoolRole.objects.get_or_create(
            name=role, defaults={"permissions": sorted(grants)}
        )


def role_named(name):
    if not isinstance(name, str):
        raise ValidationError("Invalid school role.")
    role = SchoolRole.objects.filter(name__iexact=name).first()
    if not role:
        raise ValidationError("Unknown school role.")
    return role


def permissions(user):
    return set(role_named(user.role).permissions) | (MANAGEMENT | SCOPES | WEBHOOK_GRANTS if user.owner else set())


def require(user, *grants):
    if not set(grants) <= permissions(user):
        raise PermissionDenied("Insufficient school permissions.")


def assignable(user, name):
    role = role_named(name)
    if not set(role.permissions) <= permissions(user):
        raise PermissionDenied("Cannot delegate permissions you do not have.")
    return role
