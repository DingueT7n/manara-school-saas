"""Import one verified legacy identity per JSON line from private stdin."""

import json
import sys
from django.core.management.base import BaseCommand, CommandError
from django.core.exceptions import ValidationError as ModelError
from rest_framework.exceptions import APIException
from registry.models import Tenant
from school.models import Account
from tenancy.context import worker_scope
from identity.accounts import create_account
from identity.security import email, phone, uuid_value, string
from identity.access import role_named


class Command(BaseCommand):
    help = "Import eligible tenant-local accounts from JSON Lines on stdin, preserving subject UUIDs."

    def add_arguments(self, parser):
        parser.add_argument("slug")

    def handle(self, slug, **options):
        tenant = Tenant.objects.get(slug=slug)
        created = existing = 0
        for line_num, line in enumerate(sys.stdin, 1):
            try:
                row = json.loads(line)
                if not isinstance(row, dict) or row.get("tenantId") != str(tenant.pk):
                    raise ValueError("Wrong source tenant")
                if row.get("active") is not True or row.get("mfaEnabled") is not False:
                    raise ValueError("Account requires lifecycle or MFA reconciliation")
                if bool(row.get("email")) == bool(row.get("phoneNumber")):
                    raise ValueError("Exactly one login identifier is required")
                field, value = (
                    ("email", email(row)) if row.get("email") else ("phone", phone(row))
                )
                subject = uuid_value(row.get("userId"))
                encoded = string(row, "passwordHash")
                from identity.security import legacy_components

                if legacy_components(encoded) is None:
                    raise ValueError("Unsupported hash requires recovery")
                with worker_scope(tenant.id, tenant.version):
                    role = role_named(row.get("role"))
                    account = Account.objects.filter(pk=subject).first()
                    if account:
                        if (
                            getattr(account, field) != value
                            or account.role != role.name
                        ):
                            raise ValueError("Identity conflict")
                        existing += 1
                        continue
                    create_account(
                        field,
                        value,
                        None,
                        role.name,
                        string(row, "firstName"),
                        string(row, "lastName"),
                        encoded=encoded,
                        subject=subject,
                    )
                    created += 1
            except (APIException, ModelError, ValueError, TypeError) as err:
                raise CommandError(
                    f"Import stopped at line {line_num}. Check tenant, identifier, role, MFA state and hash."
                ) from None
        self.stdout.write(f"Imported {created}; already present {existing}")
