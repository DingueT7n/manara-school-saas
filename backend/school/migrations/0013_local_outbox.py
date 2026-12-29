import uuid
import django.utils.timezone
import school.models
from django.db import migrations, models


def base():
    return [
        ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
        ('tenant_id', models.UUIDField(default=school.models.current_school_id, editable=False, db_index=True)),
    ]


class Migration(migrations.Migration):
    dependencies = [('school', '0012_machine_credentials')]
    operations = [
        migrations.CreateModel(name='OutboxEvent', fields=base() + [
            ('event_type', models.CharField(max_length=80)), ('payload', models.JSONField(default=dict)),
            ('occurred', models.DateTimeField(default=django.utils.timezone.now)),
            ('available', models.DateTimeField(default=django.utils.timezone.now)),
            ('attempts', models.PositiveIntegerField(default=0)), ('max_retries', models.PositiveIntegerField(default=5)),
            ('processed', models.DateTimeField(null=True, blank=True)), ('dead_lettered', models.DateTimeField(null=True, blank=True)),
            ('error', models.CharField(max_length=80, blank=True, default='')),
        ], options={'indexes': [models.Index(fields=['tenant_id','available','occurred'], name='outbox_ready_idx', condition=models.Q(processed__isnull=True, dead_lettered__isnull=True))],
                     'constraints': [models.UniqueConstraint(fields=['tenant_id','id'], name='outbox_tenant_event_key'), models.CheckConstraint(condition=models.Q(processed__isnull=True) | models.Q(dead_lettered__isnull=True), name='outbox_one_terminal_state')]}),
        migrations.CreateModel(name='OutboxReceipt', fields=base() + [
            ('event_id', models.UUIDField()), ('consumer', models.CharField(max_length=80)),
            ('completed', models.DateTimeField(default=django.utils.timezone.now)),
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant_id','event_id','consumer'], name='outbox_consumer_once')]}),
        migrations.CreateModel(name='Notification', fields=base() + [
            ('subject', models.UUIDField()), ('event_id', models.UUIDField()), ('title', models.CharField(max_length=160)),
            ('body', models.CharField(max_length=500)), ('created', models.DateTimeField(default=django.utils.timezone.now)),
            ('is_read', models.BooleanField(default=False)),
        ], options={'constraints': [models.UniqueConstraint(fields=['tenant_id','subject','event_id'], name='notification_event_once')],
                     'indexes': [models.Index(fields=['tenant_id','subject','-created','-id'], name='notification_cursor_idx')]}),
        *[migrations.RunSQL(
            f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY; ALTER TABLE {table} FORCE ROW LEVEL SECURITY; CREATE POLICY school_boundary ON {table} USING (tenant_id = NULLIF(current_setting('school.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting('school.tenant_id', true), '')::uuid)",
            f'DROP POLICY school_boundary ON {table}; ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY; ALTER TABLE {table} DISABLE ROW LEVEL SECURITY',
        ) for table in ('school_outboxevent','school_outboxreceipt','school_notification')],
        *[migrations.RunSQL(
            f'ALTER TABLE {table} ADD CONSTRAINT {constraint} FOREIGN KEY (tenant_id, event_id) REFERENCES school_outboxevent (tenant_id, id)',
            f'ALTER TABLE {table} DROP CONSTRAINT {constraint}',
        ) for table, constraint in (('school_outboxreceipt','fk_receipt_tenant_event'), ('school_notification','fk_notification_tenant_event'))],
    ]
