import type { ReportFormat } from "../../reports/printDocument";
import { withAttendanceRevisions } from "../attendanceConcurrency";
import { attendanceRevision } from "../attendanceRevision";
import { captureViewer } from "../../../shared/api/viewerRequest";
import { useMemo, useState } from "react";
import { useSchoolReferenceData } from "../../reference-data/useSchoolReferenceData";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useScopedDraft } from "../../../shared/hooks/useScopedDraft";
import { canEditLoadedData } from "../../../shared/hooks/scopedDraft";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { localDate } from "../../../shared/utils/localDate";
import { useApi } from "../../../shared/hooks/useApi";
import { useToast } from "../../../shared/hooks/useToast";
import { useAuth } from "../../../shared/session/useAuth";
import {
  QuranTargetEditor,
  validateQuranTargets,
} from "../../quran/components/QuranTargetEditor";
import { QuranTargetSummary } from "../../quran/components/QuranTargetSummary";
import api from "../../../shared/api/api";
import type {
  AttendanceRecord,
  QuranCatalog,
  QuranProgressInput,
  Session,
  SessionOccurrence,
  SessionLookup,
  StudentLookup,
} from "../../../shared/contracts/index";
import { fmt12, dayLabel } from "../../../shared/contracts/index";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { printSessionAttendanceReport } from "../../reports/printReports";

type AttendanceDraft = {
  status: "" | "p" | "a";
  quranProgress: QuranProgressInput[];
  progressTouched: boolean;
};

type AttendanceCache = Record<string, AttendanceDraft>;

const emptyDraft = (): AttendanceDraft => ({
  status: "",
  quranProgress: [],
  progressTouched: false,
});


function plannedProgress(session?: Session): QuranProgressInput[] {
  const targets = session?.quranTargets || [];

  // إذا كانت هناك أهداف مخططة للحصة، استخدمها
  if (targets.length > 0) {
    return targets.map((target) => ({
      activityType: target.activityType,
      targetType: target.targetType,
      outcome: "notCompleted",
      endSurahNumber: target.endSurahNumber, matnName: target.matnName, fromVerse: target.fromVerse, toVerse: target.toVerse,
    surahNumber: target.surahNumber,
      fromAyah: target.fromAyah,
      toAyah: target.toAyah,
      hizbNumber: target.hizbNumber,
      notes: target.notes,
    }));
  }

  // Attendance does not require Quran progress when no plan exists.
  return [];
}



function existingProgress(record: AttendanceRecord): QuranProgressInput[] {
  return (record.quranProgress || []).map((target) => ({
    activityType: target.activityType,
    targetType: target.targetType,
    outcome: target.outcome,
    endSurahNumber: target.endSurahNumber, matnName: target.matnName, fromVerse: target.fromVerse, toVerse: target.toVerse,
    surahNumber: target.surahNumber,
    fromAyah: target.fromAyah,
    toAyah: target.toAyah,
    hizbNumber: target.hizbNumber,
    notes: target.notes,
  }));
}

