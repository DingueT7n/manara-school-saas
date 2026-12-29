import { localDate } from "../../../shared/utils/localDate";
import { formatPrintDate } from "../../reports/printDocument";
import { validDisciplinePeriod, disciplineTextValid } from "../disciplineValidation";
import { disciplineApi } from "../api/disciplineApi";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import { DataTable } from "../../../shared/ui/DataTable";
import { Modal } from "../../../shared/ui/Modal";
import { StatsCard } from "../../../shared/ui/StatsCard";
import { useApi } from "../../../shared/hooks/useApi";
import { useAuth } from "../../../shared/session/useAuth";
import { useDebouncedValue } from "../../../shared/hooks/useDebouncedValue";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import type { DisciplineRecord, DisciplineSummary, SessionLookup, StudentLookup } from "../../../shared/contracts/index";

const METHODS = [
  "إنذار شفهي",
  "إنذار كتابي",
  "تواصل مع الولي",
  "إجراء تربوي",
  "إيقاف مؤقت",
  "أخرى",
];

interface DisciplineForm {
  studentId: string;
  occurredOn: string;
  punishment: string;
  method: string;
  reason: string;
  sessionId: string;
  notes: string;
}

const EMPTY: DisciplineForm = {
  studentId: "",
  occurredOn: localDate(),
  punishment: "",
  method: "إنذار شفهي",
  reason: "",
  sessionId: "",
  notes: "",
};

