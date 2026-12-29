import { authStorage } from "../../shared/session/authStorage";
import type { ReportFormat } from "./printDocument";
import api from "../../shared/api/api";
import type {
  GroupPrintReport,
  SchedulePrintRow,
  SchedulePrintReport,
  SessionAttendancePrintRow,
  SessionAttendancePrintReport,
  StudentAttendanceHistoryItem,
  StudentAttendanceHistoryPrintReport,
  StudentPrintRow,
  StudentListPrintReport,
  TeacherPrintRow,
  TeacherListPrintReport,
  AttendanceSessionDetailPrintRow,
  StudentAttendanceDetailPrintReport,
  GroupAttendanceDetailPrintReport,
  GroupAttendanceDetailStudent,
  QuranEducationStatisticsReport,
  QuranMemorizationPoint,
  TeacherMemorization,
} from "../../shared/contracts/index";
import { dayLabel, fmt12, TEACHER_MEMORIZATION_LABELS } from "../../shared/contracts/index";
import {
  escapeHtml,
  formatPrintDate,
  formatQuranProgress,
  openPrintDocument,
  openCustomPrintDocument,
  preparePrintWindow,
} from "./printDocument";

export interface PrintContext {
  format?: ReportFormat;
  printedBy: string;
  fallbackTenantName?: string | null;
}

export interface StudentReportFilters {
  search?: string;
  groupId?: string;
  quranLevelId?: string;
  schoolLevelId?: string;
  level?: string;
  status?: string;
  motherStatus?: string;
  gender?: string;
  minAge?: string;
  maxAge?: string;
}

const attendanceLabel = (status: string) => status === "p"
  ? "حاضر"
  : status === "a"
    ? "غائب"
    : status === "unknown"
      ? "لم يتم تسجيله كحاضر أو غائب"
      : status || "غير محدد";

const teacherStatusLabel = (status: string) => status === "active"
  ? "نشط"
  : status === "inactive"
    ? "غير نشط"
    : status || "—";

function reportNotice(isTruncated: boolean, totalCount: number, shownCount: number): string | null {
  return isTruncated
    ? `يعرض التقرير ${shownCount.toLocaleString("ar-DZ")} سجلاً من أصل ${totalCount.toLocaleString("ar-DZ")} سجلاً لحماية أداء النظام.`
    : null;
}

function closePreparedWindow(popup?: Window): void {
  try { if (popup && !popup.closed) popup.close(); } catch { /* browser-managed */ }
}

export async function printStudentsReport(filters: StudentReportFilters, context: PrintContext): Promise<void> {
  const viewer = authStorage.viewerKey();
  const popup = context.format === "excel" ? undefined : preparePrintWindow();
  try {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value?.trim()) params.set(key, value.trim());
    });
    const response = await api.get<StudentListPrintReport>(`/reports/students${params.size ? `?${params.toString()}` : ""}`);
    const report: StudentListPrintReport = response.data;

    if (viewer !== authStorage.viewerKey()) throw new Error("تغيرت جلسة المستخدم.");
    openPrintDocument<StudentPrintRow>({
      format: context.format,
      title: "قائمة الطلاب",
      branding: report.branding,
      fallbackTenantName: context.fallbackTenantName,
      printedBy: context.printedBy,
      rows: report.students,
      landscape: true,
      notice: reportNotice(report.isTruncated, report.totalCount, report.students.length),
      summaryHtml: `<b>إجمالي الطلاب المطابقين:</b> ${escapeHtml(report.totalCount.toLocaleString("ar-DZ"))}`,
      columns: [
        { label: "#", value: (_row, index) => index + 1, className: "numeric" },
        { label: "رقم التسجيل", value: (row) => row.code },
        { label: "الاسم الكامل", value: (row) => row.fullName, className: "wide" },
        { label: "الفوج", value: (row) => row.groupName || "—" },
        { label: "المستوى القرآني", value: (row) => row.quranLevel || "—" },
        { label: "المستوى الدراسي", value: (row) => row.schoolLevel || "—" },
        { label: "الجنس", value: (row) => row.sex || "—" },
        { label: "ولي الأمر", value: (row) => row.guardianName || "—" },
        { label: "الهاتف", value: (row) => row.guardianPhone || "—", className: "numeric" },
        { label: "حضور", value: (row) => row.presentCount, className: "numeric" },
        { label: "غياب", value: (row) => row.absentCount, className: "numeric" },
      ],
    }, popup);
  } catch (error) {
    closePreparedWindow(popup);
    throw error;
  }
}

