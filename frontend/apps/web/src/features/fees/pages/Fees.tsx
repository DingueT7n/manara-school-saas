import { nonNegativeAmount, keepSelectedOption } from "../../../shared/utils/formValidation";
import { localDate } from "../../../shared/utils/localDate";
import { feeApi } from "../api/feeApi";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useMemo, useState } from "react";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import { useApi } from "../../../shared/hooks/useApi";
import { useSchoolReferenceData } from "../../reference-data/useSchoolReferenceData";
import { useDebouncedValue } from "../../../shared/hooks/useDebouncedValue";
import { DataTable } from "../../../shared/ui/DataTable";
import { Modal } from "../../../shared/ui/Modal";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import {
  Fee,
  FeeStatus,
  FEE_STATUS_LABELS,
  StudentLookup,
  nullableDate,
} from "../../../shared/contracts/index";
import { useAuth } from "../../../shared/session/useAuth";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";

const EMPTY = {
  studentId: "",
  month: "",
  amount: 0,
  payDate: "",
  method: "نقداً",
  status: "pending" as FeeStatus,
};

export default function Fees() {
  const { canWrite, isAdmin } = useAuth();
  const [month, setMonth] = useState("");
  const [status, setStatus] = useState("");
  const [groupId, setGroupId] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ ...EMPTY });
  const [error, setError] = useState("");
  const { busy: saving, run: runMutation } = useExclusiveAction();
  const [studentSearch, setStudentSearch] = useState("");
  const [selectedStudent, setSelectedStudent] = useState<StudentLookup | null>(null);
  const debouncedStudentSearch = useDebouncedValue(studentSearch.trim(), 250);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (month) params.set("month", month);
    if (status) params.set("status", status);
    if (groupId) params.set("groupId", groupId);
    return `/fees${params.size ? `?${params.toString()}` : ""}`;
  }, [month, status, groupId]);

  const pagination = useCursorPagination<Fee>(query, 25);
  const fees = pagination.items;
  const { refetch } = pagination;
  const { data: references, loading: referencesLoading, error: referencesError, refetch: reloadReferences } = useSchoolReferenceData();
  const groups = references?.groups || [];
  const studentLookupUrl = `/lookups/students?limit=100${debouncedStudentSearch ? `&search=${encodeURIComponent(debouncedStudentSearch)}` : ""}`;
  const lookup = useApi<StudentLookup[]>(open ? studentLookupUrl : null, { staleTimeMs: 30_000 });
  const students = keepSelectedOption(lookup.data || [], selectedStudent);
  const lookupBusy = lookup.loading || studentSearch.trim() !== debouncedStudentSearch;
  const openAdd = () => {
    if (saving) return;
    setForm({ ...EMPTY }); setSelectedStudent(null); setStudentSearch(""); setError(""); setOpen(true);
  };

  const save = () => runMutation(async () => {
    setError("");
    if (lookupBusy || lookup.error || !form.studentId || selectedStudent?.id !== form.studentId) {
      setError("اختيار الطالب مطلوب.");
      return;
    }
    if (!form.month.trim() || form.month.trim().length > 32) {
      setError("الشهر مطلوب (32 حرفاً كحد أقصى).");
      return;
    }

    if (!nonNegativeAmount(form.amount)) { setError("المبلغ يجب أن يكون صالحاً وغير سالب."); return; }
    try {
      await feeApi.create({
        ...form,
        studentId: form.studentId,
        month: form.month.trim(),
        payDate: form.status === "paid" ? nullableDate(form.payDate) : null,
      });
      setOpen(false);
      setForm({ ...EMPTY });
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تسجيل الرسم"));
    }
  });

  const toggleStatus = (fee: Fee) => runMutation(async () => {
    setError("");
    try {
      const nextStatus: FeeStatus = fee.status === "paid" ? "pending" : "paid";
      if (!window.confirm(nextStatus === "paid" ? "تأكيد تسجيل الدفع؟" : "إلغاء تسجيل الدفع وإعادة الرسم إلى غير مدفوع؟")) return;
      await feeApi.setStatus(fee.id, nextStatus, nextStatus === "paid" ? localDate() : null);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إكمال العملية"));
    }
  });

  const remove = (id: string) => runMutation(async () => {
    setError("");
    try {
      if (!confirm("حذف الرسم؟")) return;
      await feeApi.remove(id);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إكمال العملية"));
    }
  });

  const totalPaid = fees.filter((fee) => fee.status === "paid").reduce((sum, fee) => sum + fee.amount, 0);
  const totalPending = fees.filter((fee) => fee.status === "pending").reduce((sum, fee) => sum + fee.amount, 0);

  return (
    <div className="page act">
      <div className="bg-row">
        {canWrite && <button className="btn btn-p" disabled={saving} onClick={openAdd}>➕ تسجيل رسم</button>}
        <input placeholder="الشهر" value={month} onChange={(e) => setMonth(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">كل الحالات</option><option value="paid">مدفوع</option><option value="pending">غير مدفوع</option><option value="cancelled">ملغي</option></select>
        <select value={groupId} onChange={(e) => setGroupId(e.target.value)}><option value="">كل الأفواج</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select>
      </div>

      <QueryFeedback loading={referencesLoading} error={referencesError} onRetry={reloadReferences} />
      <div className="sg">
        <div className="sc"><div className="si">✅</div><div><div className="sv">{pagination.loading || pagination.error ? "—" : totalPaid.toLocaleString()}</div><div className="sl">المدفوع في الصفحة</div></div></div>
        <div className="sc red"><div className="si">⚠️</div><div><div className="sv">{pagination.loading || pagination.error ? "—" : totalPending.toLocaleString()}</div><div className="sl">المتبقي في الصفحة</div></div></div>
      </div>

      <DataTable headers={["الطالب", "الفوج", "الشهر", "المبلغ", "الحالة", "تاريخ الدفع", "الطريقة", "إجراءات"]}>
        {fees.map((fee) => (
          <tr key={fee.id}>
            <td><strong>{fee.studentFirstName} {fee.studentLastName}</strong></td>
            <td>{fee.groupName || "—"}</td>
            <td>{fee.month}</td>
            <td>{fee.amount.toLocaleString()} دج</td>
            <td><span className={`b ${fee.status === "paid" ? "bg" : fee.status === "pending" ? "br" : "bgy"}`}>{FEE_STATUS_LABELS[fee.status]}</span></td>
            <td>{fee.payDate ? new Date(fee.payDate).toLocaleDateString("ar-DZ") : "—"}</td>
            <td>{fee.method || "—"}</td>
            <td style={{ display: "flex", gap: 4 }}>
              {canWrite && <button className="btn btn-o btn-sm" disabled={saving} onClick={() => void toggleStatus(fee)}>{fee.status === "paid" ? "إلغاء الدفع" : "تسجيل الدفع"}</button>}
              {isAdmin && <button className="btn btn-r btn-sm" disabled={saving} onClick={() => void remove(fee.id)}>🗑️</button>}
            </td>
          </tr>
        ))}
      </DataTable>

      {error && !open && <div className="alert aw" role="alert">{error}</div>}
      <QueryFeedback loading={pagination.loading} error={pagination.error} empty={pagination.items.length === 0} onRetry={pagination.refetch} />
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
        title="💰 تسجيل رسم دراسي"
        footer={<><button className="btn btn-o" disabled={saving} onClick={() => setOpen(false)}>إلغاء</button><button className="btn btn-p" disabled={saving || !selectedStudent || lookupBusy || !!lookup.error} onClick={() => void save()}>{saving ? "جارٍ الحفظ..." : "✅ تسجيل"}</button></>}
      >
        {error && <div className="alert aw" role="alert">⚠️ {error}</div>}
        <QueryFeedback loading={lookupBusy} error={lookup.error} empty={!students.length} onRetry={lookup.refetch} />
        <div className="fg">
          <div className="fgg full"><label>بحث عن الطالب</label><input value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} placeholder="الاسم أو رقم التسجيل" /></div><div className="fgg full"><label>الطالب *</label><select disabled={lookupBusy || !!lookup.error} value={form.studentId} onChange={(e) => { const selected = students.find(student => student.id === e.target.value) || null; setSelectedStudent(selected); setForm({ ...form, studentId: selected?.id || "" }); }}><option value="">— اختر —</option>{students.map((student) => <option key={student.id} value={student.id}>{student.fullName} — {student.code}</option>)}</select></div>
          <div className="fgg"><label>الشهر *</label><input maxLength={32} value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })} placeholder="مثال: سبتمبر 2026" /></div>
          <div className="fgg"><label>المبلغ</label><input type="number" min="0" step="0.01" value={Number.isNaN(form.amount) ? "" : form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value === "" ? NaN : Number(e.target.value) })} /></div>
          <div className="fgg"><label>الحالة</label><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as FeeStatus })}><option value="pending">غير مدفوع</option><option value="paid">مدفوع</option><option value="cancelled">ملغي</option></select></div>
          {form.status === "paid" && <div className="fgg"><label>تاريخ الدفع</label><input type="date" value={form.payDate} onChange={(e) => setForm({ ...form, payDate: e.target.value })} /></div>}
          <div className="fgg"><label>طريقة الدفع</label><select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}><option>نقداً</option><option>تحويل بنكي</option><option>بريدي</option><option>أخرى</option></select></div>
        </div>
      </Modal>
    </div>
  );
}