from contextlib import contextmanager
from uuid import UUID

from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.db import connections, transaction

from registry.models import Membership, Tenant

from .errors import BoundaryError
from .router import bound, current


def active_tenant(tenant_id):
    tenant = Tenant.objects.filter(pk=tenant_id).first()
    if tenant is None or settings.NODES.get(tenant.node) != tenant.mode:
        raise BoundaryError(
            403,
            "TENANT_NOT_AVAILABLE",
            "Tenant is not available",
            "School is unavailable.",
        )
    if tenant.state == "provisioning":
        raise BoundaryError(
            409,
            "TENANT_PROVISIONING",
            "Tenant is not available",
            "School is provisioning.",
        )
    if tenant.state != "active":
        raise BoundaryError(
            403, "TENANT_SUSPENDED", "Tenant is not available", "School is suspended."
        )
    return tenant


@contextmanager
def _transaction(tenant, *, maintenance=False):
    alias = tenant.node
    if current.get() is not None or connections[alias].in_atomic_block:
        raise RuntimeError("The school scope must own the outer transaction")
    with transaction.atomic(using=alias, durable=True):
        with connections[alias].cursor() as cur:
            # Normal work can run concurrently. A school restore gets the exclusive
            # form of this same transaction lock before taking its baseline.
            lock = (
                "pg_advisory_xact_lock"
                if maintenance
                else "pg_advisory_xact_lock_shared"
            )
            cur.execute(
                f"SELECT {lock}(hashtextextended(%s, 0))",
                ["school-data:" + str(tenant.pk)],
            )
            cur.execute(
                "SELECT set_config('school.tenant_id', %s, true)", [str(tenant.id)]
            )
        token = current.set(tenant)
        try:
            yield tenant
        finally:
            current.reset(token)


@contextmanager
def worker_scope(tenant_id, version):
    """For trusted server-issued jobs. Re-resolve the registry on every delivery."""
    tenant = active_tenant(tenant_id)
    if tenant.version != version:
        raise PermissionDenied("Stale school placement.")
    with _transaction(tenant):
        yield tenant


@contextmanager
def user_scope(tenant_id, subject, selectors=()):
    tenant = active_tenant(tenant_id)
    if any(value.strip().lower() != tenant.slug for value in selectors):
        raise BoundaryError(
            403,
            "TENANT_TOKEN_MISMATCH",
            "Tenant token mismatch",
            "School selector does not match the authenticated tenant.",
        )
    if not Membership.objects.filter(
        tenant=tenant, subject=subject, active=True
    ).exists():
        raise PermissionDenied("Inactive school membership.")
    with _transaction(tenant):
        yield tenant


def resource_key(kind, resource_id):
    """Stable namespace for cache, audit correlation or private object storage keys."""
    if kind not in {"cache", "audit", "file"}:
        raise ValueError("Unknown resource type")
    tenant = bound()
    namespace = f"cache/{tenant.version}" if kind == "cache" else kind
    return f"school/{tenant.id}/{namespace}/{UUID(str(resource_id))}"
