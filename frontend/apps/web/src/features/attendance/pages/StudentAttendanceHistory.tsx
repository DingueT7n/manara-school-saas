import type { ReportFormat } from "../../reports/printDocument";
import { useState } from "react";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import { QuranTargetSummary } from "../../quran/components/QuranTargetSummary";
import { useAuth } from "../../../shared/session/useAuth";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import api from "../../../shared/api/api";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { printStudentAttendanceHistoryReport } from "../../reports/printReports";
import type { StudentAttendanceHistoryItem } from "../../../shared/contracts/index";
import { dayLabel, fmt12 } from "../../../shared/contracts/index";

const STATUS_LABELS: Record<string, string> = {
  p: "حاضر",
  a: "غائب",
  unknown: "غير محدد",
};

function formatDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("ar-DZ");
}

export default function StudentAttendanceHistory() {
  const { session, user, tenant } = useAuth();
  const studentId = session?.user.studentId;
  const url = studentId
    ? `/reports/students/${encodeURIComponent(studentId)}/attendance-history`
    : null;
  const pagination = useCursorPagination<StudentAttendanceHistoryItem>(url, 20, api, true);
  const [reportPrinting, setReportPrinting] = useState(false);
  const [reportError, setReportError] = useState("");

  const printHistory = async (format: ReportFormat = "pdf") => {
    if (!studentId) return;
    setReportPrinting(true);
    setReportError("");
    try {
      await printStudentAttendanceHistoryReport(studentId, {
        format,
        printedBy: user?.fullname || user?.username || "المستخدم",
        fallbackTenantName: tenant?.name,
      });
    } catch (requestError) {
      setReportError(getApiErrorMessage(requestError, "تعذر تجهيز سجل الحضور للطباعة"));
    } finally {
      setReportPrinting(false);
    }
  };

  if (!studentId) {
    return (
      <div className="page act">
        <div className="alert aw">⚠️ حسابك غير مرتبط بملف طالب. تواصل مع إدارة المؤسسة.</div>
      </div>
    );
  }

  return (
    <div className="page act">
      <div className="card student-discipline-intro">
        <div>
          <strong>✅ سجل الحضور الكامل</strong>
          <p>يعرض كل حصصك المسجلة، سواء تضمنت نشاطاً قرآنياً أم لا.</p>
        </div>
        <div className="student-history-actions">
          <span>{pagination.totalCount ?? pagination.items.length} سجل</span>
          <>
            <button className="btn btn-o btn-sm" disabled={reportPrinting} onClick={() => void printHistory()}>
            {reportPrinting ? "جارٍ التجهيز..." : "PDF — طباعة السجل"}
          </button>
            <button className="btn btn-o btn-sm" disabled={reportPrinting} onClick={() => void printHistory("excel")}>Excel</button>
          </>
        </div>
      </div>

      {pagination.error && <div className="alert aw">⚠️ {pagination.error}</div>}
      {reportError && <div className="alert aw">⚠️ {reportError}</div>}

      <div className="student-discipline-list">
        {pagination.items.length ? pagination.items.map((item) => (
          <article className="card student-discipline-card" key={item.attendanceId}>
            <header>
              <strong>{item.subjectName}</strong>
              <time>{formatDate(item.date)}</time>
            </header>
            <dl>
              <div><dt>الحالة</dt><dd><span className={`b ${item.status === "p" ? "bg" : item.status === "a" ? "br" : "bo"}`}>{STATUS_LABELS[item.status] || item.status}</span></dd></div>
              <div><dt>الفوج</dt><dd>{item.groupName}</dd></div>
              <div><dt>الحصة</dt><dd>{dayLabel(item.sessionDay)} · {fmt12(item.sessionStartTime)}</dd></div>
              <div><dt>ملاحظات الحضور</dt><dd>{item.attendanceNotes || "لا توجد ملاحظات."}</dd></div>
              <div><dt>{item.recordedBy?.isUpdate ? "آخر تحديث بواسطة" : "سجله"}</dt><dd>{item.recordedBy?.displayName || (item.recordedBy ? "مستخدم سابق" : "غير متاح")}</dd></div>
            </dl>
            <div className="quran-log-section">
              <h4>📖 الحفظ الجديد</h4>
              <QuranTargetSummary items={item.memorization || []} showOutcome emptyText="لم يسجل حفظ جديد" />
            </div>
            <div className="quran-log-section revision">
              <h4>🔄 المراجعة</h4>
              <QuranTargetSummary items={item.revision || []} showOutcome emptyText="لم تسجل مراجعة" />
            </div>
                {!!item.matn?.length && <div className="quran-log-section matn"><h4>المتون</h4><QuranTargetSummary items={item.matn} showOutcome /></div>}
          </article>
        )) : (
          <div className="card empty-state">
            {pagination.loading ? "جارٍ تحميل سجل الحضور..." : "لا توجد سجلات حضور في ملفك."}
          </div>
        )}
      </div>

      <CursorPaginationControls
        page={pagination.page}
        pageSize={pagination.pageSize}
        onPageSizeChange={pagination.setPageSize}
        totalCount={pagination.totalCount}
        canPrevious={pagination.canPrevious}
        hasNextPage={pagination.hasNextPage}
        loading={pagination.loading}
        onPrevious={pagination.previousPage}
        onNext={pagination.nextPage}
      />
    </div>
  );
}
