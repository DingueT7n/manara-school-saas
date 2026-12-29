import uuid

from django.db import models
from django.utils import timezone

from tenancy.router import bound


def current_school_id():
    return bound().id


class TenantRow(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant_id = models.UUIDField(
        default=current_school_id, editable=False, db_index=True
    )

    class Meta:
        abstract = True


class Configuration(TenantRow):
    values = models.JSONField(default=dict)
    security = models.JSONField(default=dict)
    quota_alerts = models.JSONField(default=dict)
    quota_alert_state = models.JSONField(default=dict)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["tenant_id"], name="single_school_configuration"
            )
        ]


class Group(TenantRow):
    details = models.JSONField(default=dict)
    created = models.DateTimeField(default=timezone.now)
    name = models.CharField(max_length=150)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["tenant_id", "id"], name="group_tenant_key")
        ]


class Student(TenantRow):
    photo = models.BinaryField(null=True)
    photo_id = models.UUIDField(null=True, unique=True)
    account = models.ForeignKey(
        "Account", null=True, on_delete=models.PROTECT, db_constraint=False
    )
    qlevel = models.ForeignKey(
        "Reference",
        null=True,
        related_name="qstudents",
        on_delete=models.PROTECT,
        db_constraint=False,
    )
    slevel = models.ForeignKey(
        "Reference",
        null=True,
        related_name="sstudents",
        on_delete=models.PROTECT,
        db_constraint=False,
    )
    first = models.CharField(max_length=128, default="")
    last = models.CharField(max_length=128, default="")
    active = models.BooleanField(default=True)
    created = models.DateTimeField(default=timezone.now)
    details = models.JSONField(default=dict)

    code = models.CharField(max_length=64)
    # Migration 0002 adds the physical composite FK (tenant_id, group_id).
    group = models.ForeignKey(
        Group, null=True, on_delete=models.PROTECT, db_constraint=False
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["tenant_id", "account"], name="linked_student"
            ),
            models.UniqueConstraint(
                fields=["tenant_id", "code"], name="school_student_code"
            ),
            models.UniqueConstraint(
                fields=["tenant_id", "id"], name="student_tenant_key"
            ),
        ]


class Account(TenantRow):
    email = models.EmailField(null=True)
    phone = models.CharField(max_length=32, null=True)
    password = models.CharField(max_length=256)
    role = models.CharField(max_length=64)
    owner = models.BooleanField(default=False)
    active = models.BooleanField(default=True)
    confirmed = models.BooleanField(default=False)
    epoch = models.PositiveIntegerField(default=1)
    profile = models.JSONField(default=dict)
    preferences = models.JSONField(default=dict)
    photo = models.BinaryField(null=True)
    mfa_secret = models.TextField(default="")
    mfa_enabled = models.BooleanField(default=False)
    last_step = models.BigIntegerField(default=-1)
    recovery = models.JSONField(default=list)

    @property
    def is_authenticated(self):
        return True

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["tenant_id", "id"], name="account_tenant_key"
            ),
            models.UniqueConstraint(
                fields=["tenant_id", "email"], name="account_tenant_email"
            ),
            models.UniqueConstraint(
                fields=["tenant_id", "phone"], name="account_tenant_phone"
            ),
        ]


class LoginSession(TenantRow):
    subject = models.UUIDField()
    generation = models.PositiveIntegerField(default=0)
    created = models.DateTimeField(auto_now_add=True)
    last_used = models.DateTimeField(auto_now=True)
    expires = models.DateTimeField()
    revoked = models.BooleanField(default=False)


class IdentityTicket(TenantRow):
    purpose = models.CharField(max_length=16)
    delivery = models.TextField(default="")
    digest = models.CharField(max_length=64)
    email = models.EmailField()
    subject = models.UUIDField(null=True)
    role = models.CharField(max_length=64, default="")
    epoch = models.PositiveIntegerField(default=0)
    created = models.DateTimeField(auto_now_add=True)
    expires = models.DateTimeField()
    consumed = models.DateTimeField(null=True)
    revoked = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["tenant_id", "purpose", "digest"], name="scoped_ticket"
            )
        ]