export async function printGroupReport(groupId: string, context: PrintContext): Promise<void> {
  const viewer = authStorage.viewerKey();
  const popup = context.format === "excel" ? undefined : preparePrintWindow();
  try {
    const response = await api.get<GroupPrintReport>(`/reports/groups/${encodeURIComponent(groupId)}`);
    const report: GroupPrintReport = response.data;
    const teacherNames = report.teachers.map((teacher) => teacher.name).join("، ") || "—";

    if (viewer !== authStorage.viewerKey()) throw new Error("تغيرت جلسة المستخدم.");
    openPrintDocument<StudentPrintRow>({
      format: context.format,
      title: `تقرير الفوج: ${report.groupName}`,
      branding: report.branding,
      fallbackTenantName: context.fallbackTenantName,
      printedBy: context.printedBy,
      rows: report.students,
      landscape: true,
      summaryHtml: [
        `<b>المستوى:</b> ${escapeHtml(report.level || "—")}`,
        `<b>القاعة:</b> ${escapeHtml(report.room || "—")}`,
        `<b>الحصص أسبوعياً:</b> ${escapeHtml(report.sessionsPerWeek)}`,
        `<b>التوقيت:</b> ${escapeHtml(report.scheduleTime || "—")}`,
        `<b>المعلمون:</b> ${escapeHtml(teacherNames)}`,
      ].join(" &nbsp; | &nbsp; "),
      columns: [
        { label: "#", value: (_row, index) => index + 1, className: "numeric" },
        { label: "رقم التسجيل", value: (row) => row.code },
        { label: "الطالب", value: (row) => row.fullName, className: "wide" },
        { label: "المستوى القرآني", value: (row) => row.quranLevel || "—" },
        { label: "المستوى الدراسي", value: (row) => row.schoolLevel || "—" },
        { label: "ولي الأمر", value: (row) => row.guardianName || "—" },
        { label: "الهاتف", value: (row) => row.guardianPhone || "—", className: "numeric" },
        { label: "حضور", value: (row) => row.presentCount, className: "numeric" },
        { label: "غياب", value: (row) => row.absentCount, className: "numeric" },
        { label: "متابعة تربوية", value: (row) => row.disciplineCount, className: "numeric" },
      ],
    }, popup);
  } catch (error) {
    closePreparedWindow(popup);
    throw error;
  }
}

export async function printTeachersReport(context: PrintContext): Promise<void> {
  const viewer = authStorage.viewerKey();
  const popup = context.format === "excel" ? undefined : preparePrintWindow();
  try {
    const response = await api.get<TeacherListPrintReport>("/reports/teachers");
    const report: TeacherListPrintReport = response.data;
    if (viewer !== authStorage.viewerKey()) throw new Error("تغيرت جلسة المستخدم.");
    openPrintDocument<TeacherPrintRow>({
      format: context.format,
      title: "قائمة المعلمين",
      branding: report.branding,
      fallbackTenantName: context.fallbackTenantName,
      printedBy: context.printedBy,
      rows: report.teachers,
      landscape: true,
      columns: [
        { label: "#", value: (_row, index) => index + 1, className: "numeric" },
        { label: "الاسم", value: (row) => row.name, className: "wide" },
        { label: "الشهادة", value: (row) => row.degree || "—" },
        { label: "الصفة", value: (row) => row.position || "—" },
        { label: "الحفظ", value: (row) => TEACHER_MEMORIZATION_LABELS[row.memorization] || "—" },
        { label: "الأفواج", value: (row) => row.groups.join("، ") || "—", className: "wide" },
        { label: "الهاتف", value: (row) => row.phone || "—", className: "numeric" },
        { label: "تاريخ التوظيف", value: (row) => formatPrintDate(row.hireDate) },
        { label: "الحالة", value: (row) => teacherStatusLabel(row.status) },
      ],
    }, popup);
  } catch (error) {
    closePreparedWindow(popup);
    throw error;
  }
}

