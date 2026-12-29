"""Privileged lifecycle operations. Runtime services never load the owner settings."""

import os
import re
from contextlib import contextmanager

import psycopg
from django.conf import settings
from django.core.management import CommandError, call_command
from django.db import connections, transaction
from django.utils import timezone
from psycopg import sql

from registry.models import Tenant
from school.models import Configuration
from tenancy.context import _transaction


def owner_session():
    if "ddl_" + next(iter(settings.NODES)) not in settings.DATABASES:
        raise CommandError("Run provisioning with --settings=config.maintenance")
    return psycopg.connect(
        dbname=os.environ.get("SCHOOL_MAINT_DB", "postgres"),
        user=os.environ["SCHOOL_OWNER"],
        password=os.environ["SCHOOL_OWNER_PASSWORD"],
        host=os.environ["PGHOST"],
        port=os.environ.get("PGPORT", "5432"),
        autocommit=True,
    )


@contextmanager
def lock(conn, key):
    conn.execute("SELECT pg_advisory_lock(hashtextextended(%s, 0))", (key,))
    try:
        yield
    finally:
        conn.execute("SELECT pg_advisory_unlock(hashtextextended(%s, 0))", (key,))


def ensure_database(conn, slot):
    name, role = "school_" + slot, "school_app_" + slot
    db, app = sql.Identifier(name), sql.Identifier(role)
    row = conn.execute(
        "SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin, "
        "EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) "
        "FROM pg_roles r WHERE rolname=%s",
        (role,),
    ).fetchone()
    if row is None:
        conn.execute(
            sql.SQL("CREATE ROLE {} LOGIN PASSWORD {}").format(
                app, sql.Literal(os.environ["SCHOOL_PASSWORD_" + slot.upper()])
            )
        )
    elif row != (False, False, False, False, False, True, False):
        raise CommandError(
            "Existing runtime role has unexpected attributes or memberships"
        )
    owner = conn.execute(
        "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname=%s", (name,)
    ).fetchone()
    if owner is None:
        conn.execute(sql.SQL("CREATE DATABASE {} ALLOW_CONNECTIONS false").format(db))
    elif owner[0] != os.environ["SCHOOL_OWNER"]:
        raise CommandError("Unexpected database owner")
    conn.execute(sql.SQL("REVOKE ALL ON DATABASE {} FROM PUBLIC").format(db))
    conn.execute(sql.SQL("GRANT CONNECT ON DATABASE {} TO {}").format(db, app))
    conn.execute(sql.SQL("ALTER DATABASE {} ALLOW_CONNECTIONS true").format(db))


def migrate_registry():
    with owner_session() as admin, lock(admin, "school:database:control"):
        ensure_database(admin, "control")
        call_command(
            "migrate", "registry", database="default", verbosity=0, interactive=False
        )
        with connections["default"].cursor() as cur:
            cur.execute("REVOKE CREATE ON SCHEMA public FROM PUBLIC")
            cur.execute("GRANT USAGE ON SCHEMA public TO school_app_control")
            cur.execute(
                "GRANT SELECT ON registry_tenant, registry_membership TO school_app_control"
            )

            cur.execute(
                "GRANT SELECT ON registry_subscriptionplan, registry_tenantsubscription, registry_tenantfeatureflag TO school_app_control"
            )

            cur.execute("GRANT SELECT ON registry_planquota, registry_tenantquotaoverride TO school_app_control")
            cur.execute("GRANT SELECT, INSERT ON registry_meteringevent TO school_app_control")
            cur.execute("GRANT SELECT, INSERT, UPDATE ON registry_ratebucket TO school_app_control")

            cur.execute("GRANT INSERT ON registry_membership TO school_app_control")
            cur.execute(
                "GRANT USAGE ON SEQUENCE registry_membership_id_seq TO school_app_control"
            )
            cur.execute(
                "GRANT SELECT, INSERT, UPDATE, DELETE ON registry_selection, registry_authcounter TO school_app_control"
            )


