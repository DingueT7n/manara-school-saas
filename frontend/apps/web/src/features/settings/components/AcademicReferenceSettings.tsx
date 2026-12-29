import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { useState } from "react";
import { useApi } from "../../../shared/hooks/useApi";
import api from "../../../shared/api/api";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import type { SchoolSubject, SessionSubject, SessionSubjectKind, StudentLevelDefinition, StudentLevelKind } from "../../../shared/contracts/index";

function LevelManager({ kind, title }: { kind: StudentLevelKind; title: string }) {
  const { data, refetch, loading, error: loadError } = useApi<StudentLevelDefinition[]>(`/student-levels?kind=${kind}&includeInactive=true`);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const { busy, run } = useExclusiveAction();

  const add = async () => {
    if (!name.trim()) return setError("اسم المستوى مطلوب.");
    try {
      await api.post("/student-levels", { kind, name: name.trim(), description: description.trim() || null, sortOrder: (data?.length || 0) * 10, isDefault: false });
      setName(""); setDescription(""); setError(""); await refetch();
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر إضافة المستوى")); }
  };

  const edit = async (level: StudentLevelDefinition) => {
    const nextName = window.prompt("اسم المستوى", level.name);
    if (nextName === null || !nextName.trim()) return;
    const nextDescription = window.prompt("الوصف (اختياري)", level.description || "");
    if (nextDescription === null) return;
    try {
      await api.patch(`/student-levels/${level.id}`, {
        name: nextName.trim(), description: nextDescription.trim() || null,
        sortOrder: level.sortOrder, isActive: level.isActive, isDefault: level.isDefault,
      });
      setError(""); await refetch();
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر تعديل المستوى")); }
  };

  const toggle = async (level: StudentLevelDefinition) => {
    if (level.isActive && !confirm("أرشفة هذا المستوى؟")) return;
    try {
      if (level.isActive) await api.delete(`/student-levels/${level.id}`);
      else await api.patch(`/student-levels/${level.id}`, { name: level.name, description: level.description, sortOrder: level.sortOrder, isActive: true, isDefault: level.isDefault });
      setError(""); await refetch();
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر تغيير حالة المستوى")); }
  };

  const setDefault = async (level: StudentLevelDefinition) => {
    try {
      await api.patch(`/student-levels/${level.id}`, { name: level.name, description: level.description, sortOrder: level.sortOrder, isActive: true, isDefault: true });
      setError(""); await refetch();
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر تعيين المستوى الافتراضي")); }
  };

  return (
    <section className="reference-manager">
      <h4>{title}</h4>
      <QueryFeedback loading={loading} error={loadError} empty={false} onRetry={refetch} />
      <fieldset className="modal-fields reference-fields" disabled={busy || loading || Boolean(loadError) || !data} aria-busy={busy}>
      <div className="reference-add-row">
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="اسم المستوى الجديد" />
        <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="وصف اختياري" />
        <button className="btn btn-p" onClick={() => void run(() => add())}>إضافة</button>
      </div>
      {error && <div className="alert aw">⚠️ {error}</div>}
      <div className="tw"><table><thead><tr><th>المستوى</th><th>الوصف</th><th>الطلاب</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
        {(data || []).map((level) => <tr key={level.id} className={!level.isActive ? "is-archived" : ""}>
          <td><strong>{level.name}</strong>{level.isDefault && <span className="b bo" style={{ marginInlineStart: 6 }}>افتراضي</span>}</td>
          <td>{level.description || "—"}</td>
          <td>{level.studentsCount}</td>
          <td><span className={`b ${level.isActive ? "bg" : "bgy"}`}>{level.isActive ? "نشط" : "مؤرشف"}</span></td>
          <td><div className="table-actions"><button className="btn btn-o btn-sm" onClick={() => void run(() => edit(level))}>تعديل</button>{!level.isDefault && level.isActive && <button className="btn btn-o btn-sm" onClick={() => void run(() => setDefault(level))}>افتراضي</button>}<button className={`btn ${level.isActive ? "btn-r" : "btn-o"} btn-sm`} onClick={() => void run(() => toggle(level))}>{level.isActive ? "أرشفة" : "إعادة تفعيل"}</button></div></td>
        </tr>)}
      </tbody></table></div>
      <small className="reference-help">الأرشفة تمنع الاختيار في السجلات الجديدة ولا تحذف بيانات الطلاب السابقة.</small>
      </fieldset>
    </section>
  );
}

function SubjectManager() {
  const { data, refetch, loading, error: loadError } = useApi<SchoolSubject[]>("/school-subjects?includeInactive=true");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const { busy, run } = useExclusiveAction();

  const add = async () => {
    if (!name.trim()) return setError("اسم المادة مطلوب.");
    try {
      await api.post("/school-subjects", { name: name.trim(), description: description.trim() || null, sortOrder: (data?.length || 0) * 10 });
      setName(""); setDescription(""); setError(""); await refetch();
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر إضافة المادة")); }
  };

  const edit = async (subject: SchoolSubject) => {
    const nextName = window.prompt("اسم المادة", subject.name);
    if (nextName === null || !nextName.trim()) return;
    const nextDescription = window.prompt("الوصف (اختياري)", subject.description || "");
    if (nextDescription === null) return;
    try {
      await api.patch(`/school-subjects/${subject.id}`, { name: nextName.trim(), description: nextDescription.trim() || null, sortOrder: subject.sortOrder, isActive: subject.isActive });
      setError(""); await refetch();
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر تعديل المادة")); }
  };

  const toggle = async (subject: SchoolSubject) => {
    if (subject.isActive && !confirm("أرشفة هذه المادة؟")) return;
    try {
      if (subject.isActive) await api.delete(`/school-subjects/${subject.id}`);
      else await api.patch(`/school-subjects/${subject.id}`, { name: subject.name, description: subject.description, sortOrder: subject.sortOrder, isActive: true });
      setError(""); await refetch();
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر تغيير حالة المادة")); }
  };

  return (
    <section className="reference-manager is-subjects">
      <h4>المواد الدراسية</h4>
      <QueryFeedback loading={loading} error={loadError} empty={false} onRetry={refetch} />
      <fieldset className="modal-fields reference-fields" disabled={busy || loading || Boolean(loadError) || !data} aria-busy={busy}>
      <div className="reference-add-row">
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="اسم المادة الجديدة" />
        <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="وصف اختياري" />
        <button className="btn btn-p" onClick={() => void run(() => add())}>إضافة</button>
      </div>
      {error && <div className="alert aw">⚠️ {error}</div>}
      <div className="tw"><table><thead><tr><th>المادة</th><th>الوصف</th><th>العلامات المسجلة</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
        {(data || []).map((subject) => <tr key={subject.id} className={!subject.isActive ? "is-archived" : ""}>
          <td><strong>{subject.name}</strong></td><td>{subject.description || "—"}</td><td>{subject.gradesCount}</td>
          <td><span className={`b ${subject.isActive ? "bg" : "bgy"}`}>{subject.isActive ? "نشطة" : "مؤرشفة"}</span></td>
          <td><div className="table-actions"><button className="btn btn-o btn-sm" onClick={() => void run(() => edit(subject))}>تعديل</button><button className={`btn ${subject.isActive ? "btn-r" : "btn-o"} btn-sm`} onClick={() => void run(() => toggle(subject))}>{subject.isActive ? "أرشفة" : "إعادة تفعيل"}</button></div></td>
        </tr>)}
      </tbody></table></div>
      </fieldset>
    </section>
  );
}


const SESSION_SUBJECT_KIND_LABELS: Record<SessionSubjectKind, string> = {
  general: "مادة عامة",
  "quran-memorization": "حفظ القرآن",
  "quran-revision": "مراجعة القرآن",
  matn: "متن علمي",
};

function SessionSubjectManager() {
  const { data, refetch, loading, error: loadError } = useApi<SessionSubject[]>("/session-subjects?includeInactive=true");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("📚");
  const [kind, setKind] = useState<SessionSubjectKind>("general");
  const [error, setError] = useState("");
  const { busy, run } = useExclusiveAction();

  const add = async () => {
    if (!name.trim()) return setError("اسم مادة الحصة مطلوب.");
    try {
      await api.post("/session-subjects", {
        name: name.trim(),
        description: description.trim() || null,
        icon: icon.trim() || null,
        kind,
        sortOrder: (data?.length || 0) * 10,
      });
      setName(""); setDescription(""); setIcon("📚"); setKind("general"); setError("");
      await refetch();
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر إضافة مادة الحصة")); }
  };

  const edit = async (subject: SessionSubject) => {
    const nextName = window.prompt("اسم مادة الحصة", subject.name);
    if (nextName === null || !nextName.trim()) return;
    const nextDescription = window.prompt("الوصف (اختياري)", subject.description || "");
    if (nextDescription === null) return;
    const nextIcon = window.prompt("الرمز (اختياري)", subject.icon || "");
    if (nextIcon === null) return;
    const nextKind = window.prompt(
      "نوع المادة: general | quran-memorization | quran-revision | matn",
      subject.kind,
    );
    if (nextKind === null) return;
    if (!Object.prototype.hasOwnProperty.call(SESSION_SUBJECT_KIND_LABELS, nextKind)) {
      setError("نوع مادة الحصة غير صحيح.");
      return;
    }
    try {
      await api.patch(`/session-subjects/${subject.id}`, {
        name: nextName.trim(),
        description: nextDescription.trim() || null,
        icon: nextIcon.trim() || null,
        kind: nextKind as SessionSubjectKind,
        sortOrder: subject.sortOrder,
        isActive: subject.isActive,
      });
      setError(""); await refetch();
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر تعديل مادة الحصة")); }
  };

  const toggle = async (subject: SessionSubject) => {
    if (subject.isActive && !confirm("أرشفة هذه المادة؟")) return;
    try {
      if (subject.isActive) await api.delete(`/session-subjects/${subject.id}`);
      else await api.patch(`/session-subjects/${subject.id}`, {
        name: subject.name,
        description: subject.description,
        icon: subject.icon,
        kind: subject.kind,
        sortOrder: subject.sortOrder,
        isActive: true,
      });
      setError(""); await refetch();
    } catch (requestError) { setError(getApiErrorMessage(requestError, "تعذر تغيير حالة مادة الحصة")); }
  };

  return (
    <section className="reference-manager is-subjects">
      <h4>مواد الحصص</h4>
      <div className="alert ai">هذه القائمة تظهر في نافذة إنشاء الحصة. الأرشفة تمنع الاستعمال الجديد وتحافظ على الحصص السابقة.</div>
      <QueryFeedback loading={loading} error={loadError} empty={false} onRetry={refetch} />
      <fieldset className="modal-fields reference-fields" disabled={busy || loading || Boolean(loadError) || !data} aria-busy={busy}>
      <div className="reference-add-row session-subject-add-row">
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="اسم المادة الجديدة" />
        <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="وصف اختياري" />
        <input value={icon} onChange={(event) => setIcon(event.target.value)} placeholder="رمز مثل 📚" maxLength={8} />
        <select value={kind} onChange={(event) => setKind(event.target.value as SessionSubjectKind)}>
          {Object.entries(SESSION_SUBJECT_KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button className="btn btn-p" onClick={() => void run(() => add())}>إضافة</button>
      </div>
      {error && <div className="alert aw">⚠️ {error}</div>}
      <div className="tw"><table><thead><tr><th>المادة</th><th>النوع</th><th>الوصف</th><th>الحصص</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
        {(data || []).map((subject) => <tr key={subject.id} className={!subject.isActive ? "is-archived" : ""}>
          <td><strong>{subject.icon || "📚"} {subject.name}</strong><small className="reference-code">{subject.code}</small></td>
          <td>{SESSION_SUBJECT_KIND_LABELS[subject.kind]}</td>
          <td>{subject.description || "—"}</td>
          <td>{subject.sessionsCount}</td>
          <td><span className={`b ${subject.isActive ? "bg" : "bgy"}`}>{subject.isActive ? "نشطة" : "مؤرشفة"}</span></td>
          <td><div className="table-actions"><button className="btn btn-o btn-sm" onClick={() => void run(() => edit(subject))}>تعديل</button><button className={`btn ${subject.isActive ? "btn-r" : "btn-o"} btn-sm`} onClick={() => void run(() => toggle(subject))}>{subject.isActive ? "أرشفة" : "إعادة تفعيل"}</button></div></td>
        </tr>)}
      </tbody></table></div>
      </fieldset>
    </section>
  );
}

export function AcademicReferenceSettings() {
  return (
    <div className="academic-reference-settings">
      <div className="alert ai">المستويات والمواد خاصة بالمؤسسة الحالية. يمكن تعديلها دون التأثير على المؤسسات الأخرى، وتبقى السجلات التاريخية مرتبطة بالقيم المؤرشفة.</div>
      <div className="reference-manager-grid">
        <LevelManager kind="quran" title="المستويات القرآنية" />
        <LevelManager kind="school" title="المستويات الدراسية" />
      </div>
      <SessionSubjectManager />
      <SubjectManager />
    </div>
  );
}