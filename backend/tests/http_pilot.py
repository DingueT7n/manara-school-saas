"""Replay the mobile contract over loopback HTTP in the verification cluster."""
import json
import os
import secrets
from pathlib import Path
from threading import Thread
from unittest.mock import patch

import django
from django.core.servers.basehttp import ThreadedWSGIServer, WSGIRequestHandler
from django.core.wsgi import get_wsgi_application

from tests.phase1_replay import run, transport


class QuietHandler(WSGIRequestHandler):
    def log_message(self, format, *args):
        pass


def check_cache_policy(method, path, headers):
    directives = {item.strip().lower() for item in headers.get("Cache-Control", "").split(",")}
    if not {"no-store", "private"} <= directives:
        raise AssertionError(f"Missing private cache policy on {method} {path.split('?')[0]}")


def seed(send, school, teacher_id, password):
    headers = {"Content-Type": "application/json", "X-Tenant": school}

    def post(path, body):
        status, response = send("POST", "/api/" + path, headers, body)
        if status != 200:
            raise AssertionError(f"Fixture setup failed for {school} at {path}: {status}")
        return response

    auth = post("identity/login/email", {"email": "http-admin@example.test", "password": password})
    headers["Authorization"] = "Bearer " + auth["auth"]["jwtToken"]["token"]
    teacher = post("v1/teachers", {"name": "HTTP Teacher", "identityUserId": teacher_id})
    group = post("v1/groups", {"name": "HTTP class", "teacherId": teacher["id"]})
    session = post("v1/sessions", {
        "groupId": group["id"], "day": "Monday", "startTime": "09:00", "subject": "hifz",
    })
    students = [
        post("v1/students", {"groupId": group["id"], "firstName": "Student", "lastName": str(index)})
        for index in range(6)
    ]
    return session["id"], students[0]["id"]


def main():
    django.setup()
    from identity.accounts import create_account
    from registry.models import Tenant
    from tenancy.context import worker_scope

    password = secrets.token_urlsafe(32)
    teachers = {}
    for school in ("alpha", "gamma"):
        tenant = Tenant.objects.get(slug=school)
        with worker_scope(tenant.id, tenant.version):
            create_account("email", "http-admin@example.test", password, "Admin", "HTTP", "Admin")
            teacher = create_account("email", "http-teacher@example.test", password, "Teacher", "HTTP", "Teacher")
            teachers[school] = str(teacher.id)

    fixture = json.loads(Path(__file__).with_name("fixtures.json").read_text())
    with ThreadedWSGIServer(("127.0.0.1", 0), QuietHandler) as server:
        server.set_app(get_wsgi_application())
        thread = Thread(target=server.serve_forever)
        thread.start()
        try:
            send = transport(f"http://localhost:{server.server_port}", check_headers=check_cache_policy)
            with patch.dict(os.environ, {"HTTP_PILOT_PASSWORD": password}):
                for school, other in (("alpha", "gamma"), ("gamma", "alpha")):
                    session, student = seed(send, school, teachers[school], password)
                    cfg = {
                        "schoolA": school, "schoolB": other, "sessionId": session,
                        "studentId": student, "date": "2026-12-07",
                        "adminEmail": "http-admin@example.test", "teacherEmail": "http-teacher@example.test",
                        "adminPasswordEnv": "HTTP_PILOT_PASSWORD", "teacherPasswordEnv": "HTTP_PILOT_PASSWORD",
                    }
                    run(cfg, send, fixture)
                    print(f"Loopback HTTP contract passed for {school}.")
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
