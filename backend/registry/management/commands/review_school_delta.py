import json
from pathlib import Path
from uuid import UUID
from django.core.management.base import BaseCommand, CommandError
from school.transfer import verify, write_private


def compare(before, after):
    result = {}
    for key in sorted(before.keys() | after.keys()):
        if key not in before:
            result[key] = {"change": "created"}
        elif key not in after:
            result[key] = {"change": "deleted"}
        elif before[key] != after[key]:
            left, right = before[key], after[key]
            result[key] = {
                "change": "updated",
                "fields": sorted(
                    k
                    for k in left.keys() | right.keys()
                    if left.get(k) != right.get(k) or (k in left) != (k in right)
                ),
            }
    return result


class Command(BaseCommand):
    help = "List changed business UUIDs and field names between two school snapshots."

    def add_arguments(self, p):
        p.add_argument("tenant", type=UUID)
        for k in ("before", "after", "output"):
            p.add_argument(k, type=Path)

    def handle(self, tenant, before, after, output, **options):
        try:
            a, b = (json.loads(p.read_bytes()) for p in (before, after))
            for doc in (a, b):
                verify(doc, tenant)
            x, y = a["data"], b["data"]
            tables = {}
            for name in x["tables"]:
                index = lambda rows: {r["id"]: r for r in rows}
                tables[name] = compare(
                    index(x["tables"][name]), index(y["tables"][name])
                )
            changes = compare(
                {"configuration": x["configuration"]},
                {"configuration": y["configuration"]},
            )
            write_private(
                output,
                {
                    "tenant": str(tenant),
                    "before": a["sha256"],
                    "after": b["sha256"],
                    "tables": tables,
                    "configuration": changes,
                },
            )
            self.stdout.write(json.dumps({k: len(v) for k, v in tables.items()}))
        except (ValueError, OSError, KeyError, TypeError) as err:
            raise CommandError(f"Delta review failed ({type(err).__name__}).") from None