def migrate_node(slot):
    alias = "ddl_" + slot
    call_command("migrate", "school", database=alias, verbosity=0, interactive=False)
    role = sql.Identifier("school_app_" + slot)
    with transaction.atomic(using=alias), connections[alias].cursor() as cur:
        cur.execute("REVOKE CREATE ON SCHEMA public FROM PUBLIC")
        cur.execute(sql.SQL("GRANT USAGE ON SCHEMA public TO {}").format(role))
        cur.execute("""SELECT c.relname, c.relrowsecurity AND c.relforcerowsecurity,
                       EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid AND p.polname='school_boundary')
                       FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                       WHERE n.nspname='public' AND c.relkind IN ('r','p') AND starts_with(c.relname,'school_')""")
        tables = cur.fetchall()
        if not tables or any(not forced or not policy for _, forced, policy in tables):
            raise CommandError(
                "School tables must have forced tenant policies before runtime grants"
            )
        for table, _, _ in tables:
            privileges = {
                'school_outboxevent': 'SELECT, INSERT, UPDATE',
                'school_outboxreceipt': 'SELECT, INSERT',
                'school_webhookendpoint': 'SELECT, INSERT, UPDATE',
                'school_webhookdelivery': 'SELECT, INSERT, UPDATE',
                'school_webhookingress': 'SELECT, INSERT, UPDATE',
                'school_webhookinbox': 'SELECT, INSERT',
            }.get(table, 'SELECT, INSERT, UPDATE, DELETE')
            if table in ("school_outboxevent", "school_outboxreceipt") or table.startswith("school_webhook"):
                cur.execute(sql.SQL("REVOKE ALL ON {} FROM {}").format(sql.Identifier(table), role))
            cur.execute(
                sql.SQL("GRANT " + privileges + " ON {} TO {}").format(
                    sql.Identifier(table), role
                )
            )


def provision(slug, slot, name=None, tenant_id=None):
    if name is not None and (not name.strip() or len(name) > 180):
        raise CommandError("Invalid school name")
    if (
        slot not in settings.NODES
        or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug)
        or len(slug) > 63
    ):
        raise CommandError("Unknown placement or invalid school slug")
    mode = settings.NODES[slot]
    with (
        owner_session() as admin,
        lock(admin, "school:slug:" + slug),
        lock(admin, "school:database:" + slot),
    ):
        if Tenant.objects.filter(node=slot).exclude(mode=mode).exists():
            raise CommandError("Node mode conflicts with an existing reservation")
        if (
            mode == "dedicated"
            and Tenant.objects.filter(node=slot).exclude(slug=slug).exists()
        ):
            raise CommandError("Dedicated placement already reserved")
        defaults = {"node":slot, "mode":mode, "name":name or slug}
        if tenant_id is not None:
            if Tenant.objects.filter(pk=tenant_id).exclude(slug=slug).exists():
                raise CommandError("Tenant UUID already belongs to another school")
            defaults["id"]=tenant_id
        tenant, _ = Tenant.objects.get_or_create(slug=slug, defaults=defaults)
        if tenant_id is not None and tenant.id != tenant_id:
            raise CommandError("Existing school UUID differs from supplied source UUID")
        if tenant.node != slot or tenant.mode != mode or tenant.state not in {"active", "provisioning"}:
            raise CommandError(
                "Existing placement or lifecycle does not permit provisioning"
            )

        if name is not None and tenant.name != name:
            Tenant.objects.filter(pk=tenant.id).update(name=name, updated_at=timezone.now())

        def checkpoint(step):
            Tenant.objects.filter(pk=tenant.pk, state="provisioning").update(step=step, updated_at=timezone.now())

        ensure_database(admin, slot)
        checkpoint("database_ready")
        migrate_node(slot)
        checkpoint("schema_ready")
        # Use the restricted runtime connection for initial data and policy checks.
        with connections[slot].cursor() as cur:
            cur.execute("SELECT EXISTS(SELECT 1 FROM school_configuration)")
            if cur.fetchone()[0]:
                raise CommandError("School data visible without a tenant context")
        with _transaction(tenant):
            Configuration.objects.get_or_create(tenant_id=tenant.id)
            from identity.access import seed_roles

            seed_roles()
            from school.references import seed_references
            seed_references()
        checkpoint("seeded")
        with _transaction(tenant):
            if (
                Configuration.objects.count() != 1
                or not Configuration.objects.filter(tenant_id=tenant.id).exists()
            ):
                raise CommandError("School configuration verification failed")
        Tenant.objects.filter(pk=tenant.id, state="provisioning").update(
            step="verified", state="active", updated_at=timezone.now()
        )
        return tenant.id
