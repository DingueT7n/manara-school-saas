from datetime import timedelta
import secrets
from urllib.parse import urlencode, urlsplit
from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from registry.models import Membership
from school.models import Account, IdentityTicket
from tenancy.context import user_scope
from tenancy.router import bound
from .accounts import lookup_key
from .security import digest, secrets_box, new_password
from .tokens import invalidate


def mint(purpose, email, role="", account=None):
    raw = secrets.token_urlsafe(40)
    row = IdentityTicket.objects.create(
        purpose=purpose,
        email=email,
        role=role,
        subject=account.id if account else None,
        epoch=account.epoch if account else 0,
        digest=digest(raw, purpose),
        expires=timezone.now() + timedelta(minutes=30 if account else 4320),
        delivery=secrets_box().encrypt(raw.encode()).decode() if account else "",
    )
    return row, raw


def recover(email, slug, purpose):
    query = Membership.objects.filter(
        active=True, tenant__state="active", login_key=lookup_key("email", email)
    )
    if slug:
        query = query.filter(tenant__slug=slug)
    for member in query:
        with user_scope(member.tenant_id, member.subject):
            account = (
                Account.objects.select_for_update()
                .filter(id=member.subject, active=True, email=email)
                .first()
            )
            if account and not (purpose == "confirm" and account.confirmed):
                mint(purpose, email, account=account)


def fetch(purpose, raw, email=None):
    query = IdentityTicket.objects.select_for_update().filter(
        purpose=purpose,
        digest=digest(raw, purpose),
        consumed__isnull=True,
        revoked__isnull=True,
        expires__gt=timezone.now(),
    )
    if email:
        query = query.filter(email=email)
    row = query.first()
    if not row:
        raise ValidationError("Invalid or expired token.")
    return row


def redeem(purpose, raw, email, password):
    # Same lock order as authenticated password changes.
    account = (
        Account.objects.select_for_update().filter(email=email, active=True).first()
    )
    row = fetch(purpose, raw, email)
    if not account or row.subject != account.id or row.epoch != account.epoch:
        raise ValidationError("Invalid or expired token.")
    if purpose == "reset":
        account.password = new_password(password)
        invalidate(account)
        from events.outbox import password_changed
        password_changed(account.pk)
    else:
        account.confirmed = True
        account.save(update_fields=["confirmed"])
    row.consumed = timezone.now()
    row.delivery = ""
    row.save()


def deliver_one():
    row = (
        IdentityTicket.objects.select_for_update(skip_locked=True)
        .filter(consumed__isnull=True, revoked__isnull=True, expires__gt=timezone.now())
        .exclude(delivery="")
        .order_by("created")
        .first()
    )
    if not row:
        return False
    raw = secrets_box().decrypt(row.delivery.encode()).decode()
    base = settings.SCHOOL_ACCOUNT_URL.rstrip("/")
    if urlsplit(base).scheme != "https":
        raise ValueError(
            "Configure SCHOOL_ACCOUNT_URL with the public HTTPS portal origin."
        )
    path = "/reset-password" if row.purpose == "reset" else "/confirm-email"
    query = urlencode(
        {
            "tenantIdentifier": bound().slug,
            "tenantName": bound().name or bound().slug,
            "email": row.email,
            "token": raw,
        }
    )
    send_mail(
        "School account " + row.purpose,
        f"School: {bound().slug}\n{base}{path}#{query}",
        settings.DEFAULT_FROM_EMAIL,
        [row.email],
        fail_silently=False,
    )
    row.delivery = ""
    row.save(update_fields=["delivery"])
    return True
