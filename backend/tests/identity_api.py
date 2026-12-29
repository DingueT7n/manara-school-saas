import base64
import hashlib
import struct
import unittest
from urllib.parse import parse_qs, urlsplit
import django

django.setup()
import pyotp
from django.core import mail
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APIClient
from identity.accounts import create_account
from identity.security import valid_password
from registry.models import Tenant
from school.models import Account
from tenancy.context import worker_scope


class IdentityContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.enterClassContext(
            override_settings(
                ALLOWED_HOSTS=["testserver", "localhost"],
                EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
                SCHOOL_ACCOUNT_URL="https://school.example",
            )
        )
        cls.pwd = "Example-school-passphrase42"
        for tenant in Tenant.objects.filter(slug__in=["alpha", "gamma"]):
            with worker_scope(tenant.id, tenant.version):
                create_account(
                    "email",
                    "owner@example.test",
                    cls.pwd,
                    "Admin",
                    "School",
                    "Owner",
                    owner=True,
                )

    def setUp(self):
        self.client = APIClient()

    def call(
        self, method, path, body=None, token=None, school=None, status=200, **extra
    ):
        headers = dict(extra)
        if token:
            headers["HTTP_AUTHORIZATION"] = "Bearer " + token
        if school:
            headers["HTTP_X_TENANT"] = school
        fun = getattr(self.client, method)
        response = (
            fun("/api/" + path, **headers)
            if method == "get"
            else fun("/api/" + path, body or {}, format="json", **headers)
        )
        self.assertEqual(
            response.status_code, status, f"{method} {path}: {response.content[:350]}"
        )
        return response.json() if response.content else None

    def login(self, school="alpha", email="owner@example.test", password=None, **kw):
        return self.call(
            "post",
            "identity/login/email",
            {"email": email, "password": password or self.pwd},
            school=school,
            **kw,
        )

    def admin(self):
        return self.login()["auth"]["jwtToken"]["token"]

    def test_selection_rotation_and_logout(self):
        challenge = self.login(None)
        self.assertEqual(
            {x["tenantIdentifier"] for x in challenge["tenants"]}, {"alpha", "gamma"}
        )
        data = {
            "selectionToken": challenge["selectionToken"],
            "tenantIdentifier": "gamma",
        }
        self.call(
            "post",
            "identity/login/select-tenant",
            dict(data, tenantIdentifier="beta"),
            status=401,
        )
        auth = self.call("post", "identity/login/select-tenant", data)["auth"]
        self.call("post", "identity/login/select-tenant", data, status=401)
        token = auth["jwtToken"]["token"]
        self.assertEqual(
            self.call("get", "users/me", token=token)["id"], auth["userId"]
        )
        self.assertEqual(
            self.call("get", "users/me", token=token, school="alpha", status=403)[
                "code"
            ],
            "TENANT_TOKEN_MISMATCH",
        )
        pair = {
            "refreshToken": auth["refreshToken"]["token"],
            "expiredAccessToken": token,
        }
        new = self.call("post", "identity/refresh", pair, school="gamma")
        self.call("post", "identity/refresh", pair, school="gamma", status=401)
        self.call("get", "users/me", token=new["jwtToken"]["token"], status=401)
        token = self.admin()
        self.call("post", "identity/logout", token=token)
        self.call("get", "users/me", token=token, status=401)

    def test_members_invitations_and_recovery(self):
        admin = self.admin()
        address = "new@example.test"
        ticket = self.call(
            "post",
            "identity/invitations",
            {"email": address, "role": "Teacher"},
            token=admin,
        )
        body = {
            "tenantIdentifier": "alpha",
            "token": ticket["invitationToken"],
            "firstName": "New",
            "lastName": "Teacher",
            "password": self.pwd,
        }
        auth = self.call("post", "identity/invitations/accept", body)["auth"]
        token = auth["jwtToken"]["token"]
        self.call("post", "identity/invitations/accept", body, status=400)
        self.call("get", "members", token=token, status=403)
        self.call(
            "put", "users/me/profile", {"displayName": "Teacher Example"}, token=token
        )
        self.assertEqual(
            self.call("get", "users/me", token=token)["displayName"], "Teacher Example"
        )
        self.assertEqual(
            self.call(
                "post",
                "identity/password/forgot",
                {"email": "absent@example.test"},
                status=202,
            ),
            self.call(
                "post", "identity/password/forgot", {"email": address}, status=202
            ),
        )
        call_command("send_identity_mail")
        msg = next(m for m in mail.outbox if m.to == [address])
        raw = parse_qs(urlsplit(msg.body.splitlines()[-1]).fragment)["token"][0]
        reset = {
            "tenantIdentifier": "alpha",
            "email": address,
            "token": raw,
            "newPassword": "A-different-passphrase2",
        }
        self.call(
            "post",
            "identity/password/reset",
            dict(reset, tenantIdentifier="gamma"),
            status=400,
        )
        self.call("post", "identity/password/reset", reset, status=204)
        self.call("post", "identity/password/reset", reset, status=400)
        self.call("get", "users/me", token=token, status=401)
        token = self.login(email=address, password=reset["newPassword"])["auth"][
            "jwtToken"
        ]["token"]
        self.call("delete", "members/" + auth["userId"], token=admin)
        self.call("get", "users/me", token=token, status=401)

    def test_mfa_roles_sessions_and_phone(self):
        admin = self.admin()
        self.call(
            "post",
            "roles",
            {"roleName": "Tutor", "permissions": ["profile:view"]},
            token=admin,
        )
        self.call(
            "put",
            "roles/Tutor/permissions/add",
            {"permission": "profile:edit"},
            token=admin,
        )
        address = "tutor@example.test"
        self.call(
            "post",
            "identity/register/email",
            {
                "email": address,
                "role": "Tutor",
                "firstName": "A",
                "lastName": "B",
                "password": self.pwd,
            },
            token=admin,
        )
        auth = self.login(email=address)["auth"]
        self.assertEqual(set(auth["permissions"]), {"profile:view", "profile:edit"})
        token = auth["jwtToken"]["token"]
        setup = self.call("post", "identity/mfa/setup", token=token)
        enabled = self.call(
            "post",
            "identity/mfa/enable",
            {"code": pyotp.TOTP(setup["sharedKey"]).now()},
            token=token,
        )
        self.login(email=address, status=401)
        code = enabled["recoveryCodes"][0]
        auth = self.login(email=address, HTTP_X_MFA_CODE=code)["auth"]
        self.login(email=address, HTTP_X_MFA_CODE=code, status=401)
        token = auth["jwtToken"]["token"]
        self.assertTrue(self.call("get", "identity/mfa/status", token=token)["enabled"])
        self.assertTrue(
            any(
                x["isCurrent"]
                for x in self.call("get", "tenant/security/sessions", token=token)
            )
        )
        self.call(
            "post",
            "identity/mfa/disable",
            {"password": self.pwd},
            token=token,
            status=204,
        )
        self.call(
            "post",
            "t/gamma/identity/register/phone",
            {
                "phoneNumber": "+12345678901",
                "password": self.pwd,
                "firstName": "P",
                "lastName": "Q",
            },
        )
        ph = self.call(
            "post",
            "identity/login/phone",
            {"phoneNumber": "+12345678901", "password": self.pwd},
            school="gamma",
        )
        self.assertEqual(ph["roles"], ["Unverified"])

    def test_legacy_hash(self):
        salt = bytes(range(16))
        legacy = (
            hashlib.pbkdf2_hmac("sha512", self.pwd.encode(), salt, 500000, 32).hex()
            + "-"
            + salt.hex()
        )
        t = Tenant.objects.get(slug="alpha")
        with worker_scope(t.id, t.version):
            create_account(
                "email",
                "old@example.test",
                None,
                "Student",
                "Old",
                "Student",
                encoded=legacy,
            )
        self.login(email="old@example.test")
        with worker_scope(t.id, t.version):
            self.assertTrue(
                Account.objects.get(email="old@example.test").password.startswith(
                    "pbkdf2_sha256$"
                )
            )
        v3 = (
            b"\x01"
            + struct.pack(">III", 2, 100000, 16)
            + salt
            + hashlib.pbkdf2_hmac("sha512", self.pwd.encode(), salt, 100000, 32)
        )
        self.assertTrue(valid_password(self.pwd, base64.b64encode(v3).decode()))

    def test_import_identity_retries_and_restrictions(self):
        import io, json, uuid
        from unittest.mock import patch
        from django.core.management import CommandError

        tenant = Tenant.objects.get(slug="gamma")
        salt = bytes(range(16))
        legacy = (
            hashlib.pbkdf2_hmac("sha512", self.pwd.encode(), salt, 500000, 32).hex()
            + "-"
            + salt.hex()
        )
        body = {
            "tenantId": str(tenant.pk),
            "userId": str(uuid.uuid4()),
            "active": True,
            "mfaEnabled": False,
            "email": "imported@example.test",
            "passwordHash": legacy,
            "role": "Student",
            "firstName": "Test",
            "lastName": "Import",
        }
        for _ in range(2):
            with patch("sys.stdin", io.StringIO(json.dumps(body))):
                call_command("import_school_identity", "gamma", stdout=io.StringIO())
        self.assertEqual(
            self.login("gamma", body["email"])["auth"]["userId"], body["userId"]
        )
        with (
            self.assertRaises(CommandError),
            patch("sys.stdin", io.StringIO(json.dumps(dict(body, mfaEnabled=True)))),
        ):
            call_command("import_school_identity", "gamma", stdout=io.StringIO())

    def test_profile_image_confirmation_and_session_revocation(self):
        from io import BytesIO
        from django.core.files.uploadedfile import SimpleUploadedFile
        from PIL import Image

        address = "photo@example.test"
        admin = self.admin()
        self.call(
            "post",
            "identity/register/email",
            {
                "email": address,
                "role": "Student",
                "firstName": "A",
                "lastName": "B",
                "password": self.pwd,
            },
            token=admin,
        )
        initial = self.login(email=address)["auth"]
        token = initial["jwtToken"]["token"]
        second = self.login(email=address)["auth"]["jwtToken"]["token"]
        self.call("post", "tenant/security/sessions/revoke-others", token=token)
        self.call("get", "users/me", token=second, status=401)
        buf = BytesIO()
        Image.new("RGB", (4, 4)).save(buf, "PNG")
        answer = self.client.put(
            "/api/users/me/profile-image",
            {"image": SimpleUploadedFile("avatar.png", buf.getvalue(), "image/png")},
            format="multipart",
            HTTP_AUTHORIZATION="Bearer " + token,
        )
        self.assertEqual(answer.status_code, 200)
        path = answer.json()["url"]
        self.assertEqual(
            self.client.get(path, HTTP_AUTHORIZATION="Bearer " + token)["Content-Type"],
            "image/jpeg",
        )
        self.assertEqual(
            self.client.get(path, HTTP_AUTHORIZATION="Bearer " + admin).status_code, 404
        )
        self.call(
            "post",
            "identity/email/send-confirmation",
            {"tenantIdentifier": "alpha", "email": address},
            status=202,
        )
        call_command("send_identity_mail")
        msg = next(m for m in mail.outbox if m.to == [address])
        raw = parse_qs(urlsplit(msg.body.splitlines()[-1]).fragment)["token"][0]
        self.call(
            "post",
            "identity/email/confirm",
            {"tenantIdentifier": "alpha", "email": address, "token": raw},
            status=204,
        )
        self.call(
            "post",
            "identity/email/confirm",
            {"tenantIdentifier": "alpha", "email": address, "token": raw},
            status=400,
        )
