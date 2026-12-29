from rest_framework.response import Response

from identity.views import Protected
from .dashboard_queries import dashboard_overview
from .print_reports import school_now


class Dashboard(Protected):
    def overview(self, request, **kwargs):
        return Response(dashboard_overview(request.user, school_now().date()))
