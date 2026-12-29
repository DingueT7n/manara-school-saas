from contextlib import ExitStack
from uuid import uuid4

from django.conf import settings
from django.db import transaction
from django.http.request import split_domain_port
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.response import Response
from rest_framework.views import APIView

from .context import user_scope
from .errors import BoundaryError


from .principal import VerifiedSchoolIdentity


class SchoolAPIView(APIView):
    """Authentication backends must supply a verified identity as request.auth."""

    def dispatch(self, *args, **kwargs):
        with ExitStack() as stack:
            self._school_stack = stack
            self.school = None
            response = super().dispatch(*args, **kwargs)
            if self.school is not None and response.status_code >= 400:
                transaction.set_rollback(True, using=self.school.node)
            if response.streaming:
                raise RuntimeError(
                    "School querysets must be consumed inside their transaction."
                )
            return response

    def handle_exception(self, exc):
        if isinstance(exc, BoundaryError):
            anchors = {
                400: "400-bad-request",
                403: "403-forbidden",
                409: "409-conflict",
            }
            response = Response(
                {
                    "type": "https://datatracker.ietf.org/doc/html/rfc9110#name-"
                    + anchors[exc.status],
                    "status": exc.status,
                    "code": exc.code,
                    "title": exc.title,
                    "detail": str(exc),
                    "instance": f"{self.request.method} {self.request.path}",
                    "traceId": uuid4().hex,
                    "language": "en",
                    "errorType": "Tenancy",
                },
                status=exc.status,
                content_type="application/problem+json",
            )
            response.exception = True
            return response
        return super().handle_exception(exc)

    def perform_authentication(self, request):
        super().perform_authentication(request)
        identity = request.auth
        if (
            not request.user
            or not request.user.is_authenticated
            or not isinstance(identity, VerifiedSchoolIdentity)
        ):
            raise AuthenticationFailed("A verified school identity is required.")
        if str(request.user.pk) != str(identity.subject):
            raise AuthenticationFailed(
                "School subject does not match the authenticated user."
            )
        selectors = [
            v
            for v in (self.kwargs.get("tenant"), request.headers.get("X-Tenant"))
            if v is not None
        ]
        host, _ = split_domain_port(request.get_host().lower())
        if host in settings.TENANT_HOSTS:
            selectors.append(settings.TENANT_HOSTS[host])
        if len({s.strip().lower() for s in selectors}) > 1:
            raise BoundaryError(
                400,
                "TENANT_SELECTOR_CONFLICT",
                "Conflicting tenant selectors",
                "The school selectors disagree.",
            )
        self.school = self._school_stack.enter_context(
            user_scope(identity.tenant_id, identity.subject, selectors)
        )
        validator = getattr(request.successful_authenticator, "validate_in_scope", None)
        if validator:
            request.user = validator(identity)
            request.successful_authenticator.check_enrollment(
                request.user, getattr(self, "action", None)
            )

        # Charge authenticated, tenant-resolved requests even if the later handler fails.
        # Logout is deliberately exempt so a throttled school can still revoke sessions.
        if getattr(self, 'action', None) != 'logout' and request.method != 'OPTIONS':
            from registry.quotas import admit_request
            admit_request()
