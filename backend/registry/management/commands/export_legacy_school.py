import json
from pathlib import Path
from uuid import UUID
import psycopg
from django.core.management.base import BaseCommand, CommandError
from rest_framework.exceptions import APIException
from school.legacy import convert, read_source
from school.transfer import write_private, summary


class Command(BaseCommand):
    help = "Read one legacy school into the portable business-data format using a libpq service."

    def add_arguments(self, p):
        p.add_argument("tenant", type=UUID)
        p.add_argument("file", type=Path)
        p.add_argument("--service", required=True)
        p.add_argument("--media-dir", type=Path)
        p.add_argument("--identity-map", type=Path)
        p.add_argument("--revisions", type=Path)

    def handle(
        self,
        tenant,
        file,
        service,
        media_dir=None,
        identity_map=None,
        revisions=None,
        **options,
    ):
        def read_map(path):
            if path:
                value = json.loads(Path(path).read_bytes())
                if not isinstance(value, dict):
                    raise ValueError("Invalid mapping.")
                return value

        try:
            rows = read_source(service, tenant)
            doc = convert(
                tenant,
                rows,
                Path(media_dir) if media_dir else None,
                read_map(identity_map),
                read_map(revisions),
            )
            write_private(file, doc)
            self.stdout.write(json.dumps(summary(doc), sort_keys=True))
        except (
            psycopg.Error,
            OSError,
            KeyError,
            ValueError,
            TypeError,
            APIException,
        ) as e:
            raise CommandError(
                f"Legacy export stopped ({type(e).__name__}). Check source version, mapping and media."
            ) from None