class SchoolRole(TenantRow):
    name = models.CharField(max_length=64)
    permissions = models.JSONField(default=list)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["tenant_id", "name"], name="school_role_name"
            )
        ]


def school_fk(model, **kwargs):
    return models.ForeignKey(
        model, on_delete=models.PROTECT, db_constraint=False, **kwargs
    )


def tenant_unique(*fields, name):
    return models.UniqueConstraint(fields=["tenant_id", *fields], name=name)


class Teacher(TenantRow):
    photo = models.BinaryField(null=True)
    photo_id = models.UUIDField(null=True, unique=True)
    account = school_fk(Account, null=True)
    name = models.CharField(max_length=160)
    active = models.BooleanField(default=True)
    details = models.JSONField(default=dict)
    created = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            tenant_unique("id", name="teacher_tenant_key"),
            tenant_unique("account", name="linked_teacher"),
        ]


class Assignment(TenantRow):
    group = school_fk(Group, related_name="assignments")
    teacher = school_fk(Teacher, related_name="assignments")
    primary = models.BooleanField(default=False)
    attendance = models.BooleanField(default=False)
    assessments = models.BooleanField(default=False)
    sessions = models.BooleanField(default=False)

    class Meta:
        constraints = [
            tenant_unique("group", "teacher", name="one_group_assignment"),
            models.UniqueConstraint(
                fields=["tenant_id", "group"],
                condition=models.Q(primary=True),
                name="one_primary_teacher",
            ),
        ]


class Lesson(TenantRow):
    subject = models.ForeignKey(
        "Reference",
        on_delete=models.PROTECT,
        db_constraint=False,
        null=True,
        related_name="lessons",
    )
    group = school_fk(Group, related_name="lessons")
    teacher = school_fk(Teacher, null=True)
    weekday = models.PositiveSmallIntegerField()
    start = models.TimeField()
    minutes = models.PositiveSmallIntegerField(default=60)
    details = models.JSONField(default=dict)
    created = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [tenant_unique("id", name="lesson_tenant_key")]


class Occurrence(TenantRow):
    lesson = school_fk(Lesson, related_name="occurrences")
    date = models.DateField()
    cancelled = models.BooleanField(default=False)
    start = models.TimeField(null=True)
    minutes = models.PositiveSmallIntegerField(null=True)
    teacher = school_fk(Teacher, null=True)
    notes = models.TextField(null=True)

    class Meta:
        constraints = [tenant_unique("lesson", "date", name="one_dated_lesson")]


class Mark(TenantRow):
    lesson = school_fk(Lesson, related_name="marks")
    student = school_fk(Student, related_name="marks")
    date = models.DateField()
    status = models.CharField(max_length=1)
    actor = school_fk(Account)
    progress = models.JSONField(default=list)
    legacy = models.JSONField(default=dict)
    revision = models.CharField(max_length=64)
    created = models.DateTimeField(default=timezone.now)
    modified = models.DateTimeField(null=True)
    removed = models.BooleanField(default=False)

    class Meta:
        constraints = [
            tenant_unique("lesson", "date", "student", name="one_student_mark")
        ]


class SchoolRecord(TenantRow):
    created = models.DateTimeField(default=timezone.now)
    modified = models.DateTimeField(null=True)
    retired = models.BooleanField(default=False)

    class Meta:
        abstract = True


class Reference(SchoolRecord):
    family = models.CharField(max_length=20)
    code = models.CharField(max_length=64)
    name = models.CharField(max_length=180)
    details = models.JSONField(default=dict)

    class Meta:
        constraints = [
            tenant_unique("id", name="reference_tenant_key"),
            tenant_unique("family", "code", name="reference_code"),
        ]


