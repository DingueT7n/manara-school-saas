import os
import unittest
from unittest.mock import patch
from uuid import uuid4
import django

django.setup()
from django.test import override_settings
from django.db import connections
from rest_framework.test import APIClient
from registry.models import Tenant
from identity.accounts import create_account
from tenancy.context import worker_scope
from tests.phase1_replay import run
from pathlib import Path
import json


class Teaching(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.enterClassContext(
            override_settings(ALLOWED_HOSTS=["testserver", "localhost"])
        )
        cls.password = "Teaching-Example-985"
        for tenant in Tenant.objects.all():
            with worker_scope(tenant.id, tenant.version):
                create_account(
                    "email",
                    "admin4@example.test",
                    cls.password,
                    "Admin",
                    "School",
                    "Admin",
                )
                teacher = create_account(
                    "email",
                    "teacher4@example.test",
                    cls.password,
                    "Teacher",
                    "Class",
                    "Teacher",
                )
                if tenant.slug == "alpha":
                    cls.teacher_id = str(teacher.id)

    def send(self, method, path, headers, data):
        opts = {
            "HTTP_" + k.upper().replace("-", "_"): v
            for k, v in headers.items()
            if k.lower() not in ("content-type", "accept")
        }
        try:
            response = APIClient().generic(
                method,
                path,
                json.dumps(data) if data is not None else "",
                content_type="application/json",
                **opts,
            )
            return response.status_code, response.json() if response.content else None
        finally:
            connections.close_all()

    def call(self, method, path, data=None, token=None, school="alpha", status=200):
        headers = {"X-Tenant": school}
        if token:
            headers["Authorization"] = "Bearer " + token
        code, body = self.send(method, "/api/" + path, headers, data)
        self.assertEqual(
            code, status, f"{method} {path}: {body if code != status else ''}"
        )
        return body

    def setUp(self):
        self.admin = self.call(
            "POST",
            "identity/login/email",
            {"email": "admin4@example.test", "password": self.password},
        )["auth"]["jwtToken"]["token"]
        self.teacher = self.call(
            "POST",
            "identity/login/email",
            {"email": "teacher4@example.test", "password": self.password},
        )["auth"]["jwtToken"]["token"]
        teachers = self.call("GET", "v1/teachers", token=self.admin)["items"]
        self.profile = (
            teachers[0]["id"]
            if teachers
            else self.call(
                "POST",
                "v1/teachers",
                {"name": "Class Teacher", "identityUserId": self.teacher_id},
                self.admin,
            )["id"]
        )
        self.group = self.call(
            "POST",
            "v1/groups",
            {"name": "Full class", "teacherId": self.profile},
            self.admin,
        )["id"]
        self.session = self.call(
            "POST",
            "v1/sessions",
            {
                "groupId": self.group,
                "day": "Monday",
                "startTime": "09:00",
                "subject": "hifz",
            },
            self.admin,
        )["id"]
        self.student = self.enrol()

    def enrol(self):
        return self.call(
            "POST",
            "v1/students",
            {"groupId": self.group, "firstName": "Example", "lastName": "Student"},
            self.admin,
        )["id"]

    def test_phase1_contract(self):
        for _ in range(5):
            self.enrol()
        cfg = {
            "schoolA": "alpha",
            "schoolB": "gamma",
            "sessionId": self.session,
            "studentId": self.student,
            "date": "2026-12-07",
            "adminEmail": "admin4@example.test",
            "teacherEmail": "teacher4@example.test",
            "teacherPasswordEnv": "P4_TEST_PASSWORD",
            "adminPasswordEnv": "P4_TEST_PASSWORD",
        }
        connections.close_all()
        with patch.dict(os.environ, {"P4_TEST_PASSWORD": self.password}):
            run(
                cfg,
                self.send,
                json.loads(Path(__file__).with_name("fixtures.json").read_text()),
            )

    def test_quran_validation_and_atomicity(self):
        data = {
            "studentId": self.student,
            "status": "p",
            "expectedRevision": "missing",
            "quranProgress": [
                {
                    "activityType": "memorization",
                    "targetType": "surah",
                    "surahNumber": 2,
                    "fromAyah": 1,
                    "toAyah": 5,
                    "outcome": "completed",
                }
            ],
        }
        batch = {"sessionId": self.session, "date": "2026-12-07", "records": [data]}

        def submit(payload, status=200):
            self.call(
                "POST", "v1/attendance/batch", payload, self.teacher, status=status
            )

        def roster():
            return self.call(
                "GET",
                f"v1/mobile/teacher/attendance-roster?sessionId={self.session}&date=2026-12-07",
                token=self.teacher,
            )["students"][0]

        submit(dict(batch, records=[dict(data, status="a")]), 400)
        submit(
            dict(
                batch,
                records=[
                    dict(
                        data, quranProgress=[dict(data["quranProgress"][0], toAyah=287)]
                    )
                ],
            ),
            400,
        )
        submit(dict(batch, records=[data, dict(data, studentId=str(uuid4()))]), 403)
        self.assertEqual(roster()["revision"], "missing")
        submit(batch)
        before = roster()
        self.assertEqual(before["quranProgress"][0]["surahNameArabic"], "البقرة")
        submit(
            dict(
                batch,
                records=[
                    {
                        "studentId": self.student,
                        "status": "p",
                        "expectedRevision": before["revision"],
                        "hifzNotes": "rechecked",
                    }
                ],
            )
        )
        after = roster()
        self.assertEqual(before["quranProgress"], after["quranProgress"])
        self.assertNotEqual(before["revision"], after["revision"])
        submit(
            dict(
                batch,
                records=[
                    dict(data, expectedRevision=after["revision"], quranProgress=[])
                ],
            )
        )
        self.assertEqual(roster()["quranProgress"], [])
        self.call(
            "PUT",
            f"v1/sessions/{self.session}/occurrences/2026-12-07",
            {"isCancelled": True},
            self.admin,
            status=400,
        )

    def test_capability_and_placement(self):
        self.call(
            "PATCH",
            f"v1/groups/{self.group}",
            {"teachers": [{"teacherId": self.profile, "canManageAttendance": False}]},
            self.admin,
        )
        self.call(
            "GET",
            f"v1/mobile/teacher/attendance-roster?date=2026-12-07&sessionId={self.session}",
            token=self.teacher,
        )
        self.call(
            "POST",
            "v1/attendance/batch",
            {"sessionId": self.session, "date": "2026-12-07", "records": []},
            self.teacher,
            status=403,
        )
        for slug in ("beta", "gamma"):
            token = self.call(
                "POST",
                "identity/login/email",
                {"email": "admin4@example.test", "password": self.password},
                school=slug,
            )["auth"]["jwtToken"]["token"]
            self.call(
                "GET",
                f"v1/sessions/{self.session}",
                token=token,
                school=slug,
                status=404,
            )

    def test_academic_history(self):
        def read(path):
            return self.call("GET", "v1/" + path, token=self.admin)

        level = read("student-levels?kind=school")[0]["id"]
        subjects = read("school-subjects")
        path = f"v1/students/{self.student}/academic-records"
        grades = [
            {
                "subjectId": subjects[0]["id"],
                "termNumber": 1,
                "score": 15,
                "coefficient": 3,
            },
            {
                "subjectId": subjects[1]["id"],
                "termNumber": 1,
                "score": 5,
                "maxScore": 10,
            },
        ]
        data = {
            "schoolLevelId": level,
            "academicYear": "2026/27",
            "isCurrent": True,
            "grades": grades,
        }
        result = self.call("POST", path, data, self.teacher)
        self.assertEqual(result["overallAverage"], 13.75)
        self.assertEqual(result["termAverages"][1]["average"], None)
        self.call(
            "PUT",
            path + "/" + result["id"],
            dict(data, grades=grades + [grades[0]]),
            self.teacher,
            status=400,
        )
        self.assertEqual(
            self.call("GET", path, token=self.admin)[0]["grades"], result["grades"]
        )
        self.assertEqual(read("students/" + self.student)["schoolLevelId"], level)
        self.call("POST", path, dict(data, academicYear="2027/28"), self.admin)
        self.assertEqual(
            [x["isCurrent"] for x in self.call("GET", path, token=self.admin)],
            [True, False],
        )
        self.call(
            "POST",
            "v1/student-levels",
            {"kind": "school", "name": "upper"},
            self.teacher,
            status=403,
        )

    def test_assessments_fees_and_discipline(self):
        exam = self.call(
            "POST",
            "v1/exams",
            {"groupId": self.group, "title": "Recitation", "maxScore": 20},
            self.teacher,
        )
        path = "v1/exams/" + exam["id"] + "/scores"
        scores = [{"studentId": self.student, "score": 17}]
        self.call("POST", path, {"scores": scores}, self.teacher)
        self.call(
            "POST",
            path,
            {"scores": [dict(scores[0], score=21)]},
            self.teacher,
            status=400,
        )
        self.assertEqual(self.call("GET", path, token=self.teacher)[0]["score"], 17)
        fee = self.call(
            "POST",
            "v1/fees",
            {
                "studentId": self.student,
                "amount": 250,
                "month": "December",
                "status": "paid",
                "payDate": "2026-12-01",
            },
            self.teacher,
        )
        updated = self.call(
            "PATCH", "v1/fees/" + fee["id"], {"status": "pending"}, self.teacher
        )
        self.assertIsNone(updated["payDate"])
        entry = {
            "studentId": self.student,
            "sessionId": self.session,
            "occurredOn": "2026-12-07",
            "punishment": "Reminder",
            "reason": "Late arrival",
            "method": "Verbal",
        }
        self.call("POST", "v1/discipline-records", entry, self.teacher)
        self.assertEqual(
            self.call(
                "GET",
                "v1/discipline-records/summary?studentId=" + self.student,
                token=self.teacher,
            )["totalRecords"],
            1,
        )
        self.assertTrue(
            any(
                x["id"] == self.student and x["disciplineCount"] == 1
                for x in self.call("GET", "v1/reports/students", token=self.admin)[
                    "students"
                ]
            )
        )

    def test_mobile_retry_after_lost_response(self):
        group = self.call(
            "POST",
            "v1/groups",
            {"name": "Empty class", "teacherId": self.profile},
            self.admin,
        )["id"]
        session = self.call(
            "POST",
            "v1/sessions",
            {"groupId": group, "day": "Monday", "startTime": "11:00"},
            self.admin,
        )["id"]
        path = (
            f"v1/mobile/teacher/attendance-roster?sessionId={session}&date=2026-12-07"
        )
        self.assertEqual(self.call("GET", path, token=self.teacher)["students"], [])
        payload = {
            "sessionId": self.session,
            "date": "2026-12-07",
            "records": [
                {
                    "studentId": self.student,
                    "expectedRevision": "missing",
                    "status": "p",
                    "quranProgress": [
                        {
                            "activityType": "memorization",
                            "targetType": "surah",
                            "surahNumber": 2,
                            "fromAyah": 1,
                            "toAyah": 3,
                            "outcome": "completed",
                        }
                    ],
                }
            ],
        }
        self.call("POST", "v1/attendance/batch", payload, self.teacher)
        self.call("POST", "v1/attendance/batch", payload, self.teacher, status=409)
        rows = self.call(
            "GET",
            f"v1/attendance?date=2026-12-07&sessionId={self.session}",
            token=self.teacher,
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(len(rows[0]["quranProgress"]), 1)
        refs = self.call("GET", "v1/lookups/reference-data", token=self.teacher)
        self.assertTrue(
            any(x["id"] == self.group and x["canEditGroup"] for x in refs["groups"])
        )
        self.assertTrue(any(x["code"] == "hifz" for x in refs["sessionSubjects"]))

    def test_cards_and_school_clock(self):
        path = "v1/config"
        self.call(
            "PUT",
            path,
            {"values": {"SchoolTimezone": "Invalid/Zone"}},
            self.admin,
            status=400,
        )
        self.call(
            "PUT",
            path,
            {"values": {"SchoolTimezone": "Europe/Paris"}},
            self.teacher,
            status=403,
        )
        self.assertEqual(
            self.call("GET", path, token=self.admin)["values"]["SchoolTimezone"],
            "Africa/Algiers",
        )
        self.call(
            "PATCH",
            "v1/students/" + self.student,
            {"memorizedJuz": 22, "dob": "2014-06-02"},
            self.admin,
        )
        cards = self.call(
            "GET",
            "v1/students/cards?minAge=5&maxAge=25&groupId=" + self.group,
            token=self.teacher,
        )
        self.assertEqual([x["id"] for x in cards["items"]], [self.student])
        leaders = self.call(
            "GET", "v1/students/top-memorized?groupId=" + self.group, token=self.teacher
        )
        self.assertEqual(leaders[0]["memorizedJuz"], 22)

    def test_reporting_and_scan(self):
        from datetime import datetime, timezone

        self.enterContext(
            patch(
                "school.api.print_reports.school_now",
                return_value=datetime(2026, 12, 8, 12, tzinfo=timezone.utc),
            )
        )
        day = "2026-12-07"
        data = {
            "sessionId": self.session,
            "date": day,
            "records": [
                {
                    "studentId": self.student,
                    "status": "p",
                    "expectedRevision": "missing",
                    "quranProgress": [
                        {
                            "activityType": "memorization",
                            "targetType": "surah",
                            "surahNumber": 1,
                            "fromAyah": 1,
                            "toAyah": 7,
                            "outcome": "completed",
                        }
                    ],
                }
            ],
        }
        self.call("POST", "v1/attendance/batch", data, self.teacher)

        def read(path, token=None):
            return self.call("GET", "v1/" + path, token=token or self.admin)

        scan = read(f"students/{self.student}/scan-context?date={day}", self.teacher)
        self.assertEqual(scan["quranContinuation"]["suggestedSurahNumber"], 2)
        self.assertEqual(scan["suggestedSessionId"], self.session)
        self.assertEqual(scan["sessions"][0]["currentAttendance"]["status"], "p")
        override = "2026-12-08"
        self.call(
            "PUT",
            f"v1/sessions/{self.session}/occurrences/{override}",
            {"isCancelled": False, "startTime": "14:00", "durationMinutes": 45},
            self.admin,
        )
        extra = read(
            f"students/{self.student}/scan-context?date={override}", self.teacher
        )
        self.assertEqual(extra["sessions"][0]["startTime"], "14:00:00")
        self.assertEqual(extra["sessions"][0]["previousAttendance"]["date"], day)
        self.call(
            "PUT",
            f"v1/sessions/{self.session}/occurrences/{override}",
            {"isCancelled": True},
            self.admin,
        )
        self.assertEqual(
            read(f"students/{self.student}/scan-context?date={override}", self.teacher)[
                "sessions"
            ],
            [],
        )
        overview = read("dashboard/overview")
        self.assertEqual(len(overview["attendanceTrend"]), 7)
        self.assertLessEqual(overview["studentsWithoutGroup"], overview["activeStudents"])
        self.assertLessEqual(overview["sessionsToday"], overview["sessions"])

        from datetime import date
        from django.test.utils import CaptureQueriesContext
        from school.api.dashboard_queries import dashboard_overview
        from school.models import Account

        school = Tenant.objects.get(slug="alpha")
        with worker_scope(school.id, school.version):
            user = Account.objects.get(email="admin4@example.test")
            with CaptureQueriesContext(connections[school.node]) as queries:
                result = dashboard_overview(user, date.fromisoformat(day))
            self.assertLessEqual(len(queries), 10)
            self.assertGreaterEqual(result["presentToday"], 1)
            self.assertEqual(result["attendanceTrend"][-1]["present"], result["presentToday"])
        self.assertTrue(read("reports/schedule", self.teacher)["sessions"])
        self.assertEqual(
            read("reports/groups/" + self.group)["students"][0]["presentCount"], 1
        )
        self.assertTrue(read("reports/teachers")["teachers"])
        self.assertEqual(
            read(f"reports/sessions/{self.session}/attendance")["totalCount"], 1
        )
        path = f"reports/students/{self.student}/attendance-history"
        self.assertEqual(read(path, self.teacher)["items"][0]["status"], "p")
        self.assertEqual(read(path + "/print")["totalCount"], 1)
        for key, pk in (("students", self.student), ("groups", self.group)):
            detail = read(
                f"reports/{key}/{pk}/attendance-detail?fromDate={day}&toDate={day}",
                self.teacher,
            )
            rows = (
                detail["students"][0]["sessions"]
                if key == "groups"
                else detail["sessions"]
            )
            self.assertTrue(rows[0]["isMarked"])
        stats = read(f"reports/quran-education-statistics?fromDate={day}&toDate={day}")
        row = next(
            x
            for t in stats["teacherFollowUps"]
            for x in t["students"]
            if x["studentId"] == self.student
        )
        self.assertEqual(row["toPoint"]["ayah"], 7)
        self.call(
            "GET", "v1/reports/groups/" + self.group, token=self.teacher, status=403
        )
        beta = self.call(
            "POST",
            "identity/login/email",
            {"email": "admin4@example.test", "password": self.password},
            school="beta",
        )["auth"]["jwtToken"]["token"]
        self.call(
            "GET",
            "v1/reports/groups/" + self.group,
            token=beta,
            school="beta",
            status=404,
        )

    def test_workbook_and_private_media(self):
        from io import BytesIO
        from PIL import Image
        from openpyxl import load_workbook
        from django.core.files.uploadedfile import SimpleUploadedFile

        def client(token):
            c = APIClient()
            c.credentials(HTTP_X_TENANT="alpha", HTTP_AUTHORIZATION="Bearer " + token)
            return c

        a = client(self.admin)
        self.call(
            "PATCH",
            "v1/students/" + self.student,
            {"firstName": "=literal"},
            self.admin,
        )
        response = a.get(
            "/api/v1/reports/school-directory.xlsx", {"groupId": self.group}
        )
        self.assertEqual(response.status_code, 200)
        book = load_workbook(BytesIO(response.content))
        self.assertEqual(book.worksheets[0]["B2"].data_type, "s")
        self.assertEqual(book.worksheets[1]["F2"].value, 1)
        school = Tenant.objects.get(slug="alpha")
        with worker_scope(school.id, school.version):
            account = create_account(
                "email",
                "reader4@example.test",
                self.password,
                "Student",
                "One",
                "Student",
            )
        self.call(
            "PATCH",
            "v1/students/" + self.student,
            {"identityUserId": str(account.id)},
            self.admin,
        )
        token = self.call(
            "POST",
            "identity/login/email",
            {"email": "reader4@example.test", "password": self.password},
        )["auth"]["jwtToken"]["token"]
        c = client(token)
        self.assertEqual(c.get("/api/v1/students/" + self.student).status_code, 200)
        other = self.enrol()
        self.assertEqual(c.get("/api/v1/students/" + other).status_code, 404)

        def upload():
            out = BytesIO()
            Image.new("RGB", (3, 4)).save(out, "PNG")
            return SimpleUploadedFile(
                "avatar.png", out.getvalue(), content_type="image/png"
            )

        mine = "/api/v1/students/me/profile-image"
        personal = c.put(mine, {"image": upload()}, format="multipart")
        self.assertEqual(personal.status_code, 200, personal.content)
        url = personal.json()["url"]
        self.assertEqual(c.get(url).get("Content-Type"), "image/jpeg")
        self.assertEqual(c.delete(mine).status_code, 200)
        self.assertEqual(c.get(url).status_code, 404)
        photo = "/api/v1/students/" + other + "/profile-image"
        self.assertEqual(
            a.put(photo, {"image": upload()}, format="multipart").status_code, 200
        )
        self.assertEqual(c.get(photo).status_code, 404)
        self.assertEqual(a.delete(photo).status_code, 200)
        self.assertEqual(a.get(photo).status_code, 204)
        t = client(self.teacher)
        path = "/api/v1/teachers/" + self.profile + "/profile-image"
        response = t.put(path, {"image": upload()}, format="multipart")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(t.get(response.json()["url"]).status_code, 200)
        self.assertEqual(t.delete(path).status_code, 200)
        connections.close_all()
