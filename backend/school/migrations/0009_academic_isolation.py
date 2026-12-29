from django.db import migrations


def constraints():
    links = {
        "reference": {},
        "exam": {"group": "group"},
        "score": {"exam": "exam", "student": "student"},
        "fee": {"student": "student"},
        "discipline": {"student": "student", "lesson": "lesson", "actor": "account"},
        "academicrecord": {"student": "student", "level": "reference"},
        "grade": {"record": "academicrecord", "subject": "reference"},
        "student": {"qlevel": "reference", "slevel": "reference"},
        "lesson": {"subject": "reference"},
    }
    test = "tenant_id = NULLIF(current_setting('school.tenant_id', true), '')::uuid"
    for table, parents in links.items():
        name = "school_" + table
        if table not in ("student", "lesson"):
            yield migrations.RunSQL(
                f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY; ALTER TABLE {name} FORCE ROW LEVEL SECURITY; CREATE POLICY school_boundary ON {name} USING ({test}) WITH CHECK ({test})",
                f"DROP POLICY school_boundary ON {name}; ALTER TABLE {name} NO FORCE ROW LEVEL SECURITY; ALTER TABLE {name} DISABLE ROW LEVEL SECURITY",
            )
        for field, parent in parents.items():
            constraint = f"fk_{table}_{field}_school"
            yield migrations.RunSQL(
                f"ALTER TABLE {name} ADD CONSTRAINT {constraint} FOREIGN KEY (tenant_id,{field}_id) REFERENCES school_{parent}(tenant_id,id)",
                f"ALTER TABLE {name} DROP CONSTRAINT {constraint}",
            )


class Migration(migrations.Migration):
    dependencies = [("school", "0008_academic")]
    operations = list(constraints())
