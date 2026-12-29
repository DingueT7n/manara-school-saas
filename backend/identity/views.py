import secrets
import pyotp
from django.conf import settings
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.viewsets import ViewSet, ViewSetMixin
from school.models import LoginSession
from tenancy.context import _transaction
from tenancy.views import SchoolAPIView
from . import accounts, tickets
from .access import PROFILE, assignable, require, policy, permissions
from .http import selectors
from .security import (
    string,
    email,
    phone,
    rate_limit,
    new_password,
    valid_password,
    secrets_box,
    digest,
    uuid_value,
)
from .tokens import invalidate, rotate, issue

OK = {"message": "Operation successful"}


class AnonymousIdentity(ViewSet):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get_authenticate_header(self, request):
        return "Bearer"

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        rate_limit("public-ip:" + request.META.get("REMOTE_ADDR", "unknown"), 120)
        if request.method == "POST" and not isinstance(request.data, dict):
            raise ValidationError("Expected an object.")

    def school(self, request, required=True, body=False):
        slug = string(request.data, "tenantIdentifier", 63) if body else None
        values = selectors(request, self.kwargs, slug)
        if required and not values:
            raise ValidationError("A school selector is required.")
        return values[0] if values else None

    def login_email(self, r, **kw):
        return Response(
            accounts.login(
                "email",
                email(r.data),
                string(r.data, "password"),
                r.headers.get("X-MFA-Code"),
                self.school(r, False),
            )
        )

    def login_phone(self, r, **kw):
        result = accounts.login(
            "phone",
            phone(r.data),
            string(r.data, "password"),
            r.headers.get("X-MFA-Code"),
            self.school(r),
        )
        return Response(result["auth"])

    def select_tenant(self, r, **kw):
        return Response(
            accounts.select(
                str(uuid_value(r.data.get("selectionToken"))), self.school(r, body=True)
            )
        )

    def refresh(self, r, **kw):
        return Response(
            rotate(
                string(r.data, "refreshToken", 8192),
                string(r.data, "expiredAccessToken", 8192),
                selectors(r, kw),
            )
        )

    def register_phone(self, r, **kw):
        if not settings.SCHOOL_PHONE_REGISTRATION:
            raise NotFound()
        with _transaction(accounts.tenant_from_slug(self.school(r))):
            accounts.create_account(
                "phone",
                phone(r.data),
                string(r.data, "password"),
                "Unverified",
                string(r.data, "firstName"),
                string(r.data, "lastName"),
            )
        return Response(OK)

    def start_ticket(self, r, purpose, slug):
        address = email(r.data)
        rate_limit("mail:" + purpose + address, 5)
        tickets.recover(address, slug, purpose)
        return Response({"accepted": True, "token": None}, status=202)

    def forgot(self, r, **kw):
        return self.start_ticket(r, "reset", self.school(r, False))

    def send_confirmation(self, r, **kw):
        return self.start_ticket(r, "confirm", self.school(r, body=True))

    def complete_ticket(self, r, purpose):
        with _transaction(accounts.tenant_from_slug(self.school(r, body=True))):
            tickets.redeem(
                purpose,
                string(r.data, "token"),
                email(r.data),
                r.data.get("newPassword"),
            )
        return Response(status=204)

    def reset(self, r, **kw):
        return self.complete_ticket(r, "reset")

    def confirm(self, r, **kw):
        return self.complete_ticket(r, "confirm")

    def accept(self, r, **kw):
        with _transaction(accounts.tenant_from_slug(self.school(r, body=True))):
            ticket = tickets.fetch("invite", string(r.data, "token"))
            user = accounts.create_account(
                "email",
                ticket.email,
                string(r.data, "password"),
                ticket.role,
                string(r.data, "firstName"),
                string(r.data, "lastName"),
            )
            ticket.consumed = timezone.now()
            ticket.save()
            return Response(accounts.envelope(issue(user)))


class Protected(ViewSetMixin, SchoolAPIView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method in {"POST", "PUT", "PATCH"} and not isinstance(
            request.data, dict
        ):
            raise ValidationError("Expected an object.")
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            rate_limit(
                "member:" + str(self.school.id) + ":" + str(request.user.id), 120
            )


class MemberIdentity(Protected):
    def register(self, r, **kw):
        require(r.user, "users:manage")
        accounts.create_account(
            "email",
            email(r.data),
            string(r.data, "password"),
            assignable(r.user, r.data.get("role")).name,
            string(r.data, "firstName"),
            string(r.data, "lastName"),
        )
        return Response(OK)

    def password(self, r, **kw):
        require(r.user, "profile:password:change")
        if not valid_password(string(r.data, "currentPassword"), r.user.password):
            raise PermissionDenied()
        value = string(r.data, "newPassword")
        if value != r.data.get("confirmNewPassword"):
            raise ValidationError("Passwords must match.")
        r.user.password = new_password(value)
        invalidate(r.user)
        from events.outbox import password_changed
        password_changed(r.user.pk)
        return Response(OK)

    def logout(self, r, **kw):
        LoginSession.objects.filter(id=r.auth.session_id, subject=r.user.id).update(
            revoked=True
        )
        return Response(OK)

    def mfa_status(self, r, **kw):
        return Response({"enabled": r.user.mfa_enabled})

    def setup(self, r, **kw):
        if r.user.mfa_enabled:
            raise ValidationError("MFA is already enabled.")
        secret = pyotp.random_base32()
        r.user.mfa_secret = secrets_box().encrypt(secret.encode()).decode()
        r.user.save(update_fields=["mfa_secret"])
        return Response(
            {
                "enabled": False,
                "sharedKey": secret,
                "authenticatorUri": pyotp.TOTP(secret).provisioning_uri(
                    str(r.user.email or r.user.phone), issuer_name=self.school.slug
                ),
            }
        )

    def enable(self, r, **kw):
        if (
            r.user.mfa_enabled
            or not r.user.mfa_secret
            or not accounts.verify_factor(r.user, string(r.data, "code", 12))
        ):
            raise ValidationError("Invalid MFA enrollment.")
        codes = [secrets.token_hex(8) for _ in range(10)]
        r.user.mfa_enabled = True
        r.user.recovery = [digest(c, "recovery") for c in codes]
        invalidate(r.user)
        return Response({"enabled": True, "recoveryCodes": codes})

    def disable(self, r, **kw):
        if not valid_password(string(r.data, "password"), r.user.password):
            raise PermissionDenied()
        if policy()["requireMfaForPrivilegedUsers"] and (permissions(r.user) - PROFILE):
            raise PermissionDenied()
        r.user.mfa_enabled = False
        r.user.mfa_secret = ""
        r.user.last_step = -1
        r.user.recovery = []
        invalidate(r.user)
        return Response(status=204)
