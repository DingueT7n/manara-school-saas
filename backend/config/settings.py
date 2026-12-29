import json
import os
import re

from django.core.exceptions import ImproperlyConfigured

SECRET_KEY = os.environ["SCHOOL_SECRET"]
DEBUG = False
ALLOWED_HOSTS = os.environ.get("SCHOOL_HOSTS", "localhost,127.0.0.1").split(",")
INSTALLED_APPS = ["registry", "school", "rest_framework"]
MIDDLEWARE = [
    "config.middleware.private_api_responses",
    "django.middleware.security.SecurityMiddleware",
]
ROOT_URLCONF = "config.urls"
USE_TZ = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "UNAUTHENTICATED_USER": None,
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
}
NODES = json.loads(os.environ["SCHOOL_NODES"])
if (
    not isinstance(NODES, dict)
    or not NODES
    or not all(
        re.fullmatch(r"[a-z][a-z0-9_]{0,23}", key)
        and key not in {"control", "default"}
        and not key.startswith("ddl_")
        and mode in ("shared", "dedicated")
        for key, mode in NODES.items()
    )
):
    raise ImproperlyConfigured("Invalid operator placement manifest")


def database(slot):
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": "school_" + slot,
        "USER": "school_app_" + slot,
        "PASSWORD": os.environ["SCHOOL_PASSWORD_" + slot.upper()],
        "HOST": os.environ["PGHOST"],
        "PORT": os.environ.get("PGPORT", "5432"),
        "OPTIONS": {
            "pool": {
                "min_size": 0,
                "max_size": int(os.environ.get("SCHOOL_POOL_SIZE", "4")),
                "timeout": 10,
            }
        },
    }


DATABASES = {"default": database("control"), **{key: database(key) for key in NODES}}
DATABASE_ROUTERS = ["tenancy.router.Router"]

# Exact, operator-verified DNS names. Other allowed hosts act as neutral API hosts.
TENANT_HOSTS = json.loads(os.environ.get("SCHOOL_TENANT_HOSTS", "{}"))
if not isinstance(TENANT_HOSTS, dict) or any(
    host != host.lower() or host not in ALLOWED_HOSTS or not isinstance(slug, str)
    for host, slug in TENANT_HOSTS.items()
):
    raise ImproperlyConfigured("School hostname must be an explicitly allowed host")

SCHOOL_PHONE_REGISTRATION = os.environ.get("SCHOOL_PHONE_REGISTRATION", "1") == "1"
EMAIL_BACKEND = os.environ.get(
    "SCHOOL_EMAIL_BACKEND", "django.core.mail.backends.smtp.EmailBackend"
)
EMAIL_HOST = os.environ.get("SCHOOL_SMTP_HOST", "localhost")
EMAIL_PORT = int(os.environ.get("SCHOOL_SMTP_PORT", "587"))
EMAIL_USE_TLS = os.environ.get("SCHOOL_SMTP_TLS", "1") == "1"
EMAIL_HOST_USER = os.environ.get("SCHOOL_SMTP_USER", "")
EMAIL_HOST_PASSWORD = os.environ.get("SCHOOL_SMTP_PASSWORD", "")
EMAIL_TIMEOUT = 10
DEFAULT_FROM_EMAIL = os.environ.get("SCHOOL_FROM_EMAIL", "accounts@localhost")
SCHOOL_ACCOUNT_URL = os.environ.get("SCHOOL_ACCOUNT_URL", "")
REST_FRAMEWORK["DEFAULT_AUTHENTICATION_CLASSES"] = [
    "identity.tokens.BearerAuthentication"
]
REST_FRAMEWORK["EXCEPTION_HANDLER"] = "identity.http.problem_handler"

SCHOOL_IDENTITY_SECRET = os.environ.get("SCHOOL_IDENTITY_SECRET", SECRET_KEY)

# Opt-in external webhook delivery; exact DNS allowlist, no default destinations.
SCHOOL_WEBHOOK_HOSTS = frozenset(h.strip().lower() for h in os.environ.get('SCHOOL_WEBHOOK_HOSTS', '').split(',') if h.strip())
SCHOOL_WEBHOOK_KEY = os.environ.get('SCHOOL_WEBHOOK_KEY', '')