export async function printScheduleReport(groupId: string | null, context: PrintContext): Promise<void> {
  const viewer = authStorage.viewerKey();
  const popup = context.format === "excel" ? undefined : preparePrintWindow();
  try {
    const response = await api.get<SchedulePrintReport>("/reports/schedule");
    const report: SchedulePrintReport = response.data;
    const rows: SchedulePrintRow[] = groupId
      ? report.sessions.filter((session: SchedulePrintRow) => session.groupId === groupId)
      : report.sessions;
    const selectedGroup = groupId ? rows[0]?.groupName : null;

    if (viewer !== authStorage.viewerKey()) throw new Error("تغيرت جلسة المستخدم.");
    openPrintDocument<SchedulePrintRow>({
      format: context.format,
      title: selectedGroup ? `الجدول الأسبوعي — ${selectedGroup}` : "الجدول الأسبوعي",
      branding: report.branding,
      fallbackTenantName: context.fallbackTenantName,
      printedBy: context.printedBy,
      rows,
      landscape: true,
      groupBy: (row) => dayLabel(row.day),
      columns: [
        { label: "الوقت", value: (row) => fmt12(row.startTime), className: "numeric" },
        { label: "الفوج", value: (row) => row.groupName },
        { label: "المادة", value: (row) => `${row.subjectIcon || "📚"} ${row.subjectName}` },
        { label: "المعلم", value: (row) => row.teacherName || "—" },
        { label: "المدة", value: (row) => `${row.durationMinutes} د`, className: "numeric" },
        { label: "القاعة", value: (row) => row.room || "—" },
        { label: "ملاحظات", value: (row) => row.notes || "—", className: "wide" },
      ],
      emptyText: "لا توجد حصص مطابقة للفلاتر الحالية.",
    }, popup);
  } catch (error) {
    closePreparedWindow(popup);
    throw error;
  }
}

export async function printSessionAttendanceReport(
  sessionId: string,
  date: string | null,
  context: PrintContext,
): Promise<void> {
  const viewer = authStorage.viewerKey();
  const popup = context.format === "excel" ? undefined : preparePrintWindow();
  try {
    const params = new URLSearchParams();
    if (date) params.set("date", date);
    const response = await api.get<SessionAttendancePrintReport>(
      `/reports/sessions/${encodeURIComponent(sessionId)}/attendance${params.size ? `?${params.toString()}` : ""}`,
    );
    const report: SessionAttendancePrintReport = response.data;

    if (viewer !== authStorage.viewerKey()) throw new Error("تغيرت جلسة المستخدم.");
    openPrintDocument<SessionAttendancePrintRow>({
      format: context.format,
      title: `تقرير الحضور — ${report.groupName}`,
      branding: report.branding,
      fallbackTenantName: context.fallbackTenantName,
      printedBy: context.printedBy,
      rows: report.attendance,
      landscape: true,
      notice: reportNotice(report.isTruncated, report.totalCount, report.attendance.length),
      summaryHtml: [
        `<b>المادة:</b> ${escapeHtml(report.subjectName)}`,
        `<b>الحصة:</b> ${escapeHtml(`${dayLabel(report.day)} ${fmt12(report.startTime)}`)}`,
        `<b>المعلم:</b> ${escapeHtml(report.teacherName || "—")}`,
        `<b>القاعة:</b> ${escapeHtml(report.room || "—")}`,
        date ? `<b>التاريخ:</b> ${escapeHtml(formatPrintDate(date))}` : "",
      ].filter(Boolean).join(" &nbsp; | &nbsp; "),
      columns: [
        { label: "#", value: (_row, index) => index + 1, className: "numeric" },
        { label: "رقم التسجيل", value: (row) => row.studentCode },
        { label: "الطالب", value: (row) => row.studentName, className: "wide" },
        { label: "التاريخ", value: (row) => formatPrintDate(row.date) },
        { label: "الحالة", value: (row) => attendanceLabel(row.status) },
        { label: "الحفظ", value: (row) => formatQuranProgress(row.memorization), className: "wide" },
        { label: "المراجعة", value: (row) => formatQuranProgress(row.revision), className: "wide" },
        { label: "المتون", value: (row) => formatQuranProgress(row.matn || []), className: "wide" },
        { label: "ملاحظات", value: (row) => row.notes || "—", className: "wide" },
      ],
    }, popup);
  } catch (error) {
    closePreparedWindow(popup);
    throw error;
  }
}

