import type { ReportFormat } from "../../reports/printDocument";
import { useMemo, useState } from "react";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import { QuranTargetSummary } from "../components/QuranTargetSummary";
import { localDate as toDateInputValue, validDateRange } from "../../../shared/utils/localDate";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useApi } from "../../../shared/hooks/useApi";
import { useCursorCollection } from "../../../shared/hooks/useCursorCollection";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import { useSchoolReferenceData } from "../../reference-data/useSchoolReferenceData";
import { useAuth } from "../../../shared/session/useAuth";
import api from "../../../shared/api/api";
import type { HifzLog, QuranCatalog, StudentLookup } from "../../../shared/contracts/index";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { printGroupAttendanceDetailReport, printStudentAttendanceDetailReport } from "../../reports/printReports";
import { SURAHS, SURAH_AYAH_COUNT, dayLabel, fmt12 } from "../../../shared/contracts/index";


function oneMonthBefore(date: Date): Date {
  const previousMonthLastDay = new Date(date.getFullYear(), date.getMonth(), 0).getDate();
  return new Date(date.getFullYear(), date.getMonth() - 1, Math.min(date.getDate(), previousMonthLastDay));
}

export default function Quran() {
  const { user, tenant, isAdmin, isTeacher } = useAuth();
  const { data: references } = useSchoolReferenceData();
  const groups = references?.groups || [];
  const { data: catalog } = useApi<QuranCatalog>("/quran/catalog");
  const [groupId, setGroupId] = useState("");
  const [studentId, setStudentId] = useState("");
  const today = useMemo(() => new Date(), []);
  const [fromDate, setFromDate] = useState(() => toDateInputValue(oneMonthBefore(today)));
  const [toDate, setToDate] = useState(() => toDateInputValue(today));
  const [reportPrinting, setReportPrinting] = useState<"student" | "group" | null>(null);
  const [reportError, setReportError] = useState("");

  const studentLookupUrl = groupId
    ? `/lookups/students?groupId=${encodeURIComponent(groupId)}&limit=500`
    : null;
  const logUrl = studentId
    ? `/attendance/quran-log?studentId=${encodeURIComponent(studentId)}`
    : null;

  const { data: students, error: studentsError, loading: studentsLoading, refetch: refetchStudents } = useApi<StudentLookup[]>(studentLookupUrl, { staleTimeMs: 60_000 });
  const logPagination = useCursorPagination<HifzLog>(logUrl, 12, api, true);
  const { data: completeLog, error: completeLogError, loading: completeLogLoading, refetch: refetchCompleteLog } = useCursorCollection<HifzLog>(logUrl, {
    pageSize: 100,
    maxItems: 1000,
    staleTimeMs: 30_000,
  });

  const printAction = useExclusiveAction();
  const dateRangeValid = validDateRange(fromDate, toDate, toDateInputValue(today));

  const selectedStudent = (students || []).find((student) => student.id === studentId) || null;
  const progressSource = completeLog || logPagination.items;

  const surahProgress = useMemo(() => {
    const memorized = new Set<number>();
    const inProgress = new Set<number>();

    progressSource.forEach((entry) => {
      (entry.memorization || []).forEach((item) => {
        if (!item.surahNumber || item.outcome === "notCompleted") return;
        const endNumber = item.endSurahNumber ?? item.surahNumber;
        for (let number = item.surahNumber; number <= endNumber; number += 1) {
          const total = catalog?.surahs.find(surah => surah.number === number)?.ayahCount;
          const coversStart = number > item.surahNumber || item.fromAyah == null || item.fromAyah === 1;
          const coversEnd = number < endNumber || item.toAyah == null || Boolean(total && item.toAyah >= total);
          if (item.outcome === "completed" && coversStart && coversEnd) memorized.add(number);
          else inProgress.add(number);
        }
      });

      if (!entry.memorization?.length && entry.hifzSurah) {
        const legacyNumber = (catalog?.surahs || []).find((item) => item.nameArabic === entry.hifzSurah)?.number
          || SURAHS.indexOf(entry.hifzSurah) + 1;
        if (legacyNumber > 0) {
          const total = catalog?.surahs.find((item) => item.number === legacyNumber)?.ayahCount
            || SURAH_AYAH_COUNT[entry.hifzSurah];
          const to = Number(entry.hifzTo);
          if (total && to >= total) memorized.add(legacyNumber);
          else inProgress.add(legacyNumber);
        }
      }
    });

    memorized.forEach((number) => inProgress.delete(number));
    return { memorized, inProgress };
  }, [catalog, progressSource]);

  const surahs = catalog?.surahs || SURAHS.map((nameArabic, index) => ({
    number: index + 1,
    nameArabic,
    nameEnglish: "",
    ayahCount: SURAH_AYAH_COUNT[nameArabic] || 0,
  }));

  const groupOverview = groupId && (students || []).length > 0 && (
    <>
      <div className="stitle">📊 نظرة عامة على الفوج</div>
      <div className="card">
        <div className="tw">
          <table>
            <thead><tr><th>الطالب</th><th>رقم التسجيل</th><th>المستوى القرآني</th><th>المستوى الدراسي</th></tr></thead>
            <tbody>
              {(students || []).map((item) => (
                <tr key={item.id}>
                  <td><strong>{item.fullName}</strong></td>
                  <td><span className="b bb">{item.code}</span></td>
                  <td>{item.quranLevel || "—"}</td>
                  <td>{item.schoolLevel || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );

  const printContext = {
    printedBy: user?.fullname || user?.username || "المستخدم",
    fallbackTenantName: tenant?.name,
  };

  const printStudentAttendance = (format: ReportFormat = "pdf") => printAction.run(async () => {
    if (!studentId || !dateRangeValid) return;
    setReportPrinting("student");
    setReportError("");
    try {
      await printStudentAttendanceDetailReport(studentId, fromDate, toDate, { ...printContext, format });
    } catch (requestError) {
      setReportError(getApiErrorMessage(requestError, "تعذر تجهيز تقرير حضور الطالب"));
    } finally {
      setReportPrinting(null);
    }
  });

  const printGroupAttendance = (format: ReportFormat = "pdf") => printAction.run(async () => {
    if (!groupId || !dateRangeValid) return;
    setReportPrinting("group");
    setReportError("");
    try {
      await printGroupAttendanceDetailReport(groupId, fromDate, toDate, { ...printContext, format });
    } catch (requestError) {
      setReportError(getApiErrorMessage(requestError, "تعذر تجهيز تقرير حضور الفوج"));
    } finally {
      setReportPrinting(null);
    }
  });

  return (
    <div className="page act">
      {reportError && <div className="alert aw" role="alert">⚠️ {reportError}</div>}
      <QueryFeedback loading={logPagination.loading} error={logPagination.error} onRetry={logPagination.refetch} />

      <QueryFeedback loading={studentsLoading} error={studentsError} onRetry={refetchStudents} />
      {!dateRangeValid && <div className="alert aw" role="alert">اختر نطاق تواريخ صحيحاً للتقرير.</div>}
      <div className="card quran-page-filters">
        <div className="fgg">
          <label>الفوج</label>
          <select aria-label="الفوج" disabled={printAction.busy} value={groupId} onChange={(event) => { setStudentId(""); setReportError(""); setGroupId(event.target.value); }}>
            <option value="">اختر فوجاً</option>
            {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </div>
        <div className="fgg">
          <label>الطالب</label>
          <select value={studentId} onChange={(event) => setStudentId(event.target.value)} aria-label="الطالب" disabled={!groupId || studentsLoading || printAction.busy}>
            <option value="">اختر طالباً</option>
            {(students || []).map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}
          </select>
        </div>
        <div className="fgg">
          <label>من تاريخ</label>
          <input aria-label="من تاريخ" disabled={printAction.busy} type="date" value={fromDate} max={toDate} onChange={(event) => setFromDate(event.target.value)} />
        </div>
        <div className="fgg">
          <label>إلى تاريخ</label>
          <input aria-label="إلى تاريخ" disabled={printAction.busy} type="date" value={toDate} min={fromDate} max={toDateInputValue(today)} onChange={(event) => setToDate(event.target.value)} />
        </div>
        {groupId && (isAdmin || isTeacher) && (
          <div className="fgg quran-report-action">
            <label>تقرير الفوج</label>
            <>
              <button className="btn btn-o" disabled={printAction.busy || !dateRangeValid} onClick={() => void printGroupAttendance()}>
              {reportPrinting === "group" ? "جارٍ تجهيز التقرير..." : "PDF — طباعة حضور كل طلاب الفوج"}
            </button>
              <button className="btn btn-o" disabled={printAction.busy || !dateRangeValid} onClick={() => void printGroupAttendance("excel")}>Excel</button>
            </>
          </div>
        )}
        {studentId && (
          <div className="fgg quran-report-action">
            <label>تقرير الطالب</label>
            <>
              <button className="btn btn-p" disabled={printAction.busy || !dateRangeValid} onClick={() => void printStudentAttendance()}>
              {reportPrinting === "student" ? "جارٍ تجهيز التقرير..." : "PDF — طباعة سجل الحضور المفصل"}
            </button>
              <button className="btn btn-p" disabled={printAction.busy || !dateRangeValid} onClick={() => void printStudentAttendance("excel")}>Excel</button>
            </>
          </div>
        )}
      </div>

      {studentId ? (
        <>
          <div className="stitle quran-log-title">
            📋 سجل الحفظ والمراجعة
            {selectedStudent && <small className="quran-selected-student">{selectedStudent.fullName}</small>}
          </div>
          <div className="quran-log-list">
            {logPagination.items.length ? logPagination.items.map((item) => (
              <article className="card quran-log-card" key={item.id}>
                <header>
                  <strong>{new Date(item.date).toLocaleDateString("ar-DZ")}</strong>
                  <div>
                    <span>{dayLabel(item.sessionDay) || "—"} {fmt12(item.sessionStartTime)}</span>
                    <span className={`b ${item.status === "a" ? "br" : "bg"}`}>{item.status === "a" ? "غائب" : "حاضر"}</span>
                  </div>
                </header>
                {item.recordedBy && (
                  <small className="attendance-recorded-by">
                    👤 {item.recordedBy.isUpdate ? "آخر تحديث بواسطة" : "سجله"}: {item.recordedBy.displayName || "مستخدم سابق"}
                  </small>
                )}
                <div className="quran-log-section">
                  <h4>📖 الحفظ الجديد</h4>
                  <QuranTargetSummary
                    items={item.memorization || []}
                    showOutcome
                    emptyText={item.hifzSurah ? `${item.hifzSurah} ${item.hifzFrom || ""}–${item.hifzTo || ""}` : "لم يسجل حفظ جديد"}
                  />
                </div>
                <div className="quran-log-section revision">
                  <h4>🔄 المراجعة</h4>
                  <QuranTargetSummary items={item.revision || []} showOutcome emptyText="لم تسجل مراجعة" />
                </div>
                {!!item.matn?.length && <div className="quran-log-section matn"><h4>المتون</h4><QuranTargetSummary items={item.matn} showOutcome /></div>}
              </article>
            )) : (
              <div className="card empty-state">
                {logPagination.loading ? "جارٍ تحميل السجل..." : "لا توجد سجلات حفظ أو مراجعة أو غياب لهذا الطالب."}
              </div>
            )}
          </div>
          <CursorPaginationControls
            page={logPagination.page}
            pageSize={logPagination.pageSize}
            onPageSizeChange={logPagination.setPageSize}
            totalCount={logPagination.totalCount}
            canPrevious={logPagination.canPrevious}
            hasNextPage={logPagination.hasNextPage}
            loading={logPagination.loading}
            onPrevious={logPagination.previousPage}
            onNext={logPagination.nextPage}
          />

          {groupOverview}

          <div className="stitle">📖 خريطة السور</div>
          <QueryFeedback loading={completeLogLoading} error={completeLogError} onRetry={refetchCompleteLog} />
          {(!completeLog || completeLog.length >= 1000) && <div className="workflow-draft" role="status">خريطة السور مبنية على سجل جزئي. لا تمثل بالضرورة كل الحفظ المسجل.</div>}
          <div className="qg">
            {surahs.map((surah) => {
              const className = surahProgress.memorized.has(surah.number)
                ? "mem"
                : surahProgress.inProgress.has(surah.number)
                  ? "prog"
                  : "";
              return (
                <div className={`surah ${className}`} key={surah.number} title={`${surah.ayahCount} آية`}>
                  <div className="surah-n">{surah.number}</div>
                  <div className="surah-nm">{surah.nameArabic}</div>
                  <div className="surah-st">{surahProgress.memorized.has(surah.number) ? "محفوظة" : surahProgress.inProgress.has(surah.number) ? "قيد الحفظ" : "—"}</div>
                </div>
              );
            })}
          </div>
        </>
      ) : groupOverview}
    </div>
  );
}
