"""Pure wire, destination and retry rules (no Django or network dependencies)."""
import hashlib
import hmac
import ipaddress
import json
import math
import re
from urllib.parse import urlsplit

MAX_BODY = 65536
PROVIDER = re.compile(r'[a-z0-9][a-z0-9_-]{0,62}\Z')
MESSAGE_ID = re.compile(r'[A-Za-z0-9_-]{1,128}\Z')


def destination(url, allowed_hosts):
    if not isinstance(url, str) or len(url) > 1024 or any(ord(c) < 33 or ord(c) > 126 for c in url) or '\\' in url:
        raise ValueError('Invalid webhook URL.')
    parts = urlsplit(url)
    host = parts.hostname
    if (parts.scheme != 'https' or not host or host not in allowed_hosts or
            parts.netloc.lower() not in {host, host + ':443'} or parts.fragment or parts.query or '?' in url or '#' in url):
        raise ValueError('Only approved HTTPS hosts on port 443, without query or fragment, are permitted.')
    if not re.fullmatch(r'[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?', host) or '.' not in host:
        raise ValueError('Invalid DNS hostname.')
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return host, parts.path or '/'
    raise ValueError('IP literal not permitted.')


def public_address(raw):
    ip = ipaddress.ip_address(raw)
    if isinstance(ip, ipaddress.IPv6Address) and (ip.scope_id or any(ip in ipaddress.ip_network(net) for net in ('64:ff9b::/96', '64:ff9b:1::/48'))):
        return False
    return ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_loopback or ip.is_link_local or getattr(ip, 'ipv4_mapped', None) or getattr(ip, 'sixtofour', None) or getattr(ip, 'teredo', None))


def encode(payload):
    raw = json.dumps(payload, sort_keys=True, separators=(',', ':'), ensure_ascii=True, allow_nan=False).encode('ascii')
    if len(raw) > MAX_BODY:
        raise ValueError('Payload too large.')
    return raw


def signature(secret, timestamp, message_id, body):
    return hmac.new(secret.encode('utf-8'), f'{timestamp}.{message_id}.'.encode('ascii') + body, hashlib.sha256).hexdigest()


def verify(secret, timestamp, message_id, body, supplied, now, window):
    if not (re.fullmatch(r'[0-9]{1,12}', timestamp) and MESSAGE_ID.fullmatch(message_id) and re.fullmatch(r'[a-fA-F0-9]{64}', supplied)):
        return False
    return len(body) <= MAX_BODY and abs(now - int(timestamp)) <= window and hmac.compare_digest(signature(secret, timestamp, message_id, body), supplied.lower())


def decode_inbox(body):
    # PostgreSQL JSONB rejects NUL and unpaired Unicode surrogate code points.
    def text_ok(value):
        if '\x00' in value:
            raise ValueError('NUL is not permitted.')
        value.encode('utf-8', errors='strict')

    def check(value, depth=0):
        if depth > 32:
            raise ValueError('JSON nesting too deep.')
        if isinstance(value, dict):
            for k, v in value.items():
                text_ok(k)
                check(v, depth+1)
        elif isinstance(value, list):
            for v in value:
                check(v, depth+1)
        elif isinstance(value, str):
            text_ok(value)
        elif isinstance(value, float) and not math.isfinite(value):
            raise ValueError('Non-finite number.')

    if len(body) > MAX_BODY:
        raise ValueError('Payload too large.')
    result = json.loads(body.decode('utf-8'))
    if not isinstance(result, dict):
        raise ValueError('JSON object required.')
    check(result)
    return result
