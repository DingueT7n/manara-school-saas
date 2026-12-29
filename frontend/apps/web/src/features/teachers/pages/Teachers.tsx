import type { ReportFormat } from "../../reports/printDocument";
import { nonNegativeAmount } from "../../../shared/utils/formValidation";
import { teacherApi } from "../api/teacherApi";
import { captureViewer } from "../../../shared/api/viewerRequest";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useState } from "react";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import { DataTable } from "../../../shared/ui/DataTable";
import { Modal } from "../../../shared/ui/Modal";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import { ProfileImage, validateProfileImageFile } from "../../../shared/media/ProfileImage";
import { Teacher, TeacherMemorization, TEACHER_MEMORIZATION_LABELS, TEACHER_STATUS_LABELS, nullableDate } from "../../../shared/contracts/index";
import { useAuth } from "../../../shared/session/useAuth";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { printTeachersReport } from "../../reports/printReports";

type TeacherForm = {
  name: string;
  phone: string;
  degree: string;
  position: string;
  memorization: TeacherMemorization;
  salary: number | null;
  hireDate: string;
  status: "active" | "inactive";
};

const EMPTY: TeacherForm = {
  name: "",
  phone: "",
  degree: "إجازة في القرآن",
  position: "",
  memorization: "completeQuran",
  salary: 30000,
  hireDate: "",
  status: "active" as const,
};

