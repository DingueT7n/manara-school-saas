import base64
import hashlib
import hmac
import re
import struct
import time
from uuid import UUID
from cryptography.fernet import Fernet
from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.core.validators import validate_email
from django.core.exceptions import ValidationError as DjangoError
from django.db import connection
from rest_framework.exceptions import ValidationError, Throttled


def key(purpose):
    return hmac.digest(
        settings.SCHOOL_IDENTITY_SECRET.encode(),
        ("schools/v1/" + purpose).encode(),
        "sha256",
    )


def digest(value, purpose):
    return hmac.new(key(purpose), value.encode(), "sha256").hexdigest()


def secrets_box():
    return Fernet(base64.urlsafe_b64encode(key("mfa-at-rest")))


def string(data, name, maxlen=256):
    value = data.get(name)
    if not isinstance(value, str) or not value.strip() or len(value) > maxlen:
        raise ValidationError({name: "A valid value is required."})
    return value


def email(data):
    value = string(data, "email", 254).strip().lower()
    try:
        validate_email(value)
    except DjangoError:
        raise ValidationError({"email": "Invalid email address."})
    return value


def phone(data):
    value = string(data, "phoneNumber", 32).strip()
    if not re.fullmatch(r"\+?[0-9]{7,15}", value):
        raise ValidationError({"phoneNumber": "Invalid phone number."})
    return value


def uuid_value(value):
    try:
        return UUID(str(value))
    except (ValueError, TypeError):
        raise ValidationError("Expected a UUID.")


def new_password(value):
    if not isinstance(value, str) or not 10 <= len(value) <= 256 or value.isdecimal():
        raise ValidationError(
            "Use a password of 10 to 256 characters with more than digits."
        )
    return make_password(value)


def valid_password(raw, encoded):
    if encoded.startswith("pbkdf2_sha256$"):
        return check_password(raw, encoded)
    parts = legacy_components(encoded)
    if parts is None:
        return False
    alg, iterations, salt, expected = parts
    return hmac.compare_digest(
        expected,
        hashlib.pbkdf2_hmac(alg, raw.encode(), salt, iterations, len(expected)),
    )


def legacy_components(encoded):
    # Legacy SchoolSaas custom PBKDF2 and ASP.NET Identity V2/V3 blobs.
    if re.fullmatch(r"[a-fA-F0-9]{64}-[a-fA-F0-9]{32}", encoded):
        expected, salt = map(bytes.fromhex, encoded.split("-"))
        alg, iterations = "sha512", 500000
    else:
        try:
            blob = base64.b64decode(encoded, validate=True)
            if len(blob) == 49 and blob[0] == 0:
                alg, iterations, salt, expected = "sha1", 1000, blob[1:17], blob[17:]
            elif len(blob) >= 45 and blob[0] == 1:
                prf, iterations, length = struct.unpack(">III", blob[1:13])
                if prf > 2 or not 1 <= iterations <= 2000000 or not 16 <= length <= 64:
                    return None
                alg = ("sha1", "sha256", "sha512")[prf]
                salt, expected = blob[13 : 13 + length], blob[13 + length :]
                if not 16 <= len(expected) <= 64:
                    return None
            else:
                return None
        except (ValueError, struct.error):
            return None
    return alg, iterations, salt, expected


def rate_limit(value, limit, seconds=300):
    window = int(time.time()) // seconds
    with connection.cursor() as cur:
        cur.execute(
            """INSERT INTO registry_authcounter (key,"window",count) VALUES (%s,%s,1)
          ON CONFLICT (key) DO UPDATE SET count=CASE WHEN registry_authcounter."window"=EXCLUDED."window"
          THEN registry_authcounter.count+1 ELSE 1 END, "window"=EXCLUDED."window" RETURNING count""",
            [digest(value, "rate"), window],
        )
        if cur.fetchone()[0] > limit:
            raise Throttled(seconds)
