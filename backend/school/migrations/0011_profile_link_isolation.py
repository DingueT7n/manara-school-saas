from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("school", "0010_profile_media")]
    operations = [
        migrations.RunSQL(
            "ALTER TABLE school_student ADD CONSTRAINT fk_student_account_school FOREIGN KEY (tenant_id, account_id) REFERENCES school_account (tenant_id, id)",
            "ALTER TABLE school_student DROP CONSTRAINT fk_student_account_school",
        )
    ]
