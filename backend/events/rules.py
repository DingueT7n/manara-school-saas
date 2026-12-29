"""Pure retry and notification cursor rules."""
from datetime import datetime
from uuid import UUID

MAX_RETRIES = 20


def retry_delay(attempts):
    if type(attempts) is not int or attempts < 1:
        raise ValueError('Attempts must be positive.')
    return min(3600, 5 * 2 ** min(attempts - 1, 10))


def exhausted(attempts, max_retries):
    return attempts > max_retries


def cursor_values(value):
    if not isinstance(value, dict) or set(value) != {'tenant', 'subject', 'created', 'id'}:
        raise ValueError('Invalid notification cursor.')
    created = datetime.fromisoformat(value['created'])
    if created.tzinfo is None or created.utcoffset() is None:
        raise ValueError('Invalid notification timestamp.')
    return UUID(value['tenant']), UUID(value['subject']), created, UUID(value['id'])
