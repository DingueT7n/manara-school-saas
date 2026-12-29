import { examApi } from "../api/examApi";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useState } from "react";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import { useSchoolReferenceData } from "../../reference-data/useSchoolReferenceData";
import { DataTable } from "../../../shared/ui/DataTable";
import { Modal } from "../../../shared/ui/Modal";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import { Exam, nullableDate } from "../../../shared/contracts/index";
import { useAuth } from "../../../shared/session/useAuth";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";

const EMPTY = { title: "", type: "اختبار", groupId: "", examDate: "", maxScore: 20 };

export default function Exams() {
  const { canWrite, isAdmin } = useAuth();
  const pagination = useCursorPagination<Exam>("/exams", 25);
  const { items: data, refetch } = pagination;
  const { data: references } = useSchoolReferenceData();
  const groups = references?.groups || [];
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Exam | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [error, setError] = useState("");
  const { busy: saving, run: runMutation } = useExclusiveAction();

  const openAdd = () => {
    if (saving) return;
    setEdit(null);
    setForm({ ...EMPTY });
    setError("");
    setOpen(true);
  };

  const openEdit = (exam: Exam) => {
    if (saving) return;
    setEdit(exam);
    setForm({
      title: exam.title,
      type: exam.type,
      groupId: exam.groupId,
      examDate: exam.examDate || "",
      maxScore: exam.maxScore,
    });
    setError("");
    setOpen(true);
  };

  const save = () => runMutation(async () => {
    setError("");
    if (!form.groupId) {
      setError("اختيار الفوج مطلوب.");
      return;
    }
    if (!form.title.trim()) {
      setError("عنوان التقييم مطلوب.");
      return;
    }

    const payload = {
      ...form,
      title: form.title.trim(),
      groupId: form.groupId,
      examDate: nullableDate(form.examDate),
    };

    try {
      await examApi.save(edit?.id, payload);
      setOpen(false);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حفظ التقييم"));
    }
  });

  const remove = (id: string) => runMutation(async () => {
    setError("");
    try {
      if (!confirm("حذف التقييم؟")) return;
      await examApi.remove(id);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إكمال العملية"));
    }
  });

  return (
    <div className="page act">
      <div className="bg-row">
        {canWrite && <button className="btn btn-p" onClick={openAdd}>➕ إضافة تقييم</button>}
      </div>

      <DataTable headers={["العنوان", "النوع", "الفوج", "التاريخ", "العلامة القصوى", "المعدل", "النتيجة", "إجراءات"]}>
        {data.map((exam) => (
          <tr key={exam.id}>
            <td><strong>{exam.title}</strong></td>
            <td><span className="b bb">{exam.type}</span></td>
            <td>{exam.groupName}</td>
            <td>{exam.examDate ? new Date(exam.examDate).toLocaleDateString("ar-DZ") : "—"}</td>
            <td>{exam.maxScore}</td>
            <td>{exam.avgScore}</td>
            <td><span className="b bgy">{exam.result}</span></td>
            <td style={{ display: "flex", gap: 4 }}>
              {canWrite && <button className="btn btn-o btn-sm" onClick={() => openEdit(exam)}>✏️</button>}
              {isAdmin && <button className="btn btn-r btn-sm" disabled={saving} onClick={() => void remove(exam.id)}>🗑️</button>}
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
        onClose={() => { if (!saving) setOpen(false); }}
        title={edit ? "✏️ تعديل التقييم" : "📝 إضافة تقييم"}
        footer={<>
          <button className="btn btn-o" disabled={saving} onClick={() => setOpen(false)}>إلغاء</button>
          <button className="btn btn-p" disabled={saving} onClick={() => void save()}>{edit ? "💾 حفظ" : "✅ إضافة"}</button>
        </>}
      >
        {error && <div className="alert aw">⚠️ {error}</div>}
        <div className="fg">
          <div className="fgg full"><label>العنوان *</label><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="fgg"><label>النوع</label><select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}><option>اختبار</option><option>فرض</option><option>مسابقة</option><option>تقييم دوري</option></select></div>
          <div className="fgg"><label>الفوج *</label><select value={form.groupId} onChange={(e) => setForm({ ...form, groupId: e.target.value })}><option value="">— اختر —</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></div>
          <div className="fgg"><label>التاريخ</label><input type="date" value={form.examDate} onChange={(e) => setForm({ ...form, examDate: e.target.value })} /></div>
          <div className="fgg"><label>العلامة القصوى</label><input type="number" min="1" value={form.maxScore} onChange={(e) => setForm({ ...form, maxScore: Number(e.target.value) })} /></div>
        </div>
      </Modal>
    </div>
  );
}