class Exam(SchoolRecord):
    group = school_fk(Group)
    title = models.CharField(max_length=200)
    kind = models.CharField(max_length=100)
    date = models.DateField(null=True)
    maximum = models.DecimalField(max_digits=10, decimal_places=2)

    class Meta:
        constraints = [tenant_unique("id", name="exam_tenant_key")]


class Score(SchoolRecord):
    exam = school_fk(Exam, related_name="scores")
    student = school_fk(Student, related_name="scores")
    value = models.DecimalField(max_digits=10, decimal_places=2)
    notes = models.TextField(null=True)

    class Meta:
        constraints = [tenant_unique("exam", "student", name="exam_score_student")]


class Fee(SchoolRecord):
    student = school_fk(Student, related_name="fees")
    month = models.CharField(max_length=80)
    status = models.CharField(max_length=12, default="pending")
    pay_date = models.DateField(null=True)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    method = models.CharField(max_length=100, null=True)


class Discipline(SchoolRecord):
    student = school_fk(Student, related_name="discipline")
    lesson = school_fk(Lesson, null=True)
    actor = school_fk(Account)
    date = models.DateField()
    punishment = models.CharField(max_length=300)
    method = models.CharField(max_length=200)
    reason = models.TextField()
    notes = models.TextField(null=True)


class AcademicRecord(SchoolRecord):
    student = school_fk(Student, related_name="academic_records")
    level = school_fk(Reference)
    year = models.CharField(max_length=32)
    current = models.BooleanField(default=False)
    notes = models.TextField(null=True)

    class Meta:
        constraints = [
            tenant_unique("id", name="academic_record_key"),
            models.UniqueConstraint(
                fields=["tenant_id", "student", "year"],
                condition=models.Q(retired=False),
                name="one_academic_year",
            ),
            models.UniqueConstraint(
                fields=["tenant_id", "student"],
                condition=models.Q(current=True, retired=False),
                name="one_current_academic_record",
            ),
        ]


class Grade(SchoolRecord):
    record = school_fk(AcademicRecord, related_name="grades")
    subject = school_fk(Reference, related_name="grades")
    term = models.PositiveSmallIntegerField()
    value = models.DecimalField(max_digits=10, decimal_places=2)
    maximum = models.DecimalField(max_digits=10, decimal_places=2)
    weight = models.DecimalField(max_digits=8, decimal_places=2)
    notes = models.TextField(null=True)

    class Meta:
        constraints = [
            tenant_unique("record", "subject", "term", name="one_term_grade")
        ]


class ServicePrincipal(TenantRow):
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=500, blank=True, default='')
    allowed_scopes = models.JSONField(default=list)
    active = models.BooleanField(default=True)
    created = models.DateTimeField(default=timezone.now)
    expires = models.DateTimeField(null=True, blank=True)
    last_authenticated = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['tenant_id', 'id'], name='machine_principal_tenant_key'),
            models.UniqueConstraint(fields=['tenant_id', 'name'], name='machine_principal_name'),
        ]


class TenantApiKey(TenantRow):
    name = models.CharField(max_length=100)
    principal = models.ForeignKey(ServicePrincipal, null=True, blank=True, on_delete=models.PROTECT, db_constraint=False)
    prefix = models.CharField(max_length=80)
    secret_hash = models.CharField(max_length=64)
    scopes = models.JSONField(default=list)
    created_by = models.UUIDField()
    created = models.DateTimeField(default=timezone.now)
    expires = models.DateTimeField(null=True, blank=True)
    revoked = models.DateTimeField(null=True, blank=True)
    last_used = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tenant_id', 'name'], name='machine_api_key_name')]


