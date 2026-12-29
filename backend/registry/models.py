import uuid

from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone


class Tenant(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.SlugField(unique=True, max_length=63)
    name = models.CharField(max_length=180, default="")
    node = models.CharField(max_length=24)
    mode = models.CharField(max_length=10)
    state = models.CharField(max_length=16, default="provisioning")
    step = models.CharField(max_length=24, default="reserved")
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["node"],
                condition=models.Q(mode="dedicated"),
                name="one_school_per_dedicated_node",
            ),
            models.CheckConstraint(
                condition=models.Q(mode__in=["shared", "dedicated"]), name="valid_mode"
            ),
            models.CheckConstraint(
                condition=models.Q(state__in=["provisioning", "active", "suspended", "locked", "archived"]),
                name="valid_school_state",
            ),
        ]


class Membership(models.Model):
    # Directory projection. Tenant-local credentials and roles belong to Phase 3.
    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE)
    login_key = models.CharField(max_length=64, null=True, db_index=True)
    subject = models.UUIDField()
    active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["tenant", "subject"], name="one_directory_membership"
            ),
            models.UniqueConstraint(
                fields=["tenant", "login_key"], name="unique_directory_login"
            ),
        ]


class Selection(models.Model):
    digest = models.CharField(primary_key=True, max_length=64)
    options = models.JSONField()
    expires = models.DateTimeField(db_index=True)


class AuthCounter(models.Model):
    key = models.CharField(primary_key=True, max_length=64)
    window = models.BigIntegerField()
    count = models.PositiveIntegerField()


class SubscriptionPlan(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=128)
    monthly_price = models.DecimalField(max_digits=12, decimal_places=2)
    max_users = models.IntegerField()
    allow_isolated_db = models.BooleanField(default=False)
    requests_per_minute = models.PositiveIntegerField(default=600)
    burst_requests = models.IntegerField(default=0)
    job_retry_limit = models.PositiveIntegerField(default=10)
    created = models.DateTimeField(auto_now_add=True)
    updated = models.DateTimeField(auto_now=True)


class TenantSubscription(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant = models.ForeignKey(Tenant, on_delete=models.PROTECT)
    plan = models.ForeignKey(SubscriptionPlan, on_delete=models.PROTECT)
    started_at = models.DateTimeField()
    ends_at = models.DateTimeField(null=True, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.CheckConstraint(
            condition=models.Q(ends_at__isnull=True) | models.Q(ends_at__gt=models.F('started_at')),
            name='subscription_valid_dates',
        )]
        indexes = [models.Index(fields=['tenant', 'started_at'], name='subscription_tenant_start')]


class TenantFeatureFlag(models.Model):
    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE)
    feature_key = models.CharField(max_length=128)
    is_enabled = models.BooleanField(default=False)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tenant', 'feature_key'], name='unique_tenant_feature')]


class PlatformRole(models.Model):
    name = models.CharField(primary_key=True, max_length=80)
    permissions = models.JSONField(default=list)

    class Meta:
        constraints = [models.UniqueConstraint(Lower("name"), name="unique_platform_role_casefold")]


class PlatformAccount(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=180)
    password_hash = models.CharField(max_length=256)
    role = models.ForeignKey(PlatformRole, on_delete=models.PROTECT)
    active = models.BooleanField(default=True)

    @property
    def is_authenticated(self):
        return True


class PlatformSession(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    account = models.ForeignKey(PlatformAccount, on_delete=models.CASCADE)
    expires = models.DateTimeField(db_index=True)
    password_verified_at = models.DateTimeField()
    generation = models.PositiveIntegerField(default=1)
    revoked = models.BooleanField(default=False)


class PlatformCounter(models.Model):
    key = models.CharField(primary_key=True, max_length=64)
    window = models.BigIntegerField()
    count = models.PositiveIntegerField()


class PlatformAudit(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor_email = models.EmailField()
    action = models.CharField(max_length=100)
    resource = models.CharField(max_length=180)
    tenant_id = models.UUIDField(null=True)
    occurred = models.DateTimeField(auto_now_add=True)
    details = models.JSONField(default=dict)


class TenantLifecycleEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant = models.ForeignKey(Tenant, on_delete=models.PROTECT)
    from_state = models.CharField(max_length=16)
    to_state = models.CharField(max_length=16)
    reason = models.CharField(max_length=500)
    actor_email = models.EmailField()
    occurred = models.DateTimeField(auto_now_add=True)
    idempotency_key = models.CharField(max_length=128)
    request_hash = models.CharField(max_length=64)
    result = models.JSONField(default=dict)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tenant', 'idempotency_key'], name='unique_lifecycle_retry')]


class PlanQuota(models.Model):
    plan = models.ForeignKey(SubscriptionPlan, on_delete=models.CASCADE)
    metric_key = models.CharField(max_length=128)
    limit = models.BigIntegerField()
    window_seconds = models.PositiveIntegerField(null=True, blank=True)
    description = models.CharField(max_length=500, blank=True, default='')
    created = models.DateTimeField(auto_now_add=True)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['plan', 'metric_key'], name='unique_plan_metric'),
                       models.CheckConstraint(condition=models.Q(limit__gte=-1), name='plan_quota_valid_limit'),
                       models.CheckConstraint(condition=models.Q(window_seconds__isnull=True) | models.Q(window_seconds__gt=0), name='plan_quota_valid_window')]


class TenantQuotaOverride(models.Model):
    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE)
    metric_key = models.CharField(max_length=128)
    override_limit = models.BigIntegerField()
    reason = models.CharField(max_length=500, blank=True, default='')
    expires = models.DateTimeField(null=True, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tenant', 'metric_key'], name='unique_tenant_metric'),
                       models.CheckConstraint(condition=models.Q(override_limit__gte=-1), name='override_quota_valid_limit')]


class MeteringEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant = models.ForeignKey(Tenant, on_delete=models.PROTECT)
    metric_key = models.CharField(max_length=128)
    quantity = models.PositiveBigIntegerField()
    occurred = models.DateTimeField(default=timezone.now)
    idempotency_key = models.CharField(max_length=128)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['tenant', 'metric_key', 'idempotency_key'], name='unique_metering_event'),
                       models.CheckConstraint(condition=models.Q(quantity__gt=0), name='metering_positive_quantity')]
        indexes = [models.Index(fields=['tenant', 'metric_key', 'occurred'], name='metering_tenant_metric_time')]


class RateBucket(models.Model):
    tenant = models.OneToOneField(Tenant, primary_key=True, on_delete=models.PROTECT)
    tokens = models.PositiveIntegerField()
    minute = models.BigIntegerField()
