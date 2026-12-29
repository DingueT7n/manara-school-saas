import type { ReportFormat } from "../../reports/printDocument";
import { wholeNumber, keepSelectedOption } from "../../../shared/utils/formValidation";
import { groupApi, type GroupFields } from "../api/groupApi";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useState } from "react";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import { useSchoolReferenceData } from "../../reference-data/useSchoolReferenceData";
import { StatsCard } from "../../../shared/ui/StatsCard";
import { DataTable } from "../../../shared/ui/DataTable";
import { Modal } from "../../../shared/ui/Modal";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import { Group, GroupTeacherAssignment } from "../../../shared/contracts/index";
import { useAuth } from "../../../shared/session/useAuth";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { exportSchoolDirectory } from "../../reports/exportSchoolDirectory";
import { printGroupReport } from "../../reports/printReports";

type AssignmentForm = Omit<GroupTeacherAssignment, "teacherName">;
const EMPTY = { name: "", level: "براعم", teacherId: "", room: "", sessPerWeek: 3, scheduleTime: "", teachers: [] as AssignmentForm[] };

export default function Groups() {
  const { canWrite, isAdmin, isTeacher, user, tenant } = useAuth();
  const pagination = useCursorPagination<Group>("/groups", 25);
  const { items: data, refetch } = pagination;
  const { data: references, loading: referencesLoading, error: referencesError, refetch: reloadReferences } = useSchoolReferenceData();
  const referencesReady = !!references && !referencesLoading && !referencesError;
  const teachers = isAdmin ? references?.teachers || [] : [];
  const canEditGroup = (group: Group) => isAdmin ||
    Boolean(references?.groups.find((item) => item.id === group.id)?.canEditGroup);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Group | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const availableTeachers = (edit?.teachers || []).reduce<readonly { id: string; name: string }[]>((options, teacher) =>
    keepSelectedOption(options, { id: teacher.teacherId, name: `${teacher.teacherName} (غير نشط أو غير متاح)` }), teachers);
  const teacherOptions = edit?.teacherId && edit.teacherName ? keepSelectedOption(availableTeachers, { id: edit.teacherId, name: `${edit.teacherName} (غير نشط أو غير متاح)` }) : availableTeachers;
  const [error, setError] = useState("");
  const { busy: saving, run: runMutation } = useExclusiveAction();
  const excel = useExclusiveAction();
  const exportExcel = (groupId?: string) => excel.run(async () => {
    if (!isAdmin) return;
    setError("");
    try { await exportSchoolDirectory(new URLSearchParams(groupId ? { groupId } : {})); }
    catch (e) { setError(getApiErrorMessage(e, "تعذر تصدير ملف Excel")); }
  });
  const [printingGroupId, setPrintingGroupId] = useState<string | null>(null);

  const openAdd = () => {
    if (saving || !referencesReady) return;
    setEdit(null);
    setForm({ ...EMPTY });
    setError("");
    setOpen(true);
  };

  const openEdit = (group: Group) => {
    if (saving || !referencesReady) return;
    if (!canEditGroup(group)) return;
    setEdit(group);
    setForm({
      name: group.name,
      level: group.level,
      teacherId: group.teacherId || "",
      room: group.room || "",
      sessPerWeek: group.sessPerWeek,
      scheduleTime: group.scheduleTime || "",
      teachers: (group.teachers?.length ? group.teachers : group.teacherId ? [{
        teacherId: group.teacherId, isPrimary: true, canManageAttendance: true,
        canManageAssessments: true, canManageSessions: true,
      }] : []).map(({ teacherId, isPrimary, canManageAttendance, canManageAssessments, canManageSessions }) =>
        ({ teacherId, isPrimary, canManageAttendance, canManageAssessments, canManageSessions })),
    });
    setError("");
    setOpen(true);
  };

  const save = () => runMutation(async () => {
    setError("");
    if (!form.name.trim() || form.name.trim().length > 200) {
      setError("اسم الفوج مطلوب (200 حرف كحد أقصى).");
      return;
    }

    if (!referencesReady || !wholeNumber(form.sessPerWeek, 0, 2147483647)) { setError("تحقق من بيانات الفوج وعدد الحصص الأسبوعية."); return; }
    const payload: GroupFields = {
      name: form.name.trim(),
      level: form.level,
      room: form.room,
      sessPerWeek: form.sessPerWeek,
      scheduleTime: form.scheduleTime,
    };

    // The backend only accepts teacher reassignment from admins. Omitting the
    // field for teachers prevents a false 403 when they edit their own group.
    if (isAdmin) {
      if (form.teachers.length && form.teachers.filter(item => item.isPrimary).length !== 1) { setError("يجب اختيار معلم رئيسي واحد."); return; }
      payload.teacherId = form.teachers.find((item) => item.isPrimary)?.teacherId || null;
      payload.teachers = form.teachers;
    }
    if (!edit && isTeacher) payload.teacherId = null;

    try {
      await groupApi.save(edit?.id, payload);
      setOpen(false);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حفظ الفوج"));
    }
  });

  const toggleTeacher = (teacherId: string) => {
    setForm((current) => {
      const exists = current.teachers.some((item) => item.teacherId === teacherId);
      if (exists) {
        const remaining = current.teachers.filter((item) => item.teacherId !== teacherId);
        if (remaining.length && !remaining.some((item) => item.isPrimary)) remaining[0] = { ...remaining[0], isPrimary: true, canManageAttendance: true, canManageAssessments: true, canManageSessions: true };
        return { ...current, teachers: remaining };
      }
      const isPrimary = current.teachers.length === 0;
      return { ...current, teachers: [...current.teachers, {
        teacherId, isPrimary, canManageAttendance: true,
        canManageAssessments: true, canManageSessions: isPrimary,
      }] };
    });
  };

  const patchAssignment = (teacherId: string, patch: Partial<AssignmentForm>) =>
    setForm((current) => ({ ...current, teachers: current.teachers.map((item) =>
      item.teacherId === teacherId ? { ...item, ...patch, ...(patch.isPrimary ? { canManageAttendance: true, canManageAssessments: true, canManageSessions: true } : {}) } : patch.isPrimary ? { ...item, isPrimary: false } : item) }));

  const remove = (id: string) => runMutation(async () => {
    setError("");
    try {
      if (!confirm("حذف الفوج؟")) return;
      await groupApi.remove(id);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إكمال العملية"));
    }
  });

  const printGroup = async (group: Group, format: ReportFormat = "pdf") => {
    setPrintingGroupId(group.id);
    setError("");
    try {
      await printGroupReport(group.id, {
        format,
        printedBy: user?.fullname || user?.username || "المستخدم",
        fallbackTenantName: tenant?.name,
      });
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تجهيز تقرير الفوج للطباعة"));
    } finally {
      setPrintingGroupId(null);
    }
  };

  return (
    <div className="page act">
      <div className="bg-row">
        {isAdmin && <button type="button" className="btn btn-o" disabled={excel.busy} onClick={() => void exportExcel()}>{excel.busy ? "جارٍ إعداد Excel..." : "📥 تصدير الأفواج والطلاب Excel"}</button>}
        {canWrite && <button className="btn btn-p" disabled={saving || !referencesReady} onClick={openAdd}>➕ إنشاء فوج</button>}
      </div>

      <QueryFeedback loading={referencesLoading} error={referencesError} onRetry={reloadReferences} />
      <div className="sg">
        {data.map((group) => (
          <StatsCard key={group.id} icon="👥" value={group.studentsCount} label={`${group.name} — ${group.level}`} color={group.level === "براعم" ? "teal" : "gold"} />
        ))}
      </div>

      <div className="stitle">📋 تفاصيل الأفواج</div>
      <DataTable headers={["الفوج", "المستوى", "المعلم", "الطلاب", "القاعة", "حصص/أسبوع", "التوقيت", "إجراءات"]}>
        {data.map((group) => (
          <tr key={group.id}>
            <td><strong>{group.name}</strong></td>
            <td><span className={`b ${group.level === "براعم" ? "bt" : "bo"}`}>{group.level}</span></td>
            <td><div className="group-teacher-tags">{(group.teachers?.length ? group.teachers : []).map((teacher) =>
              <span className={teacher.isPrimary ? "group-teacher-tag primary" : "group-teacher-tag"} key={teacher.teacherId}>
                {teacher.teacherName}{teacher.isPrimary ? " ★" : ""}
              </span>)}{!group.teachers?.length && (group.teacherName || "—")}</div></td>
            <td>{group.studentsCount} طالب</td>
            <td>{group.room || "—"}</td>
            <td>{group.sessPerWeek} حصص</td>
            <td>{group.scheduleTime || "—"}</td>
            <td style={{ display: "flex", gap: 4 }}>
              {isAdmin && (
                <>
                  <button
                  className="btn btn-o btn-sm"
                  disabled={printingGroupId !== null}
                  title="طباعة تقرير الفوج"
                  onClick={() => void printGroup(group)}
                >PDF</button>
                  <button
                  className="btn btn-o btn-sm"
                  disabled={printingGroupId !== null}
                  title="تصدير تقرير الفوج إلى Excel"
                  onClick={() => void printGroup(group, "excel")}
                >Excel التقرير</button>
                </>
              )}
              {isAdmin && <button type="button" className="btn btn-o btn-sm" disabled={excel.busy} aria-label={`تصدير Excel: ${group.name}`} title="تصدير طلاب الفوج إلى Excel" onClick={() => void exportExcel(group.id)}>Excel الحفظ</button>}
              {canEditGroup(group) && <button className="btn btn-o btn-sm" disabled={saving || !referencesReady} onClick={() => openEdit(group)}>✏️</button>}
              {isAdmin && <button className="btn btn-r btn-sm" disabled={saving} onClick={() => void remove(group.id)}>🗑️</button>}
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
        title={edit ? "✏️ تعديل الفوج" : "👥 إنشاء فوج جديد"}
        footer={<>
          <button className="btn btn-o" disabled={saving} onClick={() => setOpen(false)}>إلغاء</button>
          <button className="btn btn-p" disabled={saving || !referencesReady} onClick={() => void save()}>{edit ? "💾 حفظ" : "✅ إنشاء"}</button>
        </>}
      >
        {error && <div className="alert aw" role="alert">⚠️ {error}</div>}
        <div className="fg">
          <div className="fgg"><label>اسم الفوج *</label><input maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="fgg"><label>المستوى</label><select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}><option>براعم</option><option>كبار</option></select></div>
          {isAdmin && <div className="fgg group-teachers-editor">
            <label>المعلمون المسؤولون</label>
            <div className="group-teacher-picker">{teacherOptions.filter(teacher => teachers.some(active => active.id === teacher.id) || form.teachers.some(assignment => assignment.teacherId === teacher.id)).map((teacher) => {
              const assignment = form.teachers.find((item) => item.teacherId === teacher.id);
              return <div className={assignment ? "group-teacher-row selected" : "group-teacher-row"} key={teacher.id}>
                <label className="group-teacher-select"><input type="checkbox" checked={!!assignment} onChange={() => toggleTeacher(teacher.id)} /> {teacher.name}</label>
                {assignment && <div className="group-teacher-permissions">
                  <label><input type="radio" name="primaryTeacher" checked={assignment.isPrimary} onChange={() => patchAssignment(teacher.id, { isPrimary: true })} /> رئيسي</label>
                  <label><input type="checkbox" checked={assignment.canManageAttendance || assignment.isPrimary} disabled={assignment.isPrimary} onChange={(e) => patchAssignment(teacher.id, { canManageAttendance: e.target.checked })} /> الحضور</label>
                  <label><input type="checkbox" checked={assignment.canManageAssessments || assignment.isPrimary} disabled={assignment.isPrimary} onChange={(e) => patchAssignment(teacher.id, { canManageAssessments: e.target.checked })} /> التقييم</label>
                  <label><input type="checkbox" checked={assignment.canManageSessions || assignment.isPrimary} disabled={assignment.isPrimary} onChange={(e) => patchAssignment(teacher.id, { canManageSessions: e.target.checked })} /> الحصص</label>
                </div>}
              </div>;
            })}</div>
            <small>يجب تحديد معلم رئيسي واحد. المعلم الرئيسي يملك جميع الصلاحيات.</small>
          </div>}
          <div className="fgg"><label>القاعة</label><input maxLength={100} value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} /></div>
          <div className="fgg"><label>حصص أسبوعياً</label><input type="number" min="0" step="1" value={form.sessPerWeek} onChange={(e) => setForm({ ...form, sessPerWeek: Number(e.target.value) })} /></div>
          <div className="fgg"><label>التوقيت</label><input maxLength={100} value={form.scheduleTime} onChange={(e) => setForm({ ...form, scheduleTime: e.target.value })} /></div>
        </div>
      </Modal>
    </div>
  );
}
