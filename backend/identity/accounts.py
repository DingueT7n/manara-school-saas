from datetime import timedelta
from uuid import uuid4
import secrets
import time
import pyotp
from django.contrib.auth.hashers import make_password
from django.utils import timezone
from django.db import transaction
from rest_framework.exceptions import ValidationError
from registry.models import Membership, Tenant, Selection
from school.models import Account
from tenancy.context import user_scope, active_tenant
from tenancy.router import bound
from .security import digest, new_password, valid_password, secrets_box, rate_limit
from .tokens import issue, denied
from .access import role_named


def lookup_key(field, value):
    return digest(field + ":" + value, "directory")


def create_account(
    field, value, password, role, first, last, owner=False, encoded=None, subject=None
):
    tenant = bound()
    role = role_named(role).name
    encoded = encoded or new_password(password)
    from registry.quotas import guard_account_creation
    guard_account_creation()
    member, _ = Membership.objects.get_or_create(
        tenant=tenant,
        login_key=lookup_key(field, value),
        defaults={"subject": subject or uuid4()},
    )
    if (
        not member.active
        or (subject and member.subject != subject)
        or Account.objects.filter(pk=member.subject).exists()
    ):
        raise ValidationError("Account is unavailable.")
    return Account.objects.create(
        id=member.subject,
        **{field: value},
        password=encoded,
        role=role,
        owner=owner,
        profile={"displayName": f"{first} {last}".strip(), "userName": value},
    )


def verify_factor(user, code):
    if not isinstance(code, str) or not code.isascii() or len(code) > 128:
        return False
    totp = pyotp.TOTP(secrets_box().decrypt(user.mfa_secret.encode()).decode())
    step = int(time.time()) // 30
    for index in (step, step - 1, step + 1):
        if index > user.last_step and secrets.compare_digest(totp.at(index * 30), code):
            user.last_step = index
            user.save(update_fields=["last_step"])
            return True
    hashed = digest(code, "recovery")
    if hashed in user.recovery:
        user.recovery = [v for v in user.recovery if v != hashed]
        user.save(update_fields=["recovery"])
        return True
    return False


def envelope(auth):
    return {
        "requiresTenantSelection": False,
        "selectionToken": None,
        "tenants": None,
        "auth": auth,
    }


def tenant_from_slug(slug):
    t = Tenant.objects.filter(slug=slug).first()
    if not t:
        raise denied()
    return active_tenant(t.id)


def login(field, value, password, code, chosen):
    rate_limit("login:" + field + ":" + value, 24)
    candidates = Membership.objects.filter(
        login_key=lookup_key(field, value), active=True, tenant__state="active"
    ).select_related("tenant")
    if chosen:
        candidates = candidates.filter(tenant__slug=chosen)
    matches = []
    checked = False
    for member in candidates:
        with user_scope(member.tenant_id, member.subject):
            user = (
                Account.objects.select_for_update()
                .filter(id=member.subject, active=True, **{field: value})
                .first()
            )
            if not user:
                continue
            checked = True
            if not valid_password(password, user.password):
                continue
            if user.mfa_enabled and not verify_factor(user, code):
                continue
            if not user.password.startswith("pbkdf2_sha256$"):
                user.password = make_password(password)
                user.save(update_fields=["password"])
            matches.append(
                {
                    "tenantId": str(member.tenant_id),
                    "tenantIdentifier": member.tenant.slug,
                    "tenantName": member.tenant.name or member.tenant.slug,
                    "user": str(user.id),
                    "epoch": user.epoch,
                }
            )
    if not checked:
        make_password(password)
    if not matches:
        from rest_framework.exceptions import AuthenticationFailed

        exc = AuthenticationFailed("Invalid credentials.")
        exc.code = "AUTH_INVALID_CREDENTIALS"
        raise exc
    if len(matches) == 1:
        return finish(matches[0])
    token = str(uuid4())
    Selection.objects.create(
        digest=digest(token, "selection"),
        options=matches,
        expires=timezone.now() + timedelta(minutes=5),
    )
    return {
        "requiresTenantSelection": True,
        "selectionToken": token,
        "auth": None,
        "tenants": [
            {k: m[k] for k in ("tenantId", "tenantIdentifier", "tenantName")}
            for m in matches
        ],
    }


def finish(match):
    with user_scope(match["tenantId"], match["user"]):
        user = (
            Account.objects.select_for_update()
            .filter(id=match["user"], active=True, epoch=match["epoch"])
            .first()
        )
        if not user:
            raise denied()
        return envelope(issue(user))


def select(token, slug):
    with transaction.atomic(using="default"):
        challenge = (
            Selection.objects.select_for_update()
            .filter(digest=digest(token, "selection"), expires__gt=timezone.now())
            .first()
        )
        if not challenge:
            raise denied()
        match = next(
            (m for m in challenge.options if m["tenantIdentifier"] == slug), None
        )
        if not match:
            raise denied()
        challenge.delete()
    return finish(match)
