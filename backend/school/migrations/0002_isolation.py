from django.db import migrations

TABLES = ("school_configuration", "school_group", "school_student")
PREDICATE = "tenant_id = NULLIF(current_setting('school.tenant_id', true), '')::uuid"
operations = [migrations.RunSQL(
    "ALTER TABLE school_student ADD CONSTRAINT student_group_same_school "
    "FOREIGN KEY (tenant_id, group_id) REFERENCES school_group (tenant_id, id)",
    "ALTER TABLE school_student DROP CONSTRAINT student_group_same_school",
)]
for table in TABLES:
    operations.append(migrations.RunSQL(
        f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY; "
        f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY; "
        f"CREATE POLICY school_boundary ON {table} USING ({PREDICATE}) WITH CHECK ({PREDICATE})",
        f"DROP POLICY school_boundary ON {table}; ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY; "
        f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY",
    ))

class Migration(migrations.Migration):
    dependencies = [("school", "0001_initial")]
    operations = operations
