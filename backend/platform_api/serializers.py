from rest_framework import serializers as s
from .access import PERMISSIONS


class Login(s.Serializer):
    email = s.EmailField(max_length=254)
    password = s.CharField(max_length=256, trim_whitespace=False)


class Refresh(s.Serializer):
    refreshToken = s.CharField(max_length=8192)
    expiredAccessToken = s.CharField(max_length=8192)


class PlanInput(s.Serializer):
    code = s.CharField(max_length=32)
    name = s.CharField(max_length=128)
    monthlyPrice = s.DecimalField(max_digits=12, decimal_places=2, min_value=0)
    maxUsers = s.IntegerField(min_value=-1, max_value=2147483647)
    allowIsolatedDb = s.BooleanField()
    requestsPerMinute = s.IntegerField(min_value=1, max_value=2147483647, default=600)
    burstRequests = s.IntegerField(min_value=0, max_value=2147483647, default=0)
    jobRetryLimit = s.IntegerField(min_value=0, max_value=2147483647, default=10)


class SubscriptionUpdate(s.Serializer):
    planId = s.UUIDField()
    endsAt = s.DateTimeField(allow_null=True, required=False, default=None)


class SubscriptionInput(SubscriptionUpdate):
    tenantId = s.UUIDField()
    startedAt = s.DateTimeField(allow_null=True, required=False, default=None)


class FlagInput(s.Serializer):
    isEnabled = s.BooleanField()


class LifecycleInput(s.Serializer):
    reason = s.CharField(max_length=500)
    idempotencyKey = s.CharField(max_length=128)
    expectedUpdatedUtc = s.DateTimeField()
    recreateDatabaseIfMissing = s.BooleanField(default=False, required=False)


class RolePermissions(s.Serializer):
    permissions = s.ListField(child=s.ChoiceField(choices=PERMISSIONS), max_length=len(PERMISSIONS))


class RoleInput(RolePermissions):
    name = s.RegexField(r'^Platform\.[A-Za-z0-9._-]{1,71}$', max_length=80)


class RoleAssignment(s.Serializer):
    role = s.RegexField(r'^Platform\.[A-Za-z0-9._-]{1,71}$', max_length=80)


class StaffInput(RoleAssignment):
    email = s.EmailField(max_length=254)
    fullName = s.CharField(max_length=180)
    password = s.CharField(min_length=12, max_length=256, trim_whitespace=False)

    def validate_password(self, value):
        if value.isdecimal():
            raise s.ValidationError('Password cannot consist only of digits.')
        return value


class Page(s.Serializer):
    page = s.IntegerField(min_value=1, max_value=10000, default=1)
    pageSize = s.IntegerField(min_value=1, max_value=100, default=50)
    search = s.CharField(max_length=180, allow_blank=True, default='')
