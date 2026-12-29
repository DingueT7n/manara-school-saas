import json
from pathlib import Path
from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError
from registry.models import Tenant
from school.transfer import restore, snapshot, summary, verify, write_private
from tenancy.context import _transaction, active_tenant


class Command(BaseCommand):
    help = "Snapshot, reconcile, rehearse or restore business records for one registered school."

    def add_arguments(self, parser):
        parser.add_argument(
            "action", choices=("snapshot", "compare", "rehearse", "apply")
        )
        parser.add_argument("slug")
        parser.add_argument("file", type=Path)
        parser.add_argument(
            "--expected-current", help="SHA-256 of the current target school snapshot"
        )

    def handle(self, action, slug, file, expected_current=None, **options):
        try:
            tenant = active_tenant(Tenant.objects.get(slug=slug).pk)
            doc = None if action == "snapshot" else json.loads(file.read_bytes())
            with _transaction(tenant, maintenance=True):
                if action == "snapshot":
                    doc = snapshot()
                    write_private(file, doc)
                    result = summary(doc)
                elif action == "compare":
                    verify(doc, tenant.pk)
                    current = snapshot()
                    if doc["sha256"] != current["sha256"]:
                        raise CommandError(
                            "School differs. Expected "
                            + doc["sha256"]
                            + "; current "
                            + current["sha256"]
                        )
                    result = {"result": "matches", **summary(current)}
                else:
                    if not expected_current:
                        raise CommandError(
                            "--expected-current is required for rehearsal and apply."
                        )
                    result = restore(
                        doc, expected_current, dry_run=action == "rehearse"
                    )
            self.stdout.write(json.dumps(result, sort_keys=True))
        except (
            DatabaseError,
            OSError,
            ValueError,
            TypeError,
            KeyError,
            Tenant.DoesNotExist,
        ) as err:
            raise CommandError(
                f"School data operation failed ({type(err).__name__}). Check source shape, permissions, UUIDs and identity links."
            ) from None