export async function printStudentAttendanceHistoryReport(studentId: string, context: PrintContext): Promise<void> {
  const viewer = authStorage.viewerKey();
  const popup = context.format === "excel" ? undefined : preparePrintWindow();
  try {
    const response = await api.get<StudentAttendanceHistoryPrintReport>(
      `/reports/students/${encodeURIComponent(studentId)}/attendance-history/print`,
    );
    const report: StudentAttendanceHistoryPrintReport = response.data;

    if (viewer !== authStorage.viewerKey()) throw new Error("تغيرت جلسة المستخدم.");
    openPrintDocument<StudentAttendanceHistoryItem>({
      format: context.format,
      title: `سجل الحضور — ${report.studentName}`,
      branding: report.branding,
      fallbackTenantName: context.fallbackTenantName,
      printedBy: context.printedBy,
      rows: report.attendance,
      landscape: true,
      notice: reportNotice(report.isTruncated, report.totalCount, report.attendance.length),
      summaryHtml: [
        `<b>الطالب:</b> ${escapeHtml(report.studentName)}`,
        `<b>رقم التسجيل:</b> ${escapeHtml(report.studentCode)}`,
        `<b>الفوج:</b> ${escapeHtml(report.groupName || "—")}`,
        `<b>إجمالي السجلات:</b> ${escapeHtml(report.totalCount.toLocaleString("ar-DZ"))}`,
      ].join(" &nbsp; | &nbsp; "),
      columns: [
        { label: "التاريخ", value: (row) => formatPrintDate(row.date) },
        { label: "الحالة", value: (row) => attendanceLabel(row.status) },
        { label: "الفوج", value: (row) => row.groupName },
        { label: "الحصة", value: (row) => `${dayLabel(row.sessionDay)} ${fmt12(row.sessionStartTime)}` },
        { label: "المادة", value: (row) => row.subjectName },
        { label: "الحفظ", value: (row) => formatQuranProgress(row.memorization), className: "wide" },
        { label: "المراجعة", value: (row) => formatQuranProgress(row.revision), className: "wide" },
        { label: "المتون", value: (row) => formatQuranProgress(row.matn || []), className: "wide" },
        { label: "ملاحظات", value: (row) => row.attendanceNotes || "—", className: "wide" },
      ],
    }, popup);
  } catch (error) {
    closePreparedWindow(popup);
    throw error;
  }
}

function formatAttendanceDiscipline(row: AttendanceSessionDetailPrintRow): string {
  if (!row.discipline?.length) return "—";
  return row.discipline.map((item) => [
    item.reason && `السبب: ${item.reason}`,
    item.method && `الإجراء: ${item.method}`,
    item.punishment && `العقوبة: ${item.punishment}`,
    item.notes && `ملاحظات: ${item.notes}`,
  ].filter(Boolean).join(" · ")).join(" | ");
}

function attendanceDetailColumns<T extends AttendanceSessionDetailPrintRow>() {
  return [
    { label: "التاريخ", value: (row: T) => formatPrintDate(row.date) },
    { label: "الحالة", value: (row: T) => attendanceLabel(row.status) },
    { label: "الفوج", value: (row: T) => row.groupName },
    { label: "الحصة", value: (row: T) => `${dayLabel(row.sessionDay)} ${fmt12(row.sessionStartTime)} · ${row.durationMinutes} د` },
    { label: "المادة", value: (row: T) => row.subjectName },
    { label: "المعلم", value: (row: T) => row.teacherName || "—" },
    { label: "القاعة", value: (row: T) => row.room || "—" },
    { label: "الحفظ", value: (row: T) => formatQuranProgress(row.memorization), className: "wide" },
    { label: "المراجعة", value: (row: T) => formatQuranProgress(row.revision), className: "wide" },
    { label: "المتون", value: (row: T) => formatQuranProgress(row.matn || []), className: "wide" },
    { label: "المتابعة التربوية", value: (row: T) => formatAttendanceDiscipline(row), className: "wide" },
    { label: "ملاحظات الحضور", value: (row: T) => row.attendanceNotes || "—", className: "wide" },
    { label: "ملاحظات الحصة", value: (row: T) => row.sessionNotes || "—", className: "wide" },
  ];
}

