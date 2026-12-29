"""Human-only configuration and operations, plus independently authenticated ingress."""
import hashlib
import time
from django.conf import settings
from django.core.exceptions import RequestDataTooBig, PermissionDenied as DjangoDenied
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
from django.utils import timezone
from cryptography.fernet import InvalidToken
from rest_framework import serializers as s
from rest_framework.exceptions import NotFound, ValidationError, PermissionDenied
from rest_framework.response import Response
from identity.access import require
from identity.http import selectors
from identity.views import Protected
from identity.machine_views import valid
from registry.models import Tenant
from registry.quotas import entitlements
from school.models import WebhookEndpoint, WebhookDelivery, WebhookIngress, WebhookInbox
from tenancy.context import worker_scope
from tenancy.errors import BoundaryError
from .webhook_rules import destination, MAX_BODY, PROVIDER, verify, decode_inbox
from .webhooks import seal, open_secret, enqueue_test
from .rules import MAX_RETRIES
from .quota_alert_rules import QUOTA_THRESHOLD


class Register(s.Serializer):
    url = s.CharField(max_length=1024)
    secret = s.CharField(min_length=32, max_length=256, trim_whitespace=False, write_only=True)
    eventFilter = s.ChoiceField(choices=['webhook.test', '*', QUOTA_THRESHOLD], default='webhook.test')


class Rotate(s.Serializer):
    newSecret = s.CharField(min_length=32, max_length=256, trim_whitespace=False, write_only=True)
    reason = s.CharField(max_length=200, required=False, allow_blank=True)


class Replay(s.Serializer):
    idempotencyKey = s.CharField(max_length=128)
    reason = s.CharField(max_length=200, required=False, allow_blank=True)


class Ingress(s.Serializer):
    provider = s.RegexField(PROVIDER)
    secret = s.CharField(min_length=32, max_length=256, trim_whitespace=False, write_only=True)
    replayWindowSeconds = s.IntegerField(min_value=30, max_value=900, default=300)


def protect(raw):
    try:
        return seal(raw)
    except (ValueError, UnicodeError):
        raise ValidationError('Webhook encryption is not configured.')


def endpoint_data(row):
    return {'id': row.pk, 'url': row.url, 'eventFilter': row.event_filter, 'isActive': row.active,
            'createdAtUtc': row.created, 'lastDeliveredAtUtc': row.last_delivered, 'secretFingerprint': row.fingerprint}


def delivery_data(row):
    state = 'Delivered' if row.delivered else 'DeadLettered' if row.dead_lettered else 'Processing' if row.lease_until and row.lease_until > timezone.now() else 'Pending'
    return {'deliveryId': row.pk, 'endpointId': row.endpoint_id, 'messageId': row.pk, 'eventType': row.event_type,
            'deliveryStatus': state, 'attemptCount': row.attempts, 'lastResponseStatusCode': row.response_status,
            'lastFailureReason': row.error or None, 'createdAtUtc': row.created, 'lastAttemptAtUtc': row.last_attempt,
            'nextRetryAtUtc': row.available if state == 'Pending' else None, 'deliveredAtUtc': row.delivered,
            'deadLetteredAtUtc': row.dead_lettered, 'replayedFromDeliveryId': row.replayed_from,
            'endpointUrl': None, 'correlationId': None}


def ingress_data(row):
    return {'id': row.pk, 'provider': row.provider, 'replayWindowSeconds': row.replay_window,
            'isActive': row.active, 'createdAtUtc': row.created, 'rotatedAtUtc': row.rotated,
            'secretFingerprint': row.fingerprint}


def locked(model, id):
    row = model.objects.select_for_update().filter(pk=id).first()
    if not row:
        raise NotFound()
    return row


