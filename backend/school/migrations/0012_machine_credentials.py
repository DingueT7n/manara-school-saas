import uuid
import django.db.models.deletion
import django.utils.timezone
import school.models
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('school', '0011_profile_link_isolation')]
    operations = [
        migrations.AddField(model_name="configuration", name="quota_alerts", field=models.JSONField(default=dict)),
        migrations.CreateModel(name='ServicePrincipal', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('tenant_id', models.UUIDField(default=school.models.current_school_id, editable=False, db_index=True)),
            ('name', models.CharField(max_length=100)),
            ('description', models.CharField(max_length=500, blank=True, default='')),
            ('allowed_scopes', models.JSONField(default=list)), ('active', models.BooleanField(default=True)),
            ('created', models.DateTimeField(default=django.utils.timezone.now)),
            ('expires', models.DateTimeField(null=True, blank=True)),
            ('last_authenticated', models.DateTimeField(null=True, blank=True)),
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant_id','id'], name='machine_principal_tenant_key'), models.UniqueConstraint(fields=['tenant_id','name'], name='machine_principal_name')]}),
        migrations.CreateModel(name='TenantApiKey', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('tenant_id', models.UUIDField(default=school.models.current_school_id, editable=False, db_index=True)),
            ('name', models.CharField(max_length=100)),
            ('principal', models.ForeignKey(to='school.serviceprincipal', null=True, blank=True, on_delete=django.db.models.deletion.PROTECT, db_constraint=False)),
            ('prefix', models.CharField(max_length=80)), ('secret_hash', models.CharField(max_length=64)),
            ('scopes', models.JSONField(default=list)), ('created_by', models.UUIDField()),
            ('created', models.DateTimeField(default=django.utils.timezone.now)),
            ('expires', models.DateTimeField(null=True, blank=True)), ('revoked', models.DateTimeField(null=True, blank=True)),
            ('last_used', models.DateTimeField(null=True, blank=True)),
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant_id','name'], name='machine_api_key_name')]}),
        *[migrations.RunSQL(
            f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY; ALTER TABLE {table} FORCE ROW LEVEL SECURITY; CREATE POLICY school_boundary ON {table} USING (tenant_id = NULLIF(current_setting('school.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting('school.tenant_id', true), '')::uuid)",
            f'DROP POLICY school_boundary ON {table}; ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY; ALTER TABLE {table} DISABLE ROW LEVEL SECURITY',
        ) for table in ('school_serviceprincipal', 'school_tenantapikey')],
        migrations.RunSQL('ALTER TABLE school_tenantapikey ADD CONSTRAINT fk_machine_principal_school FOREIGN KEY (tenant_id, principal_id) REFERENCES school_serviceprincipal (tenant_id, id)', 'ALTER TABLE school_tenantapikey DROP CONSTRAINT fk_machine_principal_school'),
    ]
