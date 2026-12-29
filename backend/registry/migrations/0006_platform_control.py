import uuid
import django.db.models.deletion as deletion
import django.utils.timezone
from django.db import migrations, models
from django.db.models.functions import Lower


class Migration(migrations.Migration):
    dependencies = [('registry', '0005_governance')]
    operations = [
        migrations.AddField(model_name='tenant', name='created_at', field=models.DateTimeField(default=django.utils.timezone.now)),
        migrations.AddField(model_name='tenant', name='updated_at', field=models.DateTimeField(default=django.utils.timezone.now)),
        migrations.RemoveConstraint(model_name='tenant', name='valid_school_state'),
        migrations.AddConstraint(model_name='tenant', constraint=models.CheckConstraint(condition=models.Q(state__in=['provisioning', 'active', 'suspended', 'locked', 'archived']), name='valid_school_state')),
        migrations.CreateModel(name='PlatformRole', fields=[
            ('name', models.CharField(primary_key=True, max_length=80, serialize=False)),
            ('permissions', models.JSONField(default=list)),
        ], options={'constraints': [models.UniqueConstraint(Lower('name'), name='unique_platform_role_casefold')]}),
        migrations.CreateModel(name='PlatformAccount', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('email', models.EmailField(unique=True, max_length=254)),
            ('full_name', models.CharField(max_length=180)),
            ('password_hash', models.CharField(max_length=256)),
            ('active', models.BooleanField(default=True)),
            ('role', models.ForeignKey(on_delete=deletion.PROTECT, to='registry.platformrole')),
        ]),
        migrations.CreateModel(name='PlatformSession', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('expires', models.DateTimeField(db_index=True)),
            ('password_verified_at', models.DateTimeField()),
            ('generation', models.PositiveIntegerField(default=1)),
            ('revoked', models.BooleanField(default=False)),
            ('account', models.ForeignKey(on_delete=deletion.CASCADE, to='registry.platformaccount')),
        ]),
        migrations.CreateModel(name='PlatformCounter', fields=[
            ('key', models.CharField(primary_key=True, max_length=64, serialize=False)),
            ('window', models.BigIntegerField()),
            ('count', models.PositiveIntegerField()),
        ]),
        migrations.CreateModel(name='PlatformAudit', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('actor_email', models.EmailField(max_length=254)),
            ('action', models.CharField(max_length=100)),
            ('resource', models.CharField(max_length=180)),
            ('tenant_id', models.UUIDField(null=True)),
            ('occurred', models.DateTimeField(auto_now_add=True)),
            ('details', models.JSONField(default=dict)),
        ]),
        migrations.CreateModel(name='TenantLifecycleEvent', fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('from_state', models.CharField(max_length=16)),
            ('to_state', models.CharField(max_length=16)),
            ('reason', models.CharField(max_length=500)),
            ('actor_email', models.EmailField(max_length=254)),
            ('occurred', models.DateTimeField(auto_now_add=True)),
            ('idempotency_key', models.CharField(max_length=128)),
            ('request_hash', models.CharField(max_length=64)),
            ('result', models.JSONField(default=dict)),
            ('tenant', models.ForeignKey(on_delete=deletion.PROTECT, to='registry.tenant')),
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant', 'idempotency_key'], name='unique_lifecycle_retry')]}),
    ]