class Webhooks(Protected):
    def collection(self, r, **kw):
        require(r.user, 'webhooks:read' if r.method == 'GET' else 'webhooks:write')
        if r.method == 'GET':
            return Response([endpoint_data(row) for row in WebhookEndpoint.objects.order_by('-created')[:500]])
        data = valid(Register, r.data)
        try:
            destination(data['url'], settings.SCHOOL_WEBHOOK_HOSTS)
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc
        cipher, fingerprint = protect(data['secret'])
        row = WebhookEndpoint.objects.create(url=data['url'], secret_ciphertext=cipher, fingerprint=fingerprint, event_filter=data['eventFilter'])
        return Response(endpoint_data(row))

    def deactivate(self, r, id, **kw):
        require(r.user, 'webhooks:write')
        row = locked(WebhookEndpoint, id)
        row.active = False
        row.save(update_fields=['active'])
        return Response({'success': True})

    def rotate(self, r, id, **kw):
        require(r.user, 'webhooks:write')
        row = locked(WebhookEndpoint, id)
        data = valid(Rotate, r.data)
        row.secret_ciphertext, row.fingerprint = protect(data['newSecret'])
        row.save(update_fields=['secret_ciphertext','fingerprint'])
        return Response({'success': True})

    def test(self, r, id, **kw):
        require(r.user, 'webhooks:write')
        row = locked(WebhookEndpoint, id)
        try:
            delivery = enqueue_test(row)
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc
        return Response(delivery_data(delivery), status=202)

    def deliveries(self, r, **kw):
        require(r.user, 'webhooks:read')
        try:
            take = int(r.query_params.get('take', '50'))
            if not 1 <= take <= 200:
                raise ValueError()
        except ValueError:
            raise ValidationError('take must be between 1 and 200.')
        rows = WebhookDelivery.objects.order_by('-created','-id')
        if r.query_params.get('includeDeadLetters', 'true').lower() == 'false':
            rows = rows.filter(dead_lettered__isnull=True)
        return Response([delivery_data(row) for row in rows[:take]])

    def replay(self, r, deliveryId, **kw):
        require(r.user, 'webhooks:write')
        data = valid(Replay, r.data)
        original = locked(WebhookDelivery, deliveryId)
        if not original.dead_lettered:
            raise ValidationError('Only dead-lettered deliveries can be replayed.')
        if not WebhookEndpoint.objects.filter(pk=original.endpoint_id, active=True).exists():
            raise ValidationError('Endpoint inactive.')
        row, _ = WebhookDelivery.objects.get_or_create(replayed_from=original.pk, replay_key=data['idempotencyKey'],
              defaults={'endpoint_id': original.endpoint_id, 'event_type': original.event_type, 'payload': original.payload,
                        'max_retries': min(MAX_RETRIES, entitlements()['jobRetryLimit'])})
        return Response(delivery_data(row), status=202)


class IngressConfigurations(Protected):
    def collection(self, r, **kw):
        require(r.user, 'webhooks:inbound:manage')
        if r.method == 'GET':
            return Response([ingress_data(row) for row in WebhookIngress.objects.order_by('provider')[:500]])
        data = valid(Ingress, r.data)
        cipher, fingerprint = protect(data['secret'])
        row, created = WebhookIngress.objects.update_or_create(provider=data['provider'], defaults={
            'secret_ciphertext': cipher, 'fingerprint': fingerprint, 'active': True,
            'replay_window': data['replayWindowSeconds'], 'rotated': timezone.now()})
        return Response(ingress_data(row))

    def deactivate(self, r, id, **kw):
        require(r.user, 'webhooks:inbound:manage')
        row = locked(WebhookIngress, id)
        row.active = False
        row.save(update_fields=['active'])
        return Response({'success': True})


@csrf_exempt
@require_POST
def receive(request, tenant, provider):
    # Authenticated solely by an independent tenant/provider HMAC, never a school JWT.
    denied = lambda: JsonResponse({'detail': 'Webhook rejected.'}, status=403)
    if not PROVIDER.fullmatch(provider):
        return denied()
    try:
        selectors(request, {'tenant': tenant})
        placement = Tenant.objects.filter(slug=tenant, state='active').first()
        if placement is None:
            return denied()
        if request.content_type != 'application/json':
            return JsonResponse({'detail': 'JSON required.'}, status=415)
        length = int(request.META.get('CONTENT_LENGTH') or '0')
        if not 0 < length <= MAX_BODY:
            return JsonResponse({'detail': 'Invalid body size.'}, status=413)
        body = request.read(MAX_BODY + 1)
        if len(body) != length:
            return JsonResponse({'detail': 'Invalid body size.'}, status=400)
        message = request.headers.get('X-Webhook-Message-Id', '')
        timestamp = request.headers.get('X-Webhook-Timestamp', '')
        signature = request.headers.get('X-Webhook-Signature', '')
        with worker_scope(placement.pk, placement.version):
            config = WebhookIngress.objects.select_for_update().filter(provider=provider, active=True).first()
            if config is None or not verify(open_secret(config), timestamp, message, body, signature, int(time.time()), config.replay_window):
                return denied()
            payload = decode_inbox(body)
            digest = hashlib.sha256(body).hexdigest()
            row, created = WebhookInbox.objects.get_or_create(provider=provider, message_id=message,
                defaults={'body_digest': digest, 'payload': payload})
            if row.body_digest != digest:
                return JsonResponse({'detail': 'Message ID conflict.'}, status=409)
            return JsonResponse({'accepted': True, 'duplicate': not created, 'inboxMessageId': str(row.pk)}, status=202 if created else 200)
    except (BoundaryError, DjangoDenied, InvalidToken):
        return denied()
    except (ValueError, UnicodeError, RequestDataTooBig, RecursionError):
        return JsonResponse({'detail': 'Invalid webhook request.'}, status=400)
