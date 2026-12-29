"""Pure credential format and scope rules; no Django dependency."""
import hashlib
import hmac
import re
import secrets
from uuid import UUID

SCOPES = frozenset({'feature_flags:read', 'tenant:metering:read'})
MANAGEMENT = frozenset({'tenant:api_keys:read', 'tenant:api_keys:manage', 'service_principals:read', 'service_principals:manage'})
TOKEN = re.compile(r'sk1\.([0-9a-f]{32})\.([0-9a-f]{32})\.([0-9a-f]{64})', re.ASCII)


def issue(tenant, key_id):
    return f'sk1.{tenant.hex}.{key_id.hex}.{secrets.token_hex(32)}'


def parse(raw):
    match = TOKEN.fullmatch(raw) if isinstance(raw, str) else None
    if not match:
        raise ValueError('Invalid credential.')
    return UUID(hex=match[1]), UUID(hex=match[2])


def fingerprint(raw):
    return hashlib.sha256(('school-machine-v1:' + raw).encode('ascii')).hexdigest()


def matches(raw, stored):
    return hmac.compare_digest(fingerprint(raw), stored)


def scopes(values, allowed=SCOPES):
    if not isinstance(values, list) or not values or len(values) > len(SCOPES) or any(type(v) is not str or v not in allowed or v not in SCOPES for v in values):
        raise ValueError('Select explicit supported scopes within your permissions.')
    return sorted(set(values))
