from django.core.exceptions import PermissionDenied


class BoundaryError(PermissionDenied):
    def __init__(self, status, code, title, detail):
        super().__init__(detail)
        self.status = status
        self.code = code
        self.title = title
