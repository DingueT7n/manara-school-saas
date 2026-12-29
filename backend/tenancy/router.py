from contextvars import ContextVar

from django.core.exceptions import PermissionDenied

current = ContextVar("school_tenant", default=None)


def bound():
    value = current.get()
    if value is None:
        raise PermissionDenied("An active school context is required.")
    return value


class Router:
    def db_for_read(self, model, **hints):
        if model._meta.app_label == "school":
            return bound().node
        return "default"

    db_for_write = db_for_read

    def allow_relation(self, left, right, **hints):
        if "school" in (left._meta.app_label, right._meta.app_label):
            tenant = bound()
            return all(
                obj._meta.app_label == "school"
                and obj.tenant_id == tenant.id
                and obj._state.db in (None, tenant.node)
                for obj in (left, right)
            )
        return left._state.db == right._state.db

    def allow_migrate(self, db, app_label, **hints):
        return (db == "default" and app_label == "registry") or (
            db.startswith("ddl_") and app_label == "school"
        )
