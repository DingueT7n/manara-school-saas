import uuid
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('registry', '0004_tenant_name')]
    operations = [
        migrations.CreateModel(name='SubscriptionPlan', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('code', models.CharField(max_length=32, unique=True)),
            ('name', models.CharField(max_length=128)),
            ('monthly_price', models.DecimalField(max_digits=12, decimal_places=2)),
            ('max_users', models.IntegerField()),
            ('allow_isolated_db', models.BooleanField(default=False)),
            ('requests_per_minute', models.PositiveIntegerField(default=600)),
            ('burst_requests', models.IntegerField(default=0)),
            ('job_retry_limit', models.PositiveIntegerField(default=10)),
            ('created', models.DateTimeField(auto_now_add=True)),
            ('updated', models.DateTimeField(auto_now=True)),
        ]),
        migrations.CreateModel(name='TenantSubscription', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('started_at', models.DateTimeField()),
            ('ends_at', models.DateTimeField(null=True, blank=True)),
            ('created', models.DateTimeField(auto_now_add=True)),
            ('updated', models.DateTimeField(auto_now=True)),
            ('tenant', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='registry.tenant')),
            ('plan', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to='registry.subscriptionplan')),
        ], options={'constraints': [models.CheckConstraint(condition=models.Q(ends_at__isnull=True) | models.Q(ends_at__gt=models.F('started_at')), name='subscription_valid_dates')], 'indexes': [models.Index(fields=['tenant', 'started_at'], name='subscription_tenant_start')]}),
        migrations.CreateModel(name='TenantFeatureFlag', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('feature_key', models.CharField(max_length=128)),
            ('is_enabled', models.BooleanField(default=False)),
            ('updated', models.DateTimeField(auto_now=True)),
            ('tenant', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='registry.tenant')),
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant', 'feature_key'], name='unique_tenant_feature')]}),
    ]
