"""Dependency-free rules, tested even without a running database."""
import re
from dataclasses import dataclass

API_REQUESTS = 'quota:api_requests_per_minute'
USERS = 'quota:tenant_users'
UNLIMITED = -1


def metric_key(value):
    if not isinstance(value, str) or not re.fullmatch(r'[a-z][a-z0-9_:.-]{0,127}', value.strip().lower()):
        raise ValueError('Invalid metric key.')
    return value.strip().lower()


@dataclass(frozen=True)
class Limit:
    value: int = UNLIMITED
    window: int | None = None
    overridden: bool = False

    def exceeded(self, usage, quantity=1):
        return self.value >= 0 and usage + quantity > self.value


def resolve_limit(base, override):
    # Retain the plan's window when changing only its limit.
    return base if override is None else Limit(override, base.window, True)


def refill(tokens, last_minute, minute, rpm, capacity):
    return min(capacity, tokens + max(0, minute - last_minute) * rpm)
