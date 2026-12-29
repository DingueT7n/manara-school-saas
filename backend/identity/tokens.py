from datetime import timedelta
from uuid import UUID
import jwt
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import AuthenticationFailed
from school.models import Account, LoginSession
from tenancy.context import user_scope
from tenancy.principal import VerifiedSchoolIdentity
from tenancy.router import bound
from .access import permissions, policy, PROFILE
from .security import key


def denied():
    return AuthenticationFailed("Invalid or expired credentials.")


def decode(raw, kind, allow_expired=False):
    if not isinstance(raw, str) or len(raw) > 8192:
        raise denied()
    try:
        data = jwt.decode(
            raw,
            key(kind),
            algorithms=["HS256"],
            issuer="school-identity",
            audience="school-" + kind,
            options={
                "verify_exp": not allow_expired,
                "require": ["exp", "iat", "sid", "tid", "sub", "epoch", "gen"],
            },
        )
        for name in ("sub", "sid", "tid"):
            UUID(data[name])
        return data
    except (jwt.PyJWTError, ValueError, TypeError, AttributeError):
        raise denied()


def session_pair(user, session):
    tenant = bound()
    now = timezone.now()
    common = {
        "iss": "school-identity",
        "sub": str(user.id),
        "sid": str(session.id),
        "tid": str(tenant.id),
        "epoch": user.epoch,
        "gen": session.generation,
        "iat": now,
    }

    def token(kind, end, extra):
        value = jwt.encode(
            {**common, **extra, "aud": "school-" + kind, "exp": end},
            key(kind),
            algorithm="HS256",
        )
        return {"token": value, "expiresAt": end}

    return {
        "tenantId": tenant.id,
        "tenantIdentifier": tenant.slug,
        "tenantName": tenant.name or tenant.slug,
        "userId": user.id,
        "email": user.email,
        "phoneNumber": user.phone,
        "roles": [user.role],
        "permissions": sorted(permissions(user)),
        "jwtToken": token(
            "access",
            min(session.expires, now + timedelta(minutes=15)),
            {"school_role": user.role, "fullName": user.profile.get("displayName", "")},
        ),
        "refreshToken": token("refresh", session.expires, {}),
    }


def issue(user):
    family = LoginSession.objects.create(
        subject=user.id, expires=timezone.now() + timedelta(days=14)
    )
    return session_pair(user, family)


def invalidate(user):
    user.epoch += 1
    user.save()
    LoginSession.objects.filter(subject=user.id, revoked=False).update(revoked=True)


def rotate(refresh, access, selectors):
    ticket = decode(refresh, "refresh")
    old = decode(access, "access", allow_expired=True)
    if any(ticket[k] != old[k] for k in ("sub", "tid", "sid", "gen", "epoch")):
        raise denied()
    with user_scope(ticket["tid"], ticket["sub"], selectors):
        user = (
            Account.objects.select_for_update()
            .filter(id=ticket["sub"], active=True, epoch=ticket["epoch"])
            .first()
        )
        family = (
            LoginSession.objects.select_for_update()
            .filter(
                id=ticket["sid"],
                subject=ticket["sub"],
                revoked=False,
                expires__gt=timezone.now(),
            )
            .first()
        )
        if not user or not family:
            raise denied()
        if ticket["gen"] == family.generation:
            family.generation += 1
            family.save()
            return session_pair(user, family)
        family.revoked = True
        family.save()
    # Commit the replay revocation before signaling failure.
    raise denied()


class BearerAuthentication(BaseAuthentication):
    def authenticate_header(self, request):
        return "Bearer"

    def authenticate(self, request):
        if request.headers.get("X-Api-Key") is not None:
            raise denied()
        parts = get_authorization_header(request).split()
        if not parts:
            return None
        if len(parts) != 2 or parts[0].lower() != b"bearer":
            raise denied()
        try:
            claims = decode(parts[1].decode("ascii"), "access")
        except UnicodeError:
            raise denied()
        principal = VerifiedSchoolIdentity(
            UUID(claims["tid"]),
            UUID(claims["sub"]),
            UUID(claims["sid"]),
            claims["epoch"],
        )
        with user_scope(principal.tenant_id, principal.subject):
            user = self.validate_in_scope(principal)
        return user, principal

    def validate_in_scope(self, p):
        user = (
            Account.objects.select_for_update()
            .filter(pk=p.subject, active=True, epoch=p.epoch)
            .first()
        )
        if (
            not user
            or not LoginSession.objects.filter(
                pk=p.session_id,
                subject=p.subject,
                revoked=False,
                expires__gt=timezone.now(),
            ).exists()
        ):
            raise denied()
        return user

    def check_enrollment(self, user, action):
        if (
            not user.mfa_enabled
            and (permissions(user) - PROFILE)
            and policy()["requireMfaForPrivilegedUsers"]
        ):
            if action not in {"mfa_status", "setup", "enable", "logout"}:
                from rest_framework.exceptions import PermissionDenied

                raise PermissionDenied("Enroll MFA to use privileged operations.")
