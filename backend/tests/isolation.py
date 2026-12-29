# ruff: noqa: E402 -- Django must initialize its app registry before model imports.
import os
import unittest
import uuid

import django

django.setup()
import psycopg
from django.core.exceptions import PermissionDenied
from django.db import DatabaseError, IntegrityError, connections, transaction
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory, force_authenticate

from registry.models import Tenant
from school.models import Configuration, Group, Student
from tenancy.context import resource_key, user_scope, worker_scope
from tenancy.views import SchoolAPIView, VerifiedSchoolIdentity


class Isolation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.a, cls.b, cls.c = [
            Tenant.objects.get(slug=slug) for slug in ("alpha", "beta", "gamma")
        ]
        cls.subject = uuid.UUID("11111111-1111-4111-8111-111111111111")

    def test_scoped_uniqueness_and_relationships(self):
        for tenant in (self.a, self.b, self.c):
            with worker_scope(tenant.id, tenant.version):
                self.assertEqual(Configuration.objects.count(), 1)
                group = Group.objects.create(name=tenant.slug)
                Student.objects.create(code="S01", group=group)
                self.assertEqual(
                    list(
                        Student.objects.values_list("tenant_id", flat=True).filter(
                            code="S01"
                        )
                    ),
                    [tenant.id],
                )
                with (
                    self.assertRaises(IntegrityError),
                    transaction.atomic(using=tenant.node),
                ):
                    Student.objects.create(code="S01")
                if tenant == self.a:
                    foreign_group = group.id
                if tenant == self.b:
                    with (
                        self.assertRaises(IntegrityError),
                        transaction.atomic(using=tenant.node),
                    ):
                        Student.objects.create(code="BAD-FK", group_id=foreign_group)
                    with (
                        self.assertRaises(DatabaseError),
                        transaction.atomic(using=tenant.node),
                    ):
                        Group.objects.create(tenant_id=self.a.id, name="wrong school")
                    self.assertFalse(Group.objects.filter(pk=foreign_group).exists())

    def test_pool_and_missing_context(self):
        pids = []
        for tenant in (self.a, self.b):
            with worker_scope(tenant.id, tenant.version):
                with connections["shared"].cursor() as cur:
                    cur.execute(
                        "SELECT pg_backend_pid(), tenant_id FROM school_configuration"
                    )
                    pid, stored = cur.fetchone()
                    self.assertEqual(stored, tenant.id)
                    pids.append(pid)
            connections["shared"].close()
            with connections["shared"].cursor() as cur:
                cur.execute("SELECT count(*) FROM school_configuration")
                self.assertEqual(cur.fetchone()[0], 0)
        self.assertEqual(pids[0], pids[1])
        with self.assertRaises(PermissionDenied):
            Configuration.objects.count()
        with self.assertRaises(DatabaseError):
            Configuration.objects.using("shared").create(tenant_id=self.a.id)

    def test_roles_and_credentials(self):
        for tenant in (self.a, self.c):
            with connections[tenant.node].cursor() as cur:
                cur.execute("""SELECT rolsuper, rolbypassrls, current_user=pg_get_userbyid(c.relowner),
                               has_table_privilege(current_user,c.oid,'TRUNCATE')
                               FROM pg_roles,pg_class c WHERE rolname=current_user AND c.relname='school_student'""")
                self.assertEqual(cur.fetchone(), (False, False, False, False))
        for db, role in (
            ("single", "shared"),
            ("shared", "single"),
            ("control", "single"),
            ("shared", "control"),
        ):
            with self.assertRaises(psycopg.OperationalError):
                with psycopg.connect(
                    dbname="school_" + db,
                    user="school_app_" + role,
                    password=os.environ["SCHOOL_PASSWORD_" + role.upper()],
                ):
                    pass
        with self.assertRaises(DatabaseError):
            Tenant.objects.filter(pk=self.a.id).update(state="suspended")

    def test_jobs_retries_and_rollback(self):
        for _ in range(2):
            with worker_scope(self.a.id, self.a.version):
                Student.objects.get_or_create(code="RETRY")
                self.assertEqual(Student.objects.filter(code="RETRY").count(), 1)
        with self.assertRaises(ValueError), worker_scope(self.b.id, self.b.version):
            Group.objects.create(name="rollback")
            raise ValueError("failure")
        with worker_scope(self.b.id, self.b.version):
            self.assertFalse(Group.objects.filter(name="rollback").exists())
            self.assertFalse(Student.objects.filter(code="RETRY").exists())
        with (
            self.assertRaises(PermissionDenied),
            worker_scope(self.a.id, self.a.version + 1),
        ):
            pass

    def test_membership_and_nested_scope(self):
        with user_scope(self.a.id, self.subject, ["alpha"]):
            key = resource_key("file", self.subject)
            with (
                self.assertRaises(RuntimeError),
                worker_scope(self.b.id, self.b.version),
            ):
                pass
        with worker_scope(self.b.id, self.b.version):
            self.assertNotEqual(key, resource_key("file", self.subject))
        for subject in (
            self.subject,
            uuid.UUID("22222222-2222-4222-8222-222222222222"),
        ):
            with self.assertRaises(PermissionDenied), user_scope(self.b.id, subject):
                pass
        with (
            self.assertRaises(PermissionDenied),
            user_scope(self.a.id, self.subject, ["beta"]),
        ):
            pass

    def test_drf_boundary(self):
        class Probe(SchoolAPIView):
            def get(self, request, **kwargs):
                return Response({"tenant": str(Configuration.objects.get().tenant_id)})

            def post(self, request, **kwargs):
                Group.objects.create(name="failed request")
                return Response({}, status=400)

        factory = APIRequestFactory()
        actor = type("Actor", (), {"is_authenticated": True, "pk": self.subject})()

        def send(header, route, host="localhost", method="get", authenticated=True):
            req = getattr(factory, method)("/", HTTP_HOST=host, HTTP_X_TENANT=header)
            if authenticated:
                force_authenticate(
                    req,
                    user=actor,
                    token=VerifiedSchoolIdentity(self.a.id, self.subject),
                )
            return Probe.as_view()(req, tenant=route)

        self.assertEqual(
            send("alpha", "alpha", "a.test").data, {"tenant": str(self.a.id)}
        )
        denied = send("beta", "beta")
        self.assertEqual(
            (denied.status_code, denied.data["code"]), (403, "TENANT_TOKEN_MISMATCH")
        )
        conflict = send("beta", "alpha")
        self.assertEqual(
            (conflict.status_code, conflict.data["code"]),
            (400, "TENANT_SELECTOR_CONFLICT"),
        )
        self.assertEqual(send("beta", "beta", "a.test").status_code, 400)
        self.assertIn(
            send("alpha", "alpha", authenticated=False).status_code, (401, 403)
        )
        self.assertEqual(send("alpha", "alpha", method="post").status_code, 400)
        with worker_scope(self.a.id, self.a.version):
            self.assertFalse(Group.objects.filter(name="failed request").exists())
