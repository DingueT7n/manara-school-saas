import uuid
import django.db.models.deletion as deletion
import django.utils.timezone
from django.db import migrations, models


def policies(apps, schema_editor):
    for table in ('registry_meteringevent', 'registry_ratebucket'):
        schema_editor.execute(f'ALTER TABLE {table} ENABLE ROW LEVEL SECURITY')
        schema_editor.execute(f'''CREATE POLICY metering_boundary ON {table}
            USING (tenant_id = NULLIF(current_setting('school.metering_tenant', true), '')::uuid)
            WITH CHECK (tenant_id = NULLIF(current_setting('school.metering_tenant', true), '')::uuid)''')


def reverse_policies(apps, schema_editor):
    for table in ('registry_meteringevent', 'registry_ratebucket'):
        schema_editor.execute(f'DROP POLICY metering_boundary ON {table}')
        schema_editor.execute(f'ALTER TABLE {table} DISABLE ROW LEVEL SECURITY')


class Migration(migrations.Migration):
    dependencies = [('registry', '0006_platform_control')]
    operations = [
        migrations.CreateModel(name='PlanQuota', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('metric_key', models.CharField(max_length=128)), ('limit', models.BigIntegerField()),
            ('window_seconds', models.PositiveIntegerField(blank=True, null=True)),
            ('description', models.CharField(blank=True, default='', max_length=500)),
            ('created', models.DateTimeField(auto_now_add=True)), ('updated', models.DateTimeField(auto_now=True)),
            ('plan', models.ForeignKey(on_delete=deletion.CASCADE, to='registry.subscriptionplan')),
        ], options={'constraints': [models.UniqueConstraint(fields=['plan', 'metric_key'], name='unique_plan_metric'),
                     models.CheckConstraint(condition=models.Q(limit__gte=-1), name='plan_quota_valid_limit'),
                     models.CheckConstraint(condition=models.Q(window_seconds__isnull=True) | models.Q(window_seconds__gt=0), name='plan_quota_valid_window')]}),
        migrations.CreateModel(name='TenantQuotaOverride', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('metric_key', models.CharField(max_length=128)), ('override_limit', models.BigIntegerField()),
            ('reason', models.CharField(blank=True, default='', max_length=500)),
            ('expires', models.DateTimeField(blank=True, null=True)),
            ('created', models.DateTimeField(auto_now_add=True)), ('updated', models.DateTimeField(auto_now=True)),
            ('tenant', models.ForeignKey(on_delete=deletion.CASCADE, to='registry.tenant')),
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant', 'metric_key'], name='unique_tenant_metric'),
                     models.CheckConstraint(condition=models.Q(override_limit__gte=-1), name='override_quota_valid_limit')]}),
        migrations.CreateModel(name='MeteringEvent', fields=[
            ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
            ('metric_key', models.CharField(max_length=128)), ('quantity', models.PositiveBigIntegerField()),
            ('occurred', models.DateTimeField(default=django.utils.timezone.now)), ('idempotency_key', models.CharField(max_length=128)),
            ('tenant', models.ForeignKey(on_delete=deletion.PROTECT, to='registry.tenant')),
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant', 'metric_key', 'idempotency_key'], name='unique_metering_event'),
                     models.CheckConstraint(condition=models.Q(quantity__gt=0), name='metering_positive_quantity')],
                     'indexes': [models.Index(fields=['tenant','metric_key','occurred'], name='metering_tenant_metric_time')]}),
        migrations.CreateModel(name='RateBucket', fields=[
            ('tenant', models.OneToOneField(on_delete=deletion.PROTECT, primary_key=True, serialize=False, to='registry.tenant')),
            ('tokens', models.PositiveIntegerField()), ('minute', models.BigIntegerField()),
        ]),
        migrations.RunPython(policies, reverse_policies),
    ]
