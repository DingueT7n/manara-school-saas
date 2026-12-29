from django.urls import path
from .api.attendance import Attendance, Mobile
from .api.directory import GroupView, StudentView, TeacherView
from .api.reports import Reports
from .api.schedule import Schedule

urlpatterns = []


def endpoint(route, view, **actions):
    urlpatterns.append(path(route, view.as_view(actions)))


for base, view in (
    ("groups", GroupView),
    ("teachers", TeacherView),
    ("students", StudentView),
    ("sessions", Schedule),
):
    endpoint(base, view, get="collection", post="collection")
    detail = {"patch": "single", "delete": "single"}
    if view in (StudentView, Schedule):
        detail["get"] = "single"
    endpoint(base + "/<uuid:id>", view, **detail)

endpoint(
    "sessions/<uuid:id>/occurrences/<str:date>",
    Schedule,
    get="occurrence",
    put="occurrence",
    delete="occurrence",
)
endpoint("attendance/batch", Attendance, post="save_batch")
endpoint("attendance", Attendance, get="read")
for name in ("hifz-log", "quran-log"):
    endpoint("attendance/" + name, Attendance, get="history")
    endpoint("attendance/" + name + "/<uuid:studentId>", Attendance, get="history")
endpoint("attendance/absent-today", Attendance, get="absent")
endpoint("attendance/report/<uuid:id>", Attendance, get="report")
endpoint("mobile/teacher/day-overview", Mobile, get="overview")
endpoint("mobile/teacher/students", Mobile, get="listing")
endpoint("mobile/teacher/attendance-roster", Mobile, get="roster")
endpoint("quran/catalog", Mobile, get="catalog")
endpoint("reports/students", Reports, get="student_list")

from .api.academic import Academics, Config, Levels, SessionSubjects, Subjects
from .api.records import DisciplineView, Exams, Fees

for base, view in (
    ("fees", Fees),
    ("exams", Exams),
    ("discipline-records", DisciplineView),
    ("student-levels", Levels),
    ("session-subjects", SessionSubjects),
    ("school-subjects", Subjects),
):
    endpoint(base, view, get="collection", post="collection")
    detail = {"patch": "change", "delete": "change"}
    if view is DisciplineView:
        detail["get"] = "change"
    endpoint(base + "/<uuid:id>", view, **detail)

endpoint("config", Config, get="config", put="config")
endpoint("exams/<uuid:id>/scores", Exams, get="scores", post="scores")
endpoint("discipline-records/summary", DisciplineView, get="summary")
endpoint(
    "students/<uuid:studentId>/academic-records",
    Academics,
    get="records",
    post="records",
)
endpoint(
    "students/<uuid:studentId>/academic-records/<uuid:recordId>",
    Academics,
    put="records",
    delete="records",
)

from .api.lookups import Lookups

endpoint("lookups/reference-data/initialize", Lookups, post="initialize")
for key, action in (
    ("reference-data", "references"),
    ("students", "student_lookup"),
    ("sessions", "session_lookup"),
    ("exams", "exam_lookup"),
):
    endpoint("lookups/" + key, Lookups, get=action)

endpoint("students/cards", Reports, get="cards")
endpoint("students/<uuid:id>/card", Reports, get="cards")
endpoint("students/top-memorized", Reports, get="top")

from .api.media import ProfileMedia
from .api.print_reports import PrintReports

endpoint("students/me/profile-image", ProfileMedia, put="student", delete="student")
endpoint(
    "students/<uuid:id>/profile-image",
    ProfileMedia,
    get="student",
    put="student",
    delete="student",
)
endpoint(
    "teachers/<uuid:id>/profile-image",
    ProfileMedia,
    put="teacher_photo",
    delete="teacher_photo",
)
for route, action in (
    ("groups/<uuid:groupId>", "group_report"),
    ("teachers", "teacher_report"),
    ("schedule", "schedule"),
    ("sessions/<uuid:sessionId>/attendance", "session_report"),
    ("students/<uuid:studentId>/attendance-history", "history"),
    ("students/<uuid:studentId>/attendance-history/print", "print_history"),
    ("groups/<uuid:groupId>/attendance-detail", "attendance_detail"),
    ("students/<uuid:studentId>/attendance-detail", "attendance_detail"),
    ("school-directory.xlsx", "export"),
):
    endpoint("reports/" + route, PrintReports, get=action)
from .api.dashboard import Dashboard
from .api.statistics import Education

endpoint("dashboard/overview", Dashboard, get="overview")
endpoint("reports/quran-education-statistics", Education, get="statistics")
from .api.scan import Scan

endpoint("students/<uuid:id>/scan-context", Scan, get="context")