export async function printStudentAttendanceDetailReport(
  studentId: string,
  fromDate: string,
  toDate: string,
  context: PrintContext,
): Promise<void> {
  const viewer = authStorage.viewerKey();
  const popup = context.format === "excel" ? undefined : preparePrintWindow();
  try {
    const params = new URLSearchParams({ fromDate, toDate });
    const response = await api.get<StudentAttendanceDetailPrintReport>(
      `/reports/students/${encodeURIComponent(studentId)}/attendance-detail?${params.toString()}`,
    );
    const report = response.data;
    if (viewer !== authStorage.viewerKey()) throw new Error("تغيرت جلسة المستخدم.");
    openPrintDocument<AttendanceSessionDetailPrintRow>({
      format: context.format,
      title: `سجل الحضور المفصل — ${report.studentName}`,
      branding: report.branding,
      fallbackTenantName: context.fallbackTenantName,
      printedBy: context.printedBy,
      rows: report.sessions,
      columns: attendanceDetailColumns<AttendanceSessionDetailPrintRow>(),
      landscape: true,
      summaryHtml: [
        `<b>الطالب:</b> ${escapeHtml(report.studentName)}`,
        `<b>رقم التسجيل:</b> ${escapeHtml(report.studentCode)}`,
        `<b>الفوج:</b> ${escapeHtml(report.groupName || "—")}`,
        `<b>الفترة:</b> ${escapeHtml(formatPrintDate(report.fromDate))} — ${escapeHtml(formatPrintDate(report.toDate))}`,
      ].join(" &nbsp; | &nbsp; "),
      emptyText: "لا توجد حصص ضمن الفترة المحددة.",
    }, popup);
  } catch (error) {
    closePreparedWindow(popup);
    throw error;
  }
}

type GroupAttendanceFlatRow = AttendanceSessionDetailPrintRow & {
  studentCode: string;
  studentName: string;
};

export async function printGroupAttendanceDetailReport(
  groupId: string,
  fromDate: string,
  toDate: string,
  context: PrintContext,
): Promise<void> {
  const viewer = authStorage.viewerKey();
  const popup = context.format === "excel" ? undefined : preparePrintWindow();
  try {
    const params = new URLSearchParams({ fromDate, toDate });
    const response = await api.get<GroupAttendanceDetailPrintReport>(
      `/reports/groups/${encodeURIComponent(groupId)}/attendance-detail?${params.toString()}`,
    );
    const report = response.data;
    const rows: GroupAttendanceFlatRow[] = report.students.flatMap((student: GroupAttendanceDetailStudent) =>
      student.sessions.map((session: AttendanceSessionDetailPrintRow) => ({
        ...session,
        studentCode: student.studentCode,
        studentName: student.studentName,
      })),
    );

    if (viewer !== authStorage.viewerKey()) throw new Error("تغيرت جلسة المستخدم.");
    openPrintDocument<GroupAttendanceFlatRow>({
      format: context.format,
      title: `سجل الحضور المفصل للفوج — ${report.groupName}`,
      branding: report.branding,
      fallbackTenantName: context.fallbackTenantName,
      printedBy: context.printedBy,
      rows,
      landscape: true,
      summaryHtml: [
        `<b>الفوج:</b> ${escapeHtml(report.groupName)}`,
        `<b>عدد الطلاب:</b> ${escapeHtml(report.students.length.toLocaleString("ar-DZ"))}`,
        `<b>الفترة:</b> ${escapeHtml(formatPrintDate(report.fromDate))} — ${escapeHtml(formatPrintDate(report.toDate))}`,
      ].join(" &nbsp; | &nbsp; "),
      groupBy: (row) => `${row.studentName} — ${row.studentCode}`,
      columns: attendanceDetailColumns<GroupAttendanceFlatRow>(),
      emptyText: "لا توجد حصص ضمن الفترة المحددة.",
    }, popup);
  } catch (error) {
    closePreparedWindow(popup);
    throw error;
  }
}

export interface SchoolReportPeriod {
  fromDate: string;
  toDate: string;
}

const TEACHER_MEMORIZATION_COLUMNS: Array<{ value: TeacherMemorization; label: string }> = [
  { value: "asMuchAsPossible", label: TEACHER_MEMORIZATION_LABELS.asMuchAsPossible },
  { value: "quarter", label: TEACHER_MEMORIZATION_LABELS.quarter },
  { value: "half", label: TEACHER_MEMORIZATION_LABELS.half },
  { value: "moreThanHalf", label: TEACHER_MEMORIZATION_LABELS.moreThanHalf },
  { value: "completeQuran", label: TEACHER_MEMORIZATION_LABELS.completeQuran },
];

const REPORT_ARABIC_MONTHS = [
  "جانفي", "فيفري", "مارس", "أفريل", "ماي", "جوان",
  "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
] as const;