export default function Discipline() {
  const { isAdmin } = useAuth();
  const [searchParams] = useSearchParams();
  const [studentFilter, setStudentFilter] = useState(() => searchParams.get("studentId") || "");
  const [methodFilter, setMethodFilter] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<DisciplineRecord | null>(null);
  const [form, setForm] = useState<DisciplineForm>({ ...EMPTY });
  const [error, setError] = useState("");
  const { busy: saving, run: runMutation } = useExclusiveAction();
  const [studentSearch, setStudentSearch] = useState("");
  const debouncedStudentSearch = useDebouncedValue(studentSearch.trim(), 250);

  const validPeriod = validDisciplinePeriod(from, to);
  const query = useMemo(() => {
    if (!validPeriod) return null;
    const params = new URLSearchParams();
    if (studentFilter) params.set("studentId", studentFilter);
    if (methodFilter) params.set("method", methodFilter);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return `/discipline-records${params.size ? `?${params.toString()}` : ""}`;
  }, [from, methodFilter, studentFilter, to, validPeriod]);

  const summaryUrl = useMemo(() => {
    if (!validPeriod) return null;
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return `/discipline-records/summary${params.size ? `?${params.toString()}` : ""}`;
  }, [from, to, validPeriod]);

  const pagination = useCursorPagination<DisciplineRecord>(query, 25);
  const { data: summary, refetch: refetchSummary, loading: summaryLoading, error: summaryError } = useApi<DisciplineSummary>(summaryUrl);
  const studentLookupUrl = `/lookups/students?limit=100${debouncedStudentSearch ? `&search=${encodeURIComponent(debouncedStudentSearch)}` : ""}`;
  const { data: students, loading: studentsLoading, error: studentsError, refetch: refetchStudents } = useApi<StudentLookup[]>(studentLookupUrl, { staleTimeMs: 30_000 });
  const { data: sessions } = useApi<SessionLookup[]>("/lookups/sessions?limit=500", { staleTimeMs: 5 * 60_000 });

  const openAdd = () => {
    if (saving) return;
    setEdit(null);
    setForm({ ...EMPTY, occurredOn: localDate(), studentId: studentFilter });
    setError("");
    setOpen(true);
  };

  const openEdit = (record: DisciplineRecord) => {
    if (saving) return;
    setEdit(record);
    setForm({
      studentId: record.studentId,
      occurredOn: record.occurredOn,
      punishment: record.punishment,
      method: record.method,
      reason: record.reason,
      sessionId: record.sessionId || "",
      notes: record.notes || "",
    });
    setError("");
    setOpen(true);
  };

  const student = students?.find((item) => item.id === form.studentId);
  const compatibleSessions = (sessions || []).filter((session) => !student?.groupId || session.groupId === student.groupId);

  const save = () => runMutation(async () => {
    setError("");
    if (!form.studentId && !edit) {
      setError("اختيار الطالب مطلوب.");
      return;
    }
    if (!form.occurredOn || !form.punishment.trim() || !form.method.trim() || !form.reason.trim()) {
      setError("التاريخ والعقوبة أو الإجراء والطريقة والسبب حقول مطلوبة.");
      return;
    }

    if (!disciplineTextValid(form)) { setError("تجاوز النص الحد المسموح به."); return; }
    const payload = {
      occurredOn: form.occurredOn,
      punishment: form.punishment.trim(),
      method: form.method.trim(),
      reason: form.reason.trim(),
      sessionId: form.sessionId || null,
      notes: form.notes.trim() || null,
    };

    try {
      await disciplineApi.save(edit?.id, form.studentId, payload);
      setOpen(false);
      setEdit(null);
      setForm({ ...EMPTY });
      await Promise.all([pagination.refetch(), refetchSummary()]);
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, edit ? "تعذر تعديل السجل التربوي" : "تعذر تسجيل العقوبة أو الإجراء"));
    }
  });

  const remove = (record: DisciplineRecord) => runMutation(async () => {
    setError("");
    if (!confirm(`حذف سجل ${record.studentName}؟ سيبقى الحذف مسجلاً في التدقيق.`)) return;
    try {
      await disciplineApi.remove(record.id);
      await Promise.all([pagination.refetch(), refetchSummary()]);
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حذف السجل"));
    }
  });

  return (
    <div className="page act">
      <div className="bg-row responsive-toolbar">
        <button className="btn btn-p" onClick={openAdd}>➕ تسجيل إجراء تربوي</button>
        <input aria-label="بحث عن الطالب" placeholder="بحث عن الطالب" value={studentSearch} onChange={event => setStudentSearch(event.target.value)} />
        <select value={studentFilter} onChange={(event) => setStudentFilter(event.target.value)}>
          <option value="">كل الطلاب</option>
          {studentFilter && !students?.some(item => item.id === studentFilter) && <option value={studentFilter}>الطالب المحدد</option>}
          {students?.map((item) => <option key={item.id} value={item.id}>{item.fullName} — {item.code}</option>)}
        </select>
        <select value={methodFilter} onChange={(event) => setMethodFilter(event.target.value)}>
          <option value="">كل الطرق</option>
          {METHODS.map((method) => <option key={method}>{method}</option>)}
        </select>
        <label className="inline-filter"><span>من</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="inline-filter"><span>إلى</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      </div>

      {!validPeriod && <div className="alert aw" role="alert">تاريخ البداية يجب أن يسبق تاريخ النهاية أو يساويه.</div>}
      {error && <div className="alert aw" role="alert">⚠️ {error}</div>}

      <QueryFeedback loading={studentsLoading} error={studentsError} empty={false} onRetry={refetchStudents} />
      <div className="stitle">إحصاءات الفترة (جميع الطلاب والطرق المسموح بها)</div>
      <QueryFeedback loading={summaryLoading} error={summaryError} empty={false} onRetry={refetchSummary} />
      <div className="sg discipline-stats">
        <StatsCard icon="📋" value={summary?.totalRecords ?? "—"} label="إجمالي السجلات" />
        <StatsCard icon="👥" value={summary?.uniqueStudents ?? "—"} label="طلاب شملتهم المتابعة" color="gold" />
        {(summary?.byMethod || []).slice(0, 3).map((item, index) => (
          <StatsCard key={item.method} icon={index === 0 ? "⚠️" : "🧭"} value={item.count} label={item.method} color={index === 0 ? "red" : "teal"} />
        ))}
      </div>

      {summary?.topStudents?.length ? (
        <div className="card discipline-top-students">
          <strong>الطلاب الأكثر تسجيلاً للمتابعة التربوية</strong>
          <div>{summary.topStudents.map((item) => <span key={item.studentId}>{item.studentName} <b>{item.count}</b></span>)}</div>
        </div>
      ) : null}

      <DataTable headers={["التاريخ", "الطالب", "العقوبة / الإجراء", "الطريقة", "السبب", "الحصة", "ملاحظات", "إجراءات"]}>
        {pagination.items.length ? pagination.items.map((record) => {
          const session = sessions?.find((item) => item.id === record.sessionId);
          return (
            <tr key={record.id}>
              <td style={{ whiteSpace: "nowrap" }}>{formatPrintDate(record.occurredOn)}</td>
              <td><strong>{record.studentName}</strong></td>
              <td>{record.punishment}</td>
              <td><span className="b bo">{record.method}</span></td>
              <td className="discipline-reason-cell">{record.reason}</td>
              <td>{session ? `${session.groupName} · ${session.day}` : "—"}</td>
              <td>{record.notes || "—"}</td>
              <td><div className="table-actions"><button className="btn btn-o btn-sm" onClick={() => openEdit(record)}>✏️</button>{isAdmin && <button className="btn btn-r btn-sm" disabled={saving} onClick={() => void remove(record)}>🗑️</button>}</div></td>
            </tr>
          );
        }) : validPeriod && !pagination.loading && !pagination.error ? <tr><td colSpan={8} className="empty-table-cell">لا توجد سجلات مطابقة.</td></tr> : null}
      </DataTable>

      <QueryFeedback loading={pagination.loading} error={pagination.error} empty={false} onRetry={pagination.refetch} />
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

      <Modal
        open={open}
        busy={saving}
        onClose={() => { if (!saving) setOpen(false); }}
        title={edit ? "✏️ تعديل سجل المتابعة التربوية" : "⚖️ تسجيل عقوبة أو إجراء تربوي"}
        wide
        footer={<><button className="btn btn-o" disabled={saving} onClick={() => setOpen(false)}>إلغاء</button><button className="btn btn-p" disabled={saving} onClick={() => void save()}>{saving ? "جارٍ الحفظ..." : "💾 حفظ السجل"}</button></>}
      >
        <div className="alert ai">ℹ️ استخدم هذا السجل للتوثيق والمتابعة التربوية باحترام، واكتب الوقائع والسبب بوضوح دون أوصاف مهينة للطالب.</div>
        {error && <div className="alert aw">⚠️ {error}</div>}
        <div className="fg">
          <div className="fgg full"><label>بحث عن الطالب</label><input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="الاسم أو رقم التسجيل" /></div><div className="fgg full"><label>الطالب *</label><select disabled={Boolean(edit)} value={form.studentId} onChange={(event) => setForm({ ...form, studentId: event.target.value, sessionId: "" })}><option value="">— اختر الطالب —</option>{form.studentId && !students?.some(item => item.id === form.studentId) && <option value={form.studentId}>{edit?.studentName || "الطالب المحدد"}</option>}{students?.map((item) => <option key={item.id} value={item.id}>{item.fullName} — {item.code}</option>)}</select></div>
          <div className="fgg"><label>تاريخ الواقعة *</label><input type="date" value={form.occurredOn} onChange={(event) => setForm({ ...form, occurredOn: event.target.value })} /></div>
          <div className="fgg"><label>طريقة الإجراء *</label><select value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}>{!METHODS.includes(form.method) && <option value={form.method}>{form.method}</option>}{METHODS.map((method) => <option key={method}>{method}</option>)}</select></div>
          <div className="fgg full"><label>العقوبة أو الإجراء المتخذ *</label><input maxLength={500} value={form.punishment} onChange={(event) => setForm({ ...form, punishment: event.target.value })} placeholder="مثال: إنذار كتابي مع جلسة توجيه" /></div>
          <div className="fgg full"><label>السبب والواقعة *</label><textarea maxLength={1000} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} placeholder="صف السلوك أو الواقعة بصورة موضوعية..." /></div>
          <div className="fgg full"><label>الحصة المرتبطة (اختياري)</label><select value={form.sessionId} onChange={(event) => setForm({ ...form, sessionId: event.target.value })}><option value="">بدون حصة محددة</option>{form.sessionId && !compatibleSessions.some(item => item.id === form.sessionId) && <option value={form.sessionId}>الحصة المرتبطة حالياً</option>}{compatibleSessions.map((session) => <option key={session.id} value={session.id}>{session.groupName} — {session.day} {session.startTime.slice(0, 5)}</option>)}</select></div>
          <div className="fgg full"><label>ملاحظات المتابعة</label><textarea maxLength={2000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="مثال: تم إعلام الولي، أو موعد المتابعة القادمة..." /></div>
        </div>
      </Modal>
    </div>
  );
}