export default function Teachers() {
  const { isAdmin, user, tenant } = useAuth();
  const [statusFilter, setStatusFilter] = useState("");
  const pagination = useCursorPagination<Teacher>(`/teachers${statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : ""}`, 25);
  const { items: data, refetch } = pagination;
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Teacher | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [profileImageFile, setProfileImageFile] = useState<File | null>(null);
  const { busy: saving, run: runMutation } = useExclusiveAction();
  const [error, setError] = useState("");
  const [reportPrinting, setReportPrinting] = useState(false);

  const openAdd = () => {
    if (saving) return;
    setEdit(null);
    setForm({ ...EMPTY });
    setProfileImageFile(null);
    setError("");
    setOpen(true);
  };

  const openEdit = (teacher: Teacher) => {
    if (saving) return;
    setEdit(teacher);
    setForm({
      name: teacher.name,
      phone: teacher.phone || "",
      degree: teacher.degree || "",
      position: teacher.position || "",
      memorization: teacher.memorization || "completeQuran",
      salary: teacher.salary,
      hireDate: teacher.hireDate || "",
      status: teacher.status,
    });
    setProfileImageFile(null);
    setError("");
    setOpen(true);
  };

  const save = () => runMutation(async () => {
    setError("");
    if (!form.name.trim() || form.name.trim().length > 200) {
      setError("اسم المعلم مطلوب (200 حرف كحد أقصى).");
      return;
    }

    if (edit?.salary != null && form.salary === null) { setError("لا يمكن مسح الراتب المسجل حالياً؛ أدخل مبلغاً أو احتفظ بالقيمة السابقة."); return; }
    if (form.salary !== null && !nonNegativeAmount(form.salary)) { setError("الراتب يجب أن يكون مبلغاً غير سالب وصالحاً."); return; }
    const imageValidation = profileImageFile ? validateProfileImageFile(profileImageFile) : null;
    if (imageValidation) {
      setError(imageValidation);
      return;
    }

    const payload = {
      ...form,
      name: form.name.trim(),
      hireDate: nullableDate(form.hireDate),
    };

    try {
      const config = captureViewer();
      const response = await teacherApi.save(edit?.id, payload, config);
      const savedTeacher = response.data;

      if (profileImageFile) {
        try {
          const data = new FormData();
          data.append("image", profileImageFile);
          await teacherApi.uploadProfileImage(savedTeacher.id, data, config);
        } catch (requestError) {
          setEdit(savedTeacher);
          await refetch();
          setError(`تم حفظ بيانات المعلم، لكن تعذر رفع الصورة: ${getApiErrorMessage(requestError, "خطأ في رفع الصورة")}`);
          return;
        }
      }

      setOpen(false);
      setProfileImageFile(null);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حفظ بيانات المعلم"));
    }
  });

  const resetTeacherProfileImage = () => runMutation(async () => {
    if (!edit || !confirm("إعادة صورة المعلم إلى الصورة الافتراضية؟")) return;

    setError("");
    try {
      const response = await teacherApi.resetProfileImage(edit.id);
      setEdit({ ...edit, profileImageUrl: response.data.url });
      setProfileImageFile(null);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إعادة الصورة الافتراضية"));
    }
  });

  const remove = (id: string) => runMutation(async () => {
    setError("");
    try {
      if (!confirm("حذف المعلم؟")) return;
      await teacherApi.remove(id);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إكمال العملية"));
    }
  });

  const printTeachers = async (format: ReportFormat = "pdf") => {
    setReportPrinting(true);
    setError("");
    try {
      await printTeachersReport({
        format,
        printedBy: user?.fullname || user?.username || "المستخدم",
        fallbackTenantName: tenant?.name,
      });
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تجهيز تقرير المعلمين للطباعة"));
    } finally {
      setReportPrinting(false);
    }
  };

  return (
    <div className="page act">
      <div className="bg-row">
        <select aria-label="حالة المعلم" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="">كل الحالات</option><option value="active">نشط</option><option value="inactive">غير نشط</option></select>
        {isAdmin && <button className="btn btn-p" disabled={saving} onClick={openAdd}>➕ إضافة معلم</button>}
        {isAdmin && (
          <>
            <button className="btn btn-o" disabled={reportPrinting} onClick={() => void printTeachers()}>
            {reportPrinting ? "جارٍ تجهيز التقرير..." : "PDF — طباعة قائمة المعلمين"}
          </button>
            <button className="btn btn-o" disabled={reportPrinting} onClick={() => void printTeachers("excel")}>Excel</button>
          </>
        )}
      </div>

      <DataTable headers={["#", "الاسم", "الشهادة", "الصفة", "الحفظ", "الأفواج", "الهاتف", "الراتب", "تاريخ التوظيف", "الحالة", "إجراءات"]}>
        {data.map((teacher, index) => (
          <tr key={teacher.id}>
            <td>{(pagination.page - 1) * pagination.pageSize + index + 1}</td>
            <td>
              <div className="entity-name-cell">
                <ProfileImage className="entity-avatar" src={teacher.profileImageUrl} alt={`صورة ${teacher.name}`} />
                <strong>{teacher.name}</strong>
              </div>
            </td>
            <td><span className="b bb">{teacher.degree || "—"}</span></td>
            <td>{teacher.position || "—"}</td>
            <td><span className="b bt">{TEACHER_MEMORIZATION_LABELS[teacher.memorization]}</span></td>
            <td>{teacher.groups.map((group) => group.name).join(" · ") || "—"}</td>
            <td>{teacher.phone || "—"}</td>
            <td>{isAdmin && teacher.salary !== null ? `${teacher.salary.toLocaleString()} دج` : "—"}</td>
            <td style={{ fontSize: 12 }}>{teacher.hireDate ? new Date(teacher.hireDate).toLocaleDateString("ar-DZ") : "—"}</td>
            <td><span className={`b ${teacher.status === "active" ? "bg" : "bo"}`}>{TEACHER_STATUS_LABELS[teacher.status]}</span></td>
            <td style={{ display: "flex", gap: 4 }}>
              {isAdmin && <button className="btn btn-o btn-sm" disabled={saving} onClick={() => openEdit(teacher)}>✏️</button>}
              {isAdmin && <button className="btn btn-r btn-sm" disabled={saving} onClick={() => void remove(teacher.id)}>🗑️</button>}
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
        title={edit ? "✏️ تعديل معلم" : "👨‍🏫 إضافة معلم"}
        footer={<>
          <button className="btn btn-o" disabled={saving} onClick={() => setOpen(false)}>إلغاء</button>
          <button className="btn btn-p" disabled={saving} onClick={() => void save()}>{saving ? "جارٍ الحفظ..." : edit ? "💾 حفظ" : "✅ إضافة"}</button>
        </>}
      >
        {error && <div className="alert aw" role="alert">⚠️ {error}</div>}
        <div className="fg">
          <div className="fgg full"><label>الاسم الكامل *</label><input maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="fgg"><label>رقم الهاتف</label><input type="tel" maxLength={64} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          <div className="fgg"><label>الشهادة</label><input list="teacher-degrees" maxLength={200} value={form.degree} onChange={(e) => setForm({ ...form, degree: e.target.value })} /><datalist id="teacher-degrees"><option value="إجازة في القرآن"/><option value="ليسانس شريعة"/><option value="ماستر"/><option value="أخرى"/></datalist></div>
          <div className="fgg"><label>الصفة</label><input maxLength={200} value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} placeholder="مثال: إمام، أستاذ، مؤطر" /></div>
          <div className="fgg"><label>مقدار حفظ المعلم للقرآن</label><select value={form.memorization} onChange={(e) => setForm({ ...form, memorization: e.target.value as TeacherMemorization })}>{(Object.entries(TEACHER_MEMORIZATION_LABELS) as Array<[TeacherMemorization, string]>).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          <div className="fgg"><label>الراتب الشهري (دج)</label><input type="number" min="0" step="0.01" value={form.salary ?? ""} onChange={(e) => setForm({ ...form, salary: e.target.value === "" ? null : Number(e.target.value) })} /></div>
          <div className="fgg"><label>تاريخ التوظيف</label><input type="date" value={form.hireDate} onChange={(e) => setForm({ ...form, hireDate: e.target.value })} /></div>
          <div className="fgg"><label>الحالة</label><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as "active" | "inactive" })}><option value="active">نشط</option><option value="inactive">غير نشط</option></select></div>
          <div className="fgg full profile-form-field">
            <label>الصورة الشخصية</label>
            <div className="profile-form-row">
              {open && <ProfileImage
                className="profile-form-avatar"
                src={edit?.profileImageUrl}
                alt={edit ? `صورة ${edit.name}` : "الصورة الافتراضية للمعلم"}
              />}
              <div className="profile-form-actions">
                {open && <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={(event) => setProfileImageFile(event.target.files?.[0] || null)}
                />}
                {edit && <button type="button" className="btn btn-o btn-sm" disabled={saving} onClick={() => void resetTeacherProfileImage()}>الصورة الافتراضية</button>}
                <small>اختياري · JPG/PNG/WEBP/GIF · حتى 10 MB</small>
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
