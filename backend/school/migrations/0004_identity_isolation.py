from django.db import migrations

def policies():
    predicate = "tenant_id = NULLIF(current_setting('school.tenant_id', true), '')::uuid"
    for table in ("school_account","school_loginsession","school_identityticket","school_schoolrole"):
        yield migrations.RunSQL(
            f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY; ALTER TABLE {table} FORCE ROW LEVEL SECURITY; "
            f"CREATE POLICY school_boundary ON {table} USING ({predicate}) WITH CHECK ({predicate})",
            f"DROP POLICY school_boundary ON {table}; ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY; "
            f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY",
        )
    for table in ("school_loginsession","school_identityticket"):
        yield migrations.RunSQL(f"ALTER TABLE {table} ADD CONSTRAINT same_school_subject FOREIGN KEY "
            "(tenant_id, subject) REFERENCES school_account(tenant_id,id)",
            f"ALTER TABLE {table} DROP CONSTRAINT same_school_subject")

class Migration(migrations.Migration):
    dependencies = [("school","0003_loginsession_configuration_security_account_and_more")]
    operations = list(policies())