class OutboxEvent(TenantRow):
    event_type = models.CharField(max_length=80)
    payload = models.JSONField(default=dict)
    occurred = models.DateTimeField(default=timezone.now)
    available = models.DateTimeField(default=timezone.now)
    attempts = models.PositiveIntegerField(default=0)
    max_retries = models.PositiveIntegerField(default=5)
    processed = models.DateTimeField(null=True, blank=True)
    dead_lettered = models.DateTimeField(null=True, blank=True)
    error = models.CharField(max_length=80, blank=True, default='')

    class Meta:
        indexes = [models.Index(fields=['tenant_id', 'available', 'occurred'], name='outbox_ready_idx', condition=models.Q(processed__isnull=True, dead_lettered__isnull=True))]
        constraints = [models.UniqueConstraint(fields=['tenant_id', 'id'], name='outbox_tenant_event_key'), models.CheckConstraint(condition=models.Q(processed__isnull=True) | models.Q(dead_lettered__isnull=True), name='outbox_one_terminal_state')]


class OutboxReceipt(TenantRow):
    event_id = models.UUIDField()
    consumer = models.CharField(max_length=80)
    completed = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tenant_id', 'event_id', 'consumer'], name='outbox_consumer_once')]


class Notification(TenantRow):
    subject = models.UUIDField()
    event_id = models.UUIDField()
    title = models.CharField(max_length=160)
    body = models.CharField(max_length=500)
    created = models.DateTimeField(default=timezone.now)
    is_read = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tenant_id', 'subject', 'event_id'], name='notification_event_once')]
        indexes = [models.Index(fields=['tenant_id', 'subject', '-created', '-id'], name='notification_cursor_idx')]


class WebhookEndpoint(TenantRow):
    url = models.CharField(max_length=1024)
    secret_ciphertext = models.TextField()
    fingerprint = models.CharField(max_length=64)
    event_filter = models.CharField(max_length=80, default='webhook.test')
    active = models.BooleanField(default=True)
    created = models.DateTimeField(default=timezone.now)
    last_delivered = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tenant_id', 'id'], name='webhook_endpoint_tenant_key')]


class WebhookDelivery(TenantRow):
    endpoint_id = models.UUIDField()
    event_type = models.CharField(max_length=80)
    payload = models.JSONField(default=dict)
    created = models.DateTimeField(default=timezone.now)
    available = models.DateTimeField(default=timezone.now)
    attempts = models.PositiveIntegerField(default=0)
    max_retries = models.PositiveIntegerField(default=5)
    lease_token = models.UUIDField(null=True, blank=True)
    lease_until = models.DateTimeField(null=True, blank=True)
    last_attempt = models.DateTimeField(null=True, blank=True)
    delivered = models.DateTimeField(null=True, blank=True)
    dead_lettered = models.DateTimeField(null=True, blank=True)
    response_status = models.PositiveIntegerField(null=True, blank=True)
    error = models.CharField(max_length=80, blank=True, default='')
    replayed_from = models.UUIDField(null=True, blank=True)
    replay_key = models.CharField(max_length=128, null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=['tenant_id', 'available'], name='webhook_delivery_ready')]
        constraints = [models.UniqueConstraint(fields=['tenant_id', 'id'], name='webhook_delivery_tenant_key'),
                       models.UniqueConstraint(fields=['tenant_id', 'replayed_from', 'replay_key'], name='webhook_replay_once'),
                       models.CheckConstraint(condition=models.Q(delivered__isnull=True) | models.Q(dead_lettered__isnull=True), name='webhook_one_terminal'),
                       models.CheckConstraint(condition=(models.Q(lease_token__isnull=True, lease_until__isnull=True) | models.Q(lease_token__isnull=False, lease_until__isnull=False)), name='webhook_lease_pair')]


class WebhookIngress(TenantRow):
    provider = models.CharField(max_length=63)
    secret_ciphertext = models.TextField()
    fingerprint = models.CharField(max_length=64)
    replay_window = models.PositiveIntegerField(default=300)
    active = models.BooleanField(default=True)
    created = models.DateTimeField(default=timezone.now)
    rotated = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tenant_id', 'provider'], name='webhook_provider_once')]


class WebhookInbox(TenantRow):
    provider = models.CharField(max_length=63)
    message_id = models.CharField(max_length=128)
    body_digest = models.CharField(max_length=64)
    payload = models.JSONField(default=dict)
    received = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tenant_id', 'provider', 'message_id'], name='webhook_inbox_once')]