export default function Attendance() {
  const { canWrite, isAdmin, user, tenant } = useAuth();
  const referencesQuery = useSchoolReferenceData();
  const groups = referencesQuery.data?.groups || [];
  const [groupId, setGroupId] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [date, setDate] = useState(localDate);
  const sessionsQuery = useApi<SessionLookup[]>(groupId ? `/lookups/sessions?groupId=${encodeURIComponent(groupId)}&limit=500` : null, { staleTimeMs: 60_000 });
  const groupSessions = sessionsQuery.data || [];
  const sessionQuery = useApi<Session>(sessionId ? `/sessions/${sessionId}` : null, { staleTimeMs: 2_000 });
  const selectedSession = sessionQuery.data;
  const { data: quranCatalog } = useApi<QuranCatalog>("/quran/catalog");
  const rosterQuery = useApi<StudentLookup[]>(groupId ? `/lookups/students?groupId=${encodeURIComponent(groupId)}&limit=500` : null, { staleTimeMs: 2_000 });
  const students = useMemo(() => rosterQuery.data || [], [rosterQuery.data]);
  const selection = sessionId && date ? `${sessionId}/${date}` : "";
  const historyQuery = useApi<AttendanceRecord[]>(selection ? `/attendance?sessionId=${encodeURIComponent(sessionId)}&date=${encodeURIComponent(date)}` : null, { staleTimeMs: 2_000 });
  const occurrenceQuery = useApi<SessionOccurrence>(selection ? `/sessions/${sessionId}/occurrences/${date}` : null, { staleTimeMs: 2_000 });
  const occurrence = occurrenceQuery.data;
  const history = useMemo(() => historyQuery.data || [], [historyQuery.data]);
  const initial = useMemo(() => Object.fromEntries((historyQuery.data || []).map(record => [record.studentId, {
    status: record.status === "p" || record.status === "a" ? record.status : "",
    quranProgress: existingProgress(record), progressTouched: false,
  } satisfies AttendanceDraft])), [historyQuery.data]);
  const draft = useScopedDraft<AttendanceCache, AttendanceRecord[] | null>(selection, historyQuery.data, initial);
  const { value: cache, update: setCache } = draft;
  const action = useExclusiveAction();
  const printAction = useExclusiveAction();
  const reportPrinting = printAction.busy;
  const [error, setError] = useState("");
  const { toast, msg, visible } = useToast();
  const ready = Boolean(selection && selectedSession?.groupId === groupId && canEditLoadedData(rosterQuery, sessionQuery, historyQuery, occurrenceQuery));
  const editable = canWrite && ready && !action.busy && !reportPrinting && !!occurrence && !occurrence.isCancelled && (occurrence.isScheduledDay || occurrence.isPersisted);
  const changeSelection = (change: () => void) => {
    if (action.busy || reportPrinting) return;
    if (draft.dirty && !window.confirm("لديك تغييرات غير محفوظة. هل تريد تجاهلها؟")) return;
    draft.reset(); setError(""); change();
  };
  const retry = async () => {
    if (action.busy || reportPrinting) return;
    if (draft.dirty && !window.confirm("إعادة التحميل ستلغي التغييرات غير المحفوظة. هل تريد المتابعة؟")) return;
    draft.reset(); setError("");
    await Promise.all([referencesQuery.refetch(), sessionsQuery.refetch(), rosterQuery.refetch(), sessionQuery.refetch(), historyQuery.refetch(), occurrenceQuery.refetch()]);
  };
  const isQuranSession = Boolean(
    selectedSession?.quranTargets?.length
    || selectedSession?.subject === "hifz"
    || selectedSession?.subject === "rev"
    || selectedSession?.subjectKind === "matn" || selectedSession?.subject === "mtn"
    || selectedSession?.subjectKind === "quran-memorization" || selectedSession?.subjectKind === "quran-revision",
  );

  const historyByStudent = useMemo(
    () => new Map(history.map((record) => [record.studentId, record])),
    [history],
  );

  const saveOccurrence = (isCancelled: boolean) => action.run(async () => {
    if (!canWrite || !ready || !occurrence || draft.dirty || reportPrinting) return;
    setError("");
    try {
      await api.put<SessionOccurrence>(`/sessions/${sessionId}/occurrences/${date}`, {
        isCancelled, teacherId: occurrence.teacherId, startTime: occurrence.startTime,
        durationMinutes: occurrence.durationMinutes, notes: occurrence.notes,
      });
      await occurrenceQuery.refetch();
      toast("✅ تم حفظ حالة الحصة لهذا التاريخ فقط");
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر تعديل الحصة المؤرخة")); }
  });

  const resetOccurrence = () => action.run(async () => {
    if (!canWrite || !ready || !occurrence?.isPersisted || draft.dirty || reportPrinting) return;
    setError("");
    try { await api.delete(`/sessions/${sessionId}/occurrences/${date}`); await occurrenceQuery.refetch(); toast("✅ عادت الحصة إلى جدولها الأسبوعي"); }
    catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر إلغاء الاستثناء")); }
  });

  const setAttendance = (studentId: string, status: "p" | "a") => {
    if (!editable) return;
    const before = cache[studentId] || emptyDraft();
    const saved = historyByStudent.get(studentId);
    const clearProgress = status === "a" && before.status !== "a" && (before.quranProgress.some(item => item.outcome !== "notCompleted") || !!saved?.hifzSurah);
    if (clearProgress && !window.confirm("تسجيل الغياب سيزيل نتائج الحفظ المكتملة أو الجزئية لهذا الطالب. هل تريد المتابعة؟")) return;
    setCache((previous) => {
      const current = previous[studentId] || emptyDraft();
      const nextStatus = current.status === status && !saved ? "" : status;
      const shouldSeedPlan = nextStatus === "p" && current.status !== "p" && !saved && isQuranSession && current.quranProgress.length === 0;
      return {
        ...previous,
        [studentId]: {
          ...current,
          status: nextStatus,
          quranProgress: clearProgress ? [] : shouldSeedPlan ? plannedProgress(selectedSession || undefined) : current.quranProgress,
          progressTouched: clearProgress || (shouldSeedPlan && !!selectedSession?.quranTargets?.length) || current.progressTouched,
        },
      };
    });
  };

  const updateProgress = (studentId: string, quranProgress: QuranProgressInput[]) => {
    if (!editable) return;
    setCache((previous) => ({
      ...previous,
      [studentId]: {
        ...(previous[studentId] || emptyDraft()),
        quranProgress,
        progressTouched: true,
      },
    }));
  };

  const save = () => action.run(async () => {
    if (!editable || !draft.dirty) return;
    if (!sessionId || !date) {
      toast("⚠️ اختر الحصة والتاريخ أولاً");
      return;
    }
    if (occurrence?.isCancelled) { setError("هذه الحصة ملغاة في التاريخ المحدد."); return; }
    if (occurrence && !occurrence.isScheduledDay && !occurrence.isPersisted) {
      setError("هذا التاريخ خارج الجدول الأسبوعي. أنشئ حصة استثنائية أولاً."); return;
    }

    const selected = students.flatMap(student => {
      const value = cache[student.id];
      return value?.status && (value.progressTouched || value.status !== historyByStudent.get(student.id)?.status)
        ? [[student.id, value] as const] : [];
    });
    if (!selected.length) {
      setError("حدد حضور أو غياب طالب واحد على الأقل قبل الحفظ.");
      return;
    }

    for (const [studentId, value] of selected) {
      const student = students.find((item) => item.id === studentId);
      const validationError = validateQuranTargets(value.quranProgress, quranCatalog);
      if (validationError) {
        setError(`${student?.fullName || "الطالب"}: ${validationError}`);
        return;
      }
      if (value.status === "a" && value.quranProgress.some((item) => item.outcome !== "notCompleted")) {
        setError(`لا يمكن تسجيل حفظ مكتمل أو جزئي لطالب غائب: ${student?.fullName || "الطالب"}.`);
        return;
      }
    }

    const records = selected.map(([studentId, value]) => ({
      studentId,
      status: value.status,
      hifzSurah: null,
      hifzFrom: null,
      hifzTo: null,
      hifzNotes: value.progressTouched ? historyByStudent.get(studentId)?.hifzNotes ?? null : null,
      // Omitting progress preserves legacy/existing data. Once the teacher edits
      // or seeds the plan, the explicit array becomes the authoritative result.
      quranProgress: value.progressTouched ? value.quranProgress : undefined,
    }));

    try {
      const viewer = captureViewer();
      const latest = await api.get<AttendanceRecord[]>(`/attendance?sessionId=${encodeURIComponent(sessionId)}&date=${encodeURIComponent(date)}`, viewer);
      const ids = records.map(record => record.studentId);
      if (attendanceRevision(latest.data, ids) !== attendanceRevision(history, ids)) {
        setError("تغير الحضور على الخادم. حدّث البيانات وراجع التغييرات قبل الحفظ.");
        return;
      }
      const latestByStudent = new Map(latest.data.map(row => [row.studentId, row]));
      await api.post("/attendance/batch", {
        sessionId,
        date,
        replaceMissingRecords: false,
        records: withAttendanceRevisions(records, new Map(records.map(record => {
          const row = latestByStudent.get(record.studentId);
          return [record.studentId, row ? row.revision ?? undefined : "missing"];
        }))),
      }, viewer);
      draft.reset();
      await Promise.all([historyQuery.refetch(), occurrenceQuery.refetch()]);
      setError("");
      toast("✅ تم حفظ الحضور وأنشطة الحفظ والمراجعة والمتون");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حفظ الحضور"));
    }
  });

  const printAttendance = (format: ReportFormat = "pdf") => printAction.run(async () => {
    if (action.busy || draft.dirty || !ready) return;
    if (!sessionId) {
      setError("اختر الحصة أولاً لطباعة تقرير الحضور.");
      return;
    }

    setError("");
    try {
      await printSessionAttendanceReport(sessionId, date || null, {
        format,
        printedBy: user?.fullname || user?.username || "المستخدم",
        fallbackTenantName: tenant?.name,
      });
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تجهيز تقرير الحضور للطباعة"));
    }
  });

  const present = students.filter((student) => cache[student.id]?.status === "p").length;
  const absent = students.filter((student) => cache[student.id]?.status === "a").length;
  const unmarked = students.length - present - absent;
  const attendancePercent = students.length ? Math.round((present / students.length) * 100) : 0;

  return (
    <div className="page act">
      <div className={`notif${visible ? " show" : ""}`}>{msg}</div>
      {error && <div className="alert aw" role="alert">⚠️ {error}</div>}
      <QueryFeedback loading={referencesQuery.loading || sessionsQuery.loading || rosterQuery.loading || sessionQuery.loading || historyQuery.loading || occurrenceQuery.loading}
        error={referencesQuery.error || sessionsQuery.error || rosterQuery.error || sessionQuery.error || historyQuery.error || occurrenceQuery.error} onRetry={retry} />
      {draft.dirty && <div className="workflow-draft" role="status">توجد تغييرات غير محفوظة. <button className="btn btn-o btn-sm" disabled={action.busy} onClick={() => { if (window.confirm("هل تريد تجاهل التغييرات؟")) { draft.reset(); setError(""); } }}>تجاهل التغييرات</button></div>}
      {ready && students.length >= 500 && <div className="alert aw" role="alert">قد تكون قائمة الطلاب غير كاملة (الحد 500). يتم حفظ الطلاب المعروضين والمعدلين فقط.</div>}

      <div className="card attendance-filters">
        <div className="fgg">
          <label>الفوج</label>
          <select aria-label="الفوج" disabled={action.busy || reportPrinting} value={groupId} onChange={(event) => changeSelection(() => { setGroupId(event.target.value); setSessionId(""); })}>
            <option value="">اختر فوجاً</option>
            {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </div>
        <div className="fgg">
          <label>الحصة</label>
          <select aria-label="الحصة" disabled={!groupId || sessionsQuery.loading || action.busy || reportPrinting} value={sessionId} onChange={(event) => changeSelection(() => setSessionId(event.target.value))}>
            <option value="">اختر حصة</option>
            {groupSessions.map((session) => (
              <option key={session.id} value={session.id}>
                {session.subjectIcon || "📚"} {session.subjectName || session.subject} — {dayLabel(session.day)} {fmt12(session.startTime)}
              </option>
            ))}
          </select>
        </div>
        <div className="fgg">
          <label>التاريخ</label>
          <input aria-label="التاريخ" disabled={action.busy || reportPrinting} type="date" value={date} onChange={(event) => changeSelection(() => setDate(event.target.value))} />
        </div>
        <button type="button" className="btn btn-o" disabled={action.busy || reportPrinting || historyQuery.loading || !selection} onClick={() => void retry()}>تحديث البيانات</button>
        {canWrite && <button className="btn btn-p" disabled={!editable || !draft.dirty || reportPrinting} onClick={() => void save()}>{action.busy ? "جارٍ الحفظ..." : "💾 حفظ"}</button>}
        {isAdmin && (
          <>
            <button className="btn btn-o" disabled={reportPrinting || action.busy || draft.dirty || !ready} onClick={() => void printAttendance()}>
            {reportPrinting ? "جارٍ تجهيز التقرير..." : "PDF — طباعة الحضور"}
          </button>
            <button className="btn btn-o" disabled={reportPrinting || action.busy || draft.dirty || !ready} onClick={() => void printAttendance("excel")}>Excel</button>
          </>
        )}
      </div>

      {occurrence && (
        <div className={`card occurrence-panel${occurrence.isCancelled ? " is-cancelled" : ""}`}>
          <div><strong>{occurrence.isCancelled ? "الحصة ملغاة في هذا التاريخ" : occurrence.isScheduledDay ? "حصة مجدولة لهذا التاريخ" : "حصة استثنائية"}</strong>
            <small>{fmt12(occurrence.startTime)} · {occurrence.durationMinutes} دقيقة{occurrence.teacherName ? ` · ${occurrence.teacherName}` : ""}</small></div>
          {canWrite && <div className="occurrence-actions">
            {!occurrence.isScheduledDay && !occurrence.isPersisted && <button className="btn btn-p" disabled={!ready || action.busy || reportPrinting || draft.dirty} onClick={() => void saveOccurrence(false)}>إنشاء حصة استثنائية</button>}
            {(occurrence.isScheduledDay || occurrence.isPersisted) && <button className="btn btn-o" disabled={!ready || action.busy || reportPrinting || draft.dirty} onClick={() => void saveOccurrence(!occurrence.isCancelled)}>{occurrence.isCancelled ? "إعادة تفعيلها" : "إلغاء حصة هذا اليوم"}</button>}
            {occurrence.isPersisted && <button className="btn btn-o" disabled={!ready || action.busy || reportPrinting || draft.dirty} onClick={() => void resetOccurrence()}>العودة للجدول الأسبوعي</button>}
          </div>}
        </div>
      )}

      {selectedSession?.quranTargets?.length ? (
        <div className="card session-plan-banner">
          <strong>خطة الحصة</strong>
          <QuranTargetSummary items={selectedSession.quranTargets} />
        </div>
      ) : null}

      <div className="tc attendance-layout">
        <div>
          <div className="stitle">📋 قائمة الحضور</div>
          {ready ? (
            <div className="attendance-student-list">
              {students.map((student) => {
                const current = cache[student.id] || emptyDraft();
                const saved = historyByStudent.get(student.id);
                return (
                  <article className="attendance-student-card" key={student.id}>
                    <div className="attendance-student-header">
                      <div>
                        <strong>{student.fullName}</strong>
                        <small>{student.code}</small>
                      </div>
                      <div className="att-btns">
                        <button disabled={!editable || reportPrinting} className={`att-btn ${current.status === "p" ? "p" : ""}`} onClick={() => setAttendance(student.id, "p")} aria-label={`حاضر: ${student.fullName}`} aria-pressed={current.status === "p"} title="حاضر">✅</button>
                        <button disabled={!editable || reportPrinting} className={`att-btn ${current.status === "a" ? "a" : ""}`} onClick={() => setAttendance(student.id, "a")} aria-label={`غائب: ${student.fullName}`} aria-pressed={current.status === "a"} title="غائب">❌</button>
                      </div>
                    </div>

                    {isQuranSession && current.status === "p" && (
                      <details className="attendance-quran-details" open>
                        <summary>
                          أنشطة الحفظ والمراجعة والمتون
                          <span>{current.quranProgress.length} نشاط</span>
                        </summary>
                        <QuranTargetEditor
                          value={current.quranProgress}
                          onChange={(quranProgress) => updateProgress(student.id, quranProgress)}
                          catalog={quranCatalog}
                          defaultActivity={selectedSession?.subjectKind === "matn" || selectedSession?.subject === "mtn" ? "matn" : selectedSession?.subjectKind === "quran-revision" || selectedSession?.subject === "rev" ? "revision" : "memorization"}
                          defaultMatnName={selectedSession?.mtnName}
                          withOutcome
                          disabled={!editable || reportPrinting}
                          compact
                          emptyLabel="لا توجد نتائج. أضف نشاطاً أو استخدم خطة الحصة."
                        />
                      </details>
                    )}

                    {saved?.quranProgress?.length ? (
                      <div className="attendance-saved-summary">
                        <span>المحفوظ حالياً:</span>
                        <QuranTargetSummary items={saved.quranProgress} showOutcome />
                      </div>
                    ) : null}
                  </article>
                );
              })}
              {!students.length && <div className="card empty-state">لا يوجد طلاب نشطون في هذا الفوج.</div>}
            </div>
          ) : <div className="card empty-state">{selection ? "قائمة الحضور غير جاهزة بعد." : "اختر الفوج والحصة أولاً"}</div>}
        </div>

        <aside>
          <div className="stitle">📊 إحصائيات</div>
          <div className="card">
            <div className="attendance-stats-grid">
              <div className="attendance-stat present"><strong>{ready ? present : "—"}</strong><span>حاضر</span></div>
              <div className="attendance-stat absent"><strong>{ready ? absent : "—"}</strong><span>غائب</span></div>
            </div>
            <div className="workflow-draft">{ready ? `${unmarked} لم يسجل بعد` : "—"}</div>
            <div className="progress-label"><span>نسبة الحضور من الطلاب المعروضين</span><strong>{ready ? `${attendancePercent}%` : "—"}</strong></div>
            <div className="pb"><div className="pf" style={{ width: `${ready ? attendancePercent : 0}%` }} /></div>
          </div>

          <div className="stitle">📋 سجل الحصة</div>
          <div className="card session-history-list">
            {ready && history.length ? history.map((record) => (
              <article key={record.id}>
                <div className="session-history-head">
                  <strong>{record.studentFirstName} {record.studentLastName}</strong>
                  <span className={`b ${record.status === "p" ? "bg" : "br"}`}>{record.status === "p" ? "حاضر" : "غائب"}</span>
                </div>
                <QuranTargetSummary
                  items={record.quranProgress || []}
                  showOutcome
                  emptyText={record.hifzSurah || "لا توجد نتيجة قرآنية"}
                />
                {record.recordedBy ? (
                  <small className="attendance-recorded-by">
                    <span aria-hidden="true">👤</span>
                    {record.recordedBy.isUpdate ? "آخر تحديث بواسطة" : "سجله"}: {record.recordedBy.displayName || "مستخدم سابق"}
                  </small>
                ) : null}
              </article>
            )) : <div className="empty-state compact">{ready ? "لا توجد سجلات محفوظة" : "السجل غير جاهز بعد"}</div>}
          </div>
        </aside>
      </div>
    </div>
  );
}
