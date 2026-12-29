"""Durable external deliveries. Never perform network I/O in a school transaction."""
from dataclasses import dataclass
from datetime import timedelta
from hashlib import sha256
from uuid import uuid4
import time

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.db.models import Q
from django.utils import timezone
from registry.quotas import entitlements
from school.models import WebhookDelivery, WebhookEndpoint
from .outbox import require_transaction
from .rules import MAX_RETRIES, exhausted, retry_delay
from .webhook_rules import encode, signature
from .webhook_transport import send

LEASE_SECONDS = 120


def cipher():
    try:
        return Fernet(settings.SCHOOL_WEBHOOK_KEY.encode('ascii'))
    except (ValueError, TypeError, UnicodeError) as exc:
        raise ValueError('Webhook encryption key is not configured.') from exc


def seal(secret):
    return cipher().encrypt(secret.encode('utf-8')).decode('ascii'), sha256(secret.encode('utf-8')).hexdigest()[:16]


def open_secret(row):
    return cipher().decrypt(row.secret_ciphertext.encode('ascii')).decode('utf-8')


def enqueue_test(endpoint):
    require_transaction()
    if not endpoint.active:
        raise ValueError('Endpoint inactive.')
    return WebhookDelivery.objects.create(endpoint_id=endpoint.pk, event_type='webhook.test',
        payload={'eventType': 'webhook.test', 'message': 'SchoolSaaS test event'},
        max_retries=min(MAX_RETRIES, entitlements()['jobRetryLimit']))


@dataclass(frozen=True)
class Claim:
    id: object
    token: object
    endpoint_id: object
    url: str
    ciphertext: str
    event_type: str
    body: bytes
    tenant_id: object


def claim_one():
    tenant = require_transaction()
    now = timezone.now()
    row = (WebhookDelivery.objects.select_for_update(skip_locked=True)
           .filter(tenant_id=tenant.pk, delivered__isnull=True, dead_lettered__isnull=True, available__lte=now)
           .filter(Q(lease_until__isnull=True) | Q(lease_until__lte=now))
           .order_by('available', 'id').first())
    if row is None:
        return None
    endpoint = WebhookEndpoint.objects.filter(pk=row.endpoint_id, active=True).first()
    if endpoint is None or exhausted(row.attempts, row.max_retries):
        row.dead_lettered = now
        row.error = 'inactive_endpoint' if endpoint is None else 'lease_expired_budget'
        row.lease_until = row.lease_token = None
        row.save(update_fields=['dead_lettered','error','lease_until','lease_token'])
        return 'dead_lettered'
    try:
        body = encode(row.payload)
    except (ValueError, TypeError, RecursionError):
        row.dead_lettered = now
        row.error = 'invalid_payload'
        row.lease_until = row.lease_token = None
        row.save(update_fields=['dead_lettered','error','lease_until','lease_token'])
        return 'dead_lettered'
    row.attempts += 1
    row.last_attempt = now
    row.lease_token = uuid4()
    row.lease_until = now + timedelta(seconds=LEASE_SECONDS)
    row.save(update_fields=['attempts','last_attempt','lease_token','lease_until'])
    return Claim(row.pk, row.lease_token, endpoint.pk, endpoint.url, endpoint.secret_ciphertext,
                 row.event_type, body, tenant.pk)


def dispatch(claim):
    # The caller must exit worker_scope before invoking this function.
    from tenancy.router import current
    if current.get() is not None:
        raise RuntimeError('External delivery must not run inside a school scope.')
    try:
        secret = cipher().decrypt(claim.ciphertext.encode('ascii')).decode('utf-8')
        stamp = str(int(time.time()))
        headers = {'Content-Type': 'application/json', 'X-Webhook-Event': claim.event_type,
                   'X-Webhook-Message-Id': str(claim.id), 'X-Webhook-Idempotency-Key': str(claim.id),
                   'X-Webhook-Tenant-Id': str(claim.tenant_id), 'X-Webhook-Timestamp': stamp,
                   'X-Webhook-Signature': signature(secret, stamp, str(claim.id), claim.body)}
        status = send(claim.url, settings.SCHOOL_WEBHOOK_HOSTS, claim.body, headers)
        return status, '' if 200 <= status < 300 else 'remote_http_error'
    except (ValueError, InvalidToken):
        return None, 'configuration_or_target_error'
    except Exception:
        return None, 'transport_error'


def finish(claim, status, error):
    tenant = require_transaction()
    now = timezone.now()
    if tenant.pk != claim.tenant_id:
        raise ValueError('Wrong delivery tenant.')
    row = WebhookDelivery.objects.select_for_update().filter(pk=claim.id, lease_token=claim.token,
                lease_until__gt=now, delivered__isnull=True, dead_lettered__isnull=True).first()
    if row is None:
        return 'stale_lease'
    row.lease_token = row.lease_until = None
    row.response_status = status
    row.error = error
    if status is not None and 200 <= status < 300 and not error:
        row.delivered = now
        WebhookEndpoint.objects.filter(pk=row.endpoint_id).update(last_delivered=now)
        result = 'delivered'
    elif exhausted(row.attempts, row.max_retries):
        row.dead_lettered = now
        result = 'dead_lettered'
    else:
        row.available = now + timedelta(seconds=retry_delay(row.attempts))
        result = 'retry'
    row.save(update_fields=['lease_token','lease_until','response_status','error','delivered','dead_lettered','available'])
    return result
