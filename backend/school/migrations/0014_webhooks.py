import uuid
import django.utils.timezone
import school.models
from django.db import migrations, models


def base():
    return [('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('tenant_id', models.UUIDField(default=school.models.current_school_id, editable=False, db_index=True))]


class Migration(migrations.Migration):
    dependencies = [('school', '0013_local_outbox')]
    operations = [
        migrations.CreateModel(name='WebhookEndpoint', fields=base() + [
            ('url', models.CharField(max_length=1024)),
            ('secret_ciphertext', models.TextField()),
            ('fingerprint', models.CharField(max_length=64)),
            ('event_filter', models.CharField(max_length=80, default='webhook.test')),
            ('active', models.BooleanField(default=True)),
            ('created', models.DateTimeField(default=django.utils.timezone.now)),
            ('last_delivered', models.DateTimeField(null=True, blank=True))
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant_id', 'id'], name='webhook_endpoint_tenant_key')]}),
        migrations.CreateModel(name='WebhookDelivery', fields=base() + [
            ('endpoint_id', models.UUIDField()),
            ('event_type', models.CharField(max_length=80)),
            ('payload', models.JSONField(default=dict)),
            ('created', models.DateTimeField(default=django.utils.timezone.now)),
            ('available', models.DateTimeField(default=django.utils.timezone.now)),
            ('attempts', models.PositiveIntegerField(default=0)),
            ('max_retries', models.PositiveIntegerField(default=5)),
            ('lease_token', models.UUIDField(null=True, blank=True)),
            ('lease_until', models.DateTimeField(null=True, blank=True)),
            ('last_attempt', models.DateTimeField(null=True, blank=True)),
            ('delivered', models.DateTimeField(null=True, blank=True)),
            ('dead_lettered', models.DateTimeField(null=True, blank=True)),
            ('response_status', models.PositiveIntegerField(null=True, blank=True)),
            ('error', models.CharField(max_length=80, blank=True, default='')),
            ('replayed_from', models.UUIDField(null=True, blank=True)),
            ('replay_key', models.CharField(max_length=128, null=True, blank=True))
        ], options={'indexes': [models.Index(fields=['tenant_id', 'available'], name='webhook_delivery_ready')], 'constraints': [models.UniqueConstraint(fields=['tenant_id', 'id'], name='webhook_delivery_tenant_key'), models.UniqueConstraint(fields=['tenant_id', 'replayed_from', 'replay_key'], name='webhook_replay_once'), models.CheckConstraint(condition=models.Q(delivered__isnull=True) | models.Q(dead_lettered__isnull=True), name='webhook_one_terminal'), models.CheckConstraint(condition=models.Q(lease_token__isnull=True, lease_until__isnull=True) | models.Q(lease_token__isnull=False, lease_until__isnull=False), name='webhook_lease_pair')]}),
        migrations.CreateModel(name='WebhookIngress', fields=base() + [
            ('provider', models.CharField(max_length=63)),
            ('secret_ciphertext', models.TextField()),
            ('fingerprint', models.CharField(max_length=64)),
            ('replay_window', models.PositiveIntegerField(default=300)),
            ('active', models.BooleanField(default=True)),
            ('created', models.DateTimeField(default=django.utils.timezone.now)),
            ('rotated', models.DateTimeField(null=True, blank=True))
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant_id', 'provider'], name='webhook_provider_once')]}),
        migrations.CreateModel(name='WebhookInbox', fields=base() + [
            ('provider', models.CharField(max_length=63)),
            ('message_id', models.CharField(max_length=128)),
            ('body_digest', models.CharField(max_length=64)),
            ('payload', models.JSONField(default=dict)),
            ('received', models.DateTimeField(default=django.utils.timezone.now))
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant_id', 'provider', 'message_id'], name='webhook_inbox_once')]}),
        *[migrations.RunSQL(
            f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY; ALTER TABLE {table} FORCE ROW LEVEL SECURITY; CREATE POLICY school_boundary ON {table} USING (tenant_id = NULLIF(current_setting('school.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting('school.tenant_id', true), '')::uuid)",
            f'DROP POLICY school_boundary ON {table}; ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY; ALTER TABLE {table} DISABLE ROW LEVEL SECURITY',
        ) for table in ('school_webhookendpoint', 'school_webhookdelivery', 'school_webhookingress', 'school_webhookinbox')],
        migrations.RunSQL('ALTER TABLE school_webhookdelivery ADD CONSTRAINT fk_webhook_endpoint_tenant FOREIGN KEY (tenant_id, endpoint_id) REFERENCES school_webhookendpoint (tenant_id, id)', 'ALTER TABLE school_webhookdelivery DROP CONSTRAINT fk_webhook_endpoint_tenant'),
        migrations.RunSQL('ALTER TABLE school_webhookdelivery ADD CONSTRAINT fk_webhook_replay_tenant FOREIGN KEY (tenant_id, replayed_from) REFERENCES school_webhookdelivery (tenant_id, id)', 'ALTER TABLE school_webhookdelivery DROP CONSTRAINT fk_webhook_replay_tenant'),
    ]
