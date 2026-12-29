"""Platform-only JWTs and revocable, rotating session families."""
import hashlib
import hmac
import time
from datetime import timedelta
from uuid import UUID
import jwt
from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.db import connection, transaction
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied, Throttled
from registry.models import PlatformAccount, PlatformSession
from .access import ADMIN


def denied():
    return AuthenticationFailed('Invalid or expired platform credentials.')


def key(kind):
    return hmac.digest(settings.SCHOOL_PLATFORM_SECRET.encode(), ('platform/v1/' + kind).encode(), 'sha256')


def rate_limit(value, limit, seconds=300):
    hashed = hmac.new(key('rate'), value.encode(), hashlib.sha256).hexdigest()
    with connection.cursor() as cur:
        cur.execute('''INSERT INTO registry_platformcounter (key,"window",count) VALUES (%s,%s,1)
            ON CONFLICT (key) DO UPDATE SET count=CASE WHEN registry_platformcounter."window"=EXCLUDED."window"
            THEN registry_platformcounter.count+1 ELSE 1 END, "window"=EXCLUDED."window" RETURNING count''',
                    [hashed, int(time.time()) // seconds])
        if cur.fetchone()[0] > limit:
            raise Throttled(seconds)


def reject_tenant(request):
    if 'X-Tenant' in request.headers or 'tenantId' in request.query_params or 'tenantIdentifier' in request.query_params:
        # tenantId is legitimate on some future platform query filters; this increment has none.
        raise PermissionDenied('Platform identity must not use a school selector.')


def decode(raw, kind, expired=False):
    if not isinstance(raw, str) or len(raw) > 8192:
        raise denied()
    try:
        claims = jwt.decode(raw, key(kind), algorithms=['HS256'], issuer='school-platform',
                            audience='platform-' + kind, options={'verify_exp': not expired,
                            'require': ['exp', 'iat', 'sub', 'sid', 'gen', 'token_type']})
        UUID(claims['sub']); UUID(claims['sid'])
        if claims['token_type'] != 'platform' or type(claims['gen']) is not int or any(k in claims for k in ('tid','tenantId','tenant')):
            raise ValueError('Wrong identity plane')
        return claims
    except (jwt.PyJWTError, TypeError, ValueError, AttributeError):
        raise denied()


def pair(account, session):
    now = timezone.now()
    def token(kind, expires):
        claims = {'iss': 'school-platform', 'aud': 'platform-' + kind, 'sub': str(account.pk),
                  'sid': str(session.pk), 'gen': session.generation, 'token_type': 'platform',
                  'iat': now, 'exp': expires, 'platform_password_verified_at': int(session.password_verified_at.timestamp())}
        return {'token': jwt.encode(claims, key(kind), algorithm='HS256'), 'expiresAt': expires}
    return {'userId': account.pk, 'email': account.email, 'tenantId': None, 'tenantIdentifier': None,
            'roles': [account.role_id], 'permissions': account.role.permissions,
            'jwtToken': token('access', min(now + timedelta(minutes=15), session.expires)),
            'refreshToken': token('refresh', session.expires)}


@transaction.atomic
def login(email, password):
    account = PlatformAccount.objects.select_for_update().filter(email=email, active=True).first()
    if not account:
        make_password(password)  # comparable hashing work for unknown accounts
        raise denied()
    if not check_password(password, account.password_hash):
        raise denied()
    now = timezone.now()
    session = PlatformSession.objects.create(account=account, password_verified_at=now, expires=now + timedelta(hours=8))
    return pair(account, session)


def refresh(raw, old):
    claims = decode(raw, 'refresh')
    access = decode(old, 'access', expired=True)
    if any(claims[k] != access[k] for k in ('sub', 'sid', 'gen')):
        raise denied()
    with transaction.atomic():
        account = PlatformAccount.objects.select_for_update().filter(pk=claims['sub'], active=True).first()
        session = PlatformSession.objects.select_for_update().filter(pk=claims['sid'], account_id=claims['sub'], revoked=False, expires__gt=timezone.now()).first()
        if not account or not session:
            raise denied()
        if session.generation == claims['gen']:
            session.generation += 1
            session.save(update_fields=['generation'])
            return pair(account, session)
        session.revoked = True
        session.save(update_fields=['revoked'])
    raise denied()


class PlatformAuthentication(BaseAuthentication):
    def authenticate_header(self, request):
        return 'Bearer'

    def authenticate(self, request):
        reject_tenant(request)
        parts = get_authorization_header(request).split()
        if not parts:
            return None
        if len(parts) != 2 or parts[0].lower() != b'bearer':
            raise denied()
        try:
            claims = decode(parts[1].decode('ascii'), 'access')
        except UnicodeError:
            raise denied()
        session = PlatformSession.objects.select_related('account__role').filter(pk=claims['sid'], account_id=claims['sub'],
                    generation=claims['gen'], revoked=False, expires__gt=timezone.now(), account__active=True).first()
        if not session:
            raise denied()
        return session.account, session


def require(request, permission=None, sensitive=False):
    user = request.user
    if user.role_id != ADMIN and (sensitive or not permission or permission not in user.role.permissions):
        raise PermissionDenied('Platform permission required.')
    if sensitive and not timedelta(0) <= timezone.now() - request.auth.password_verified_at < timedelta(minutes=5):
        raise PermissionDenied('Recent platform password verification required.')