function reportMonthName(dateOnly: string): string {
  const month = Number(dateOnly.slice(5, 7));
  return month >= 1 && month <= 12 ? REPORT_ARABIC_MONTHS[month - 1] : "—";
}

function formatMemorizationPoint(point: QuranMemorizationPoint | null): string {
  if (!point) return "—";
  return `سورة ${point.surahName}${point.ayah ? `، الآية ${point.ayah}` : ""}`;
}

function formatMemorizationRange(fromPoint: QuranMemorizationPoint | null, toPoint: QuranMemorizationPoint | null): string {
  if (!fromPoint && !toPoint) return "—";
  if (!fromPoint) return `إلى ${formatMemorizationPoint(toPoint)}`;
  if (!toPoint) return `من ${formatMemorizationPoint(fromPoint)}`;
  return `من ${formatMemorizationPoint(fromPoint)} إلى ${formatMemorizationPoint(toPoint)}`;
}

export async function printQuranEducationStatisticsReport(
  period: SchoolReportPeriod,
  context: PrintContext,
): Promise<void> {
  const viewer = authStorage.viewerKey();
  const popup = context.format === "excel" ? undefined : preparePrintWindow();
  try {
    const params = new URLSearchParams({ fromDate: period.fromDate, toDate: period.toDate });
    const response = await api.get<QuranEducationStatisticsReport>(
      `/reports/quran-education-statistics?${params.toString()}`,
    );
    const report = response.data;
    const c = report;
    const tenantName = report.branding.tenantName || context.fallbackTenantName || report.summary.schoolName;
    const teacherLogo = report.branding.tenantLogoUrl
      ? `<img src="${escapeHtml(report.branding.tenantLogoUrl)}" alt="شعار ${escapeHtml(tenantName)}" />`
      : "";
    const fromMonth = reportMonthName(report.fromDate);
    const toMonth = reportMonthName(report.toDate);

    const teacherSummaryRows = report.teachers.length
      ? report.teachers.map((teacher) => `
          <tr>
            <td class="teacher-name-cell">${escapeHtml(teacher.teacherName)}</td>
            <td>${escapeHtml(teacher.position || "—")}</td>
            <td class="numeric-cell">${escapeHtml(teacher.studentsCount.toLocaleString("ar-DZ"))}</td>
            ${TEACHER_MEMORIZATION_COLUMNS.map(({ value }) => `<td class="check-cell">${teacher.memorization === value ? "✓" : ""}</td>`).join("")}
          </tr>`).join("")
      : `<tr><td colspan="8" class="empty-cell">لا يوجد مؤطرون مسجلون.</td></tr>`;

    const teacherPages = report.teacherFollowUps.map((teacher) => {
      const rows = teacher.students.length
        ? teacher.students.map((student, index) => `
            <tr>
              <td class="numeric-cell">${escapeHtml((index + 1).toLocaleString("ar-DZ"))}</td>
              <td>${escapeHtml(student.firstName)}</td>
              <td>${escapeHtml(student.lastName)}</td>
              <td class="memorization-range">${escapeHtml(formatMemorizationRange(student.fromPoint, student.toPoint))}</td>
            </tr>`).join("")
        : `<tr><td colspan="4" class="empty-cell">لا يوجد تلاميذ نشطون مسندون إلى هذا المؤطر.</td></tr>`;

      const months = teacher.monthsArabic.length
        ? teacher.monthsArabic.join("، ")
        : `${fromMonth}، ${toMonth}`;

      return `
        <section class="teacher-follow-up-page">
          <header class="teacher-page-brand">
            <div class="teacher-page-logo">${teacherLogo}</div>
            <div class="teacher-page-school-name">${escapeHtml(tenantName)}</div>
          </header>
          <section class="teacher-meta-vector">
            <div><span>اسم المؤطر</span><strong>${escapeHtml(teacher.teacherName)}</strong></div>
            <div><span>الصفة</span><strong>${escapeHtml(teacher.position || "—")}</strong></div>
            <div><span>الشهادة</span><strong>${escapeHtml(teacher.degree || "—")}</strong></div>
          </section>
          <h2 class="teacher-follow-up-title">
            متابعة التعليم القراني للثلاثي ${escapeHtml(teacher.trimesterLabel)} لعام ${escapeHtml(teacher.year)} لأشهر ${escapeHtml(months)}
          </h2>
          <table class="teacher-follow-up-table">
            <thead>
              <tr>
                <th>الرقم</th>
                <th>الاسم</th>
                <th>اللقب</th>
                <th>المحفوظ من شهر ${escapeHtml(fromMonth)} إلى شهر ${escapeHtml(toMonth)}</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
          <section class="teacher-gender-summary">
            <div><span>عدد الذكور</span><strong>${escapeHtml(teacher.maleCount.toLocaleString("ar-DZ"))}</strong></div>
            <div><span>عدد الإناث</span><strong>${escapeHtml(teacher.femaleCount.toLocaleString("ar-DZ"))}</strong></div>
          </section>
        </section>`;
    }).join("");

    const bodyHtml = `
      <div class="official-directorate">${escapeHtml(report.directorateTitle)}</div>
      <h2 class="official-title">${escapeHtml(report.documentTitle)}</h2>
      <section class="stat-vector">
        <div><span>اسم المدرسة</span><strong>${escapeHtml(report.summary.schoolName)}</strong></div>
        <div><span>المدينة</span><strong>${escapeHtml(report.summary.city)}</strong></div>
        <div><span>عدد الأقسام</span><strong>${escapeHtml(report.summary.classesCount)}</strong></div>
        <div><span>عدد الأفواج</span><strong>${escapeHtml(report.summary.groupsCount)}</strong></div>
      </section>
      <table class="official-stat-table">
        <thead>
          <tr><th colspan="4">الأطفال الصغار</th><th colspan="8">المتمدرسون</th></tr>
          <tr>
            <th colspan="2">أقل من 5 سنوات</th><th colspan="2">من 5 إلى 6 سنوات</th>
            <th colspan="2">ابتدائي</th><th colspan="2">متوسط</th><th colspan="2">ثانوي</th><th colspan="2">جامعي</th>
          </tr>
          <tr>${Array.from({ length: 6 }, () => "<th>ذكور</th><th>إناث</th>").join("")}</tr>
        </thead>
        <tbody><tr>
          <td>${c.youngChildren.underFive.male}</td><td>${c.youngChildren.underFive.female}</td>
          <td>${c.youngChildren.fiveToSix.male}</td><td>${c.youngChildren.fiveToSix.female}</td>
          <td>${c.enrolledStudents.primary.male}</td><td>${c.enrolledStudents.primary.female}</td>
          <td>${c.enrolledStudents.middle.male}</td><td>${c.enrolledStudents.middle.female}</td>
          <td>${c.enrolledStudents.secondary.male}</td><td>${c.enrolledStudents.secondary.female}</td>
          <td>${c.enrolledStudents.university.male}</td><td>${c.enrolledStudents.university.female}</td>
        </tr></tbody>
      </table>
      <h3 class="official-section-title">بيانات المؤطرين</h3>
      <table class="official-teacher-table">
        <thead>
          <tr>
            <th rowspan="2">المؤطر</th>
            <th rowspan="2">الصفة</th>
            <th rowspan="2">عدد التلاميذ</th>
            <th colspan="5">الحفظ</th>
          </tr>
          <tr>${TEACHER_MEMORIZATION_COLUMNS.map(({ label }) => `<th>${escapeHtml(label)}</th>`).join("")}</tr>
        </thead>
        <tbody>${teacherSummaryRows}</tbody>
      </table>
      ${teacherPages}`;

    if (viewer !== authStorage.viewerKey()) throw new Error("تغيرت جلسة المستخدم.");
    openCustomPrintDocument({
      format: context.format,
      title: report.documentTitle,
      branding: report.branding,
      fallbackTenantName: context.fallbackTenantName,
      printedBy: context.printedBy,
      bodyHtml,
      excelSheets: context.format === "excel" ? [
        { name: "إحصائيات المدرسة", rows: [
          ["المدرسة", c.summary.schoolName], ["المدينة", c.summary.city], ["عدد الأقسام", c.summary.classesCount], ["عدد الأفواج", c.summary.groupsCount],
          ["من", c.fromDate], ["إلى", c.toDate], ["الفئة", "ذكور", "إناث"],
          ...([["أقل من 5 سنوات", c.youngChildren.underFive], ["من 5 إلى 6 سنوات", c.youngChildren.fiveToSix],
            ["ابتدائي", c.enrolledStudents.primary], ["متوسط", c.enrolledStudents.middle],
            ["ثانوي", c.enrolledStudents.secondary], ["جامعي", c.enrolledStudents.university]] as const).map(([label, count]) => [label, count.male, count.female]),
        ] },
        { name: "المؤطرون", rows: [["المؤطر", "الصفة", "عدد التلاميذ", "الحفظ"], ...c.teachers.map(t => [t.teacherName, t.position, t.studentsCount, TEACHER_MEMORIZATION_LABELS[t.memorization] || t.memorization])] },
        { name: "متابعة الحفظ", rows: [["المؤطر", "الصفة", "الشهادة", "الثلاثي", "السنة", "الأشهر", "الاسم", "اللقب", "الجنس", "سورة البداية", "آية البداية", "سورة النهاية", "آية النهاية"],
          ...c.teacherFollowUps.flatMap(t => t.students.map(student => [t.teacherName, t.position, t.degree, t.trimesterLabel, t.year, t.monthsArabic.join("، "), student.firstName, student.lastName, student.sex, student.fromPoint?.surahName, student.fromPoint?.ayah, student.toPoint?.surahName, student.toPoint?.ayah]))] },
        { name: "ملخص المتابعة", rows: [["المؤطر", "ذكور", "إناث"], ...c.teacherFollowUps.map(t => [t.teacherName, t.maleCount, t.femaleCount])] },
      ] : undefined,
      landscape: true,
      extraCss: `
        .official-directorate { text-align: center; font-weight: 700; font-size: 14px; margin: 6px 0; }
        .official-title { text-align: center; font-size: 16px; line-height: 1.6; margin: 8px 0 14px; }
        .official-section-title { text-align: center; font-size: 14px; margin: 14px 0 7px; }
        .stat-vector { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 8px 0 16px; }
        .stat-vector > div, .teacher-meta-vector > div, .teacher-gender-summary > div { display: grid; grid-template-columns: auto 1fr; gap: 8px; align-items: end; }
        .stat-vector span, .teacher-meta-vector span, .teacher-gender-summary span { font-weight: 700; white-space: nowrap; }
        .stat-vector strong, .teacher-meta-vector strong, .teacher-gender-summary strong { min-height: 22px; border-bottom: 1px solid #163c2c; padding: 0 8px 3px; text-align: center; }
        .official-stat-table th, .official-teacher-table th { font-size: 10px; }
        .official-stat-table td { font-size: 12px; font-weight: 700; }
        .official-teacher-table { table-layout: fixed; }
        .official-teacher-table th:first-child { width: 18%; }
        .official-teacher-table th:nth-child(2) { width: 13%; }
        .official-teacher-table .teacher-name-cell { font-weight: 700; text-align: right; }
        .official-teacher-table .check-cell { font-size: 18px; font-weight: 800; line-height: 1; }
        .numeric-cell { direction: ltr; font-variant-numeric: tabular-nums; }
        .empty-cell { padding: 18px; color: #667; }
        .teacher-follow-up-page { break-before: page; page-break-before: always; padding-top: 2mm; }
        .teacher-page-brand { display: grid; grid-template-columns: 76px 1fr; gap: 14px; align-items: center; border-bottom: 2px solid #c69a34; padding: 0 4px 9px; margin-bottom: 10px; }
        .teacher-page-logo { width: 70px; min-height: 56px; display: flex; align-items: center; justify-content: center; }
        .teacher-page-logo img { width: 64px; height: 64px; object-fit: contain; border-radius: 50%; }
        .teacher-page-school-name { font-size: 20px; font-weight: 800; color: #0c4931; }
        .teacher-meta-vector { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin: 8px 0 12px; }
        .teacher-follow-up-title { text-align: center; font-size: 16px; line-height: 1.7; margin: 8px 0 12px; }
        .teacher-follow-up-table { table-layout: fixed; }
        .teacher-follow-up-table th:nth-child(1) { width: 8%; }
        .teacher-follow-up-table th:nth-child(2), .teacher-follow-up-table th:nth-child(3) { width: 20%; }
        .teacher-follow-up-table th:nth-child(4) { width: 52%; }
        .teacher-follow-up-table .memorization-range { text-align: right; line-height: 1.7; }
        .teacher-gender-summary { display: grid; grid-template-columns: repeat(2, minmax(180px, 1fr)); gap: 40px; width: min(620px, 100%); margin: 14px auto 0; }
        @media print {
          .teacher-page-brand, .teacher-meta-vector, .teacher-follow-up-title { break-after: avoid; page-break-after: avoid; }
        }
      `,
    }, popup);
  } catch (error) {
    closePreparedWindow(popup);
    throw error;
  }
}
