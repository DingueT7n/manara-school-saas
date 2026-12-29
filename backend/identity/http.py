from uuid import uuid4
from django.http.request import split_domain_port
from django.conf import settings
from rest_framework.exceptions import ValidationError
from rest_framework.views import exception_handler
from tenancy.errors import BoundaryError


def selectors(request, kwargs, body_slug=None):
    domain, _ = split_domain_port(request.get_host().lower())
    values = [
        v.strip().lower()
        for v in (
            kwargs.get("tenant"),
            request.headers.get("X-Tenant"),
            settings.TENANT_HOSTS.get(domain),
            body_slug,
        )
        if isinstance(v, str)
    ]
    if len(set(values)) > 1:
        raise BoundaryError(
            400,
            "TENANT_SELECTOR_CONFLICT",
            "Conflicting tenant selectors",
            "The school selectors disagree.",
        )
    return values


def problem_handler(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        return None
    status = getattr(exc, "status", response.status_code)
    original = response.data
    code = getattr(exc, "code", None) or getattr(
        exc, "default_code", "permission_denied"
    )
    request = context["request"]
    response.status_code = status
    response.content_type = "application/problem+json"
    response.data = {
        "status": status,
        "type": "about:blank",
        "code": code,
        "title": getattr(exc, "title", "Request failed"),
        "errorType": "Tenancy" if isinstance(exc, BoundaryError) else "Identity",
        "detail": str(
            original.get("detail", "Invalid request.")
            if isinstance(original, dict)
            else "Invalid request."
        ),
        "traceId": uuid4().hex,
        "instance": f"{request.method} {request.path}",
        "language": "en",
    }
    if isinstance(exc, ValidationError):
        response.data["fieldErrors"] = original
    return response
