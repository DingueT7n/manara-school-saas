"""Small setup and lifecycle assertions invoked inside Django management shells."""

from unittest import TestCase
from unittest.mock import patch

from django.core.management import CommandError
from django.test import override_settings

from registry.models import Membership, Tenant
from registry.provisioning import provision
from tenancy.context import active_tenant
from tenancy.errors import BoundaryError


def interrupted():
    with (
        TestCase().assertRaisesRegex(RuntimeError, "test interruption"),
        patch(
            "registry.provisioning.migrate_node",
            side_effect=RuntimeError("test interruption"),
        ),
    ):
        provision("alpha", "shared")
    tenant = Tenant.objects.get(slug="alpha")
    assert (tenant.state, tenant.step) == ("provisioning", "database_ready")
    with TestCase().assertRaises(BoundaryError) as denied:
        active_tenant(tenant.id)
    assert denied.exception.code == "TENANT_PROVISIONING"


def memberships():
    Membership.objects.create(
        tenant=Tenant.objects.get(slug="alpha"),
        subject="11111111-1111-4111-8111-111111111111",
    )
    Membership.objects.create(
        tenant=Tenant.objects.get(slug="beta"),
        subject="22222222-2222-4222-8222-222222222222",
        active=False,
    )


def reject_manifest_drift():
    with (
        override_settings(NODES={"single": "shared", "shared": "shared"}),
        TestCase().assertRaisesRegex(CommandError, "mode conflicts"),
    ):
        provision("incompatible-school", "single")


def suspend():
    Tenant.objects.filter(slug="beta").update(state="suspended")


def assert_suspended():
    with TestCase().assertRaises(BoundaryError) as denied:
        active_tenant(Tenant.objects.get(slug="beta").id)
    assert denied.exception.code == "TENANT_SUSPENDED"
