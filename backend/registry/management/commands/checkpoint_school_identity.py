import hashlib
import json
from django.core.management.base import BaseCommand, CommandError
from registry.models import Membership, Tenant
from school.models import Account, Configuration, SchoolRole
from school.transfer import canonical
from tenancy.context import _transaction, active_tenant


class Command(BaseCommand):
    help = "Fingerprint account and authorization state for rollback review without exporting credentials."

    def add_arguments(self, p):
        p.add_argument("slug")
        p.add_argument("--expect")

    def handle(self, slug, expect=None, **options):
        tenant = active_tenant(Tenant.objects.get(slug=slug).pk)
        with _transaction(tenant, maintenance=True):
            state = {
                "tenant": str(tenant.pk),
                "accounts": list(Account.objects.order_by("pk").values()),
                "roles": list(SchoolRole.objects.order_by("pk").values()),
                "policy": Configuration.objects.get().security,
                "memberships": list(
                    Membership.objects.filter(tenant=tenant)
                    .order_by("subject")
                    .values("subject", "login_key", "active")
                ),
            }
            digest = hashlib.sha256(canonical(state)).hexdigest()
        if expect and expect != digest:
            raise CommandError(
                "Identity state changed. Reconcile accounts, factors, roles and directory membership before rollback."
            )
        self.stdout.write(
            json.dumps(
                {
                    "tenant": str(tenant.pk),
                    "sha256": digest,
                    "accounts": len(state["accounts"]),
                    "roles": len(state["roles"]),
                    "memberships": len(state["memberships"]),
                }
            )
        )
