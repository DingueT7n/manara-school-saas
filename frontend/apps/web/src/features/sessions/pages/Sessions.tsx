import { wholeNumber, keepSelectedOption } from "../../../shared/utils/formValidation";
import { sessionApi } from "../api/sessionApi";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useState } from "react";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import { useSchoolReferenceData } from "../../reference-data/useSchoolReferenceData";
import { useApi } from "../../../shared/hooks/useApi";
import { Modal } from "../../../shared/ui/Modal";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import {
  QuranTargetEditor,
  validateQuranTargets,
} from "../../quran/components/QuranTargetEditor";
import { QuranTargetSummary } from "../../quran/components/QuranTargetSummary";
import type {
  QuranActivityType,
  QuranCatalog,
  QuranTargetInput,
  Session,
  SessionSubjectKind,
} from "../../../shared/contracts/index";
import { FALLBACK_QURAN_CATALOG, fmt12, dayLabel } from "../../../shared/contracts/index";
import { useAuth } from "../../../shared/session/useAuth";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";

interface SessionForm {
  groupId: string;
  day: string;
  period: string;
  startTime: string;
  durationMin: number;
  teacherId: string;
  sessionSubjectId: string;
  mtnName: string;
  notes: string;
  quranTargets: QuranTargetInput[];
}

const EMPTY: SessionForm = {
  groupId: "",
  day: "السبت",
  period: "morning",
  startTime: "08:00",
  durationMin: 90,
  teacherId: "",
  sessionSubjectId: "",
  mtnName: "",
  notes: "",
  quranTargets: [],
};

function toTargetInput(session: Session): QuranTargetInput[] {
  return (session.quranTargets || []).map((target) => ({
    activityType: target.activityType,
    targetType: target.targetType,
    endSurahNumber: target.endSurahNumber, matnName: target.matnName, fromVerse: target.fromVerse, toVerse: target.toVerse,
    surahNumber: target.surahNumber,
    fromAyah: target.fromAyah,
    toAyah: target.toAyah,
    hizbNumber: target.hizbNumber,
    notes: target.notes,
  }));
}

function activityForKind(kind: SessionSubjectKind | undefined): QuranActivityType {
  return kind === "quran-revision" ? "revision" : "memorization";
}

export default function Sessions() {
  const { isAdmin } = useAuth();
  const { data: references, loading: referencesLoading, error: referencesError, refetch: reloadReferences } = useSchoolReferenceData(true);
  const referencesReady = !!references && !referencesLoading && !referencesError;
  const groups = references?.groups || [];
  const editableGroups = groups.filter((group) => group.canManageSessions);
  const canCreate = isAdmin || editableGroups.length > 0;
  const canEditSession = (session: Session) => isAdmin ||
    (groups.find((group) => group.id === session.groupId)?.canManageSessions ?? false);
  const teachers = isAdmin ? references?.teachers || [] : [];
  const sessionSubjects = references?.sessionSubjects || [];
  const activeSessionSubjects = sessionSubjects.filter((subject) => subject.isActive);
  const { data: quranCatalog, error: catalogError } = useApi<QuranCatalog>("/quran/catalog");
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Session | null>(null);
  const [filter, setFilter] = useState("all");
  const [groupFilter, setGroupFilter] = useState("");
  const [form, setForm] = useState<SessionForm>({ ...EMPTY });
  const teacherOptions = edit?.teacherId && form.teacherId === edit.teacherId && edit.teacherName
    ? keepSelectedOption(teachers, { id: edit.teacherId, name: `${edit.teacherName} (غير نشط أو غير متاح)` }) : teachers;
  const canSaveGroup = isAdmin ||
    (groups.find((group) => group.id === form.groupId)?.canManageSessions ?? false);
  const params = new URLSearchParams();
  if (filter !== "all") params.set("period", filter);
  if (groupFilter) params.set("groupId", groupFilter);
  const pagination = useCursorPagination<Session>(`/sessions${params.size ? `?${params.toString()}` : ""}`, 25);
  const { items: data, refetch } = pagination;
  const [error, setError] = useState("");
  const { busy: saving, run: runMutation } = useExclusiveAction();

  const selectedSubject = sessionSubjects.find((subject) => subject.id === form.sessionSubjectId);
  const isQuranSubject = selectedSubject?.kind === "quran-memorization" || selectedSubject?.kind === "quran-revision";
  const isMatnSubject = selectedSubject?.kind === "matn";
  const catalog = quranCatalog?.surahs?.length ? quranCatalog : FALLBACK_QURAN_CATALOG;

  const openAdd = () => {
    if (saving || !referencesReady) return;
    if (!canCreate) return;
    setEdit(null);
    const defaultSubject = activeSessionSubjects.find((subject) => subject.code === "hifz") || activeSessionSubjects[0];
    setForm({
      ...EMPTY,
      sessionSubjectId: defaultSubject?.id || "",
      quranTargets: [],
    });
    setError("");
    setOpen(true);
  };

  const openEdit = (session: Session) => {
    if (saving || !referencesReady) return;
    const targets = toTargetInput(session);
    if (!canEditSession(session)) return;
    setEdit(session);
    setForm({
      groupId: session.groupId,
      day: session.day,
      period: session.period || "morning",
      startTime: session.startTime.slice(0, 5),
      durationMin: session.durationMin,
      teacherId: session.teacherId || "",
      sessionSubjectId: session.sessionSubjectId || sessionSubjects.find((subject) => subject.code === session.subject)?.id || "",
      mtnName: session.mtnName || "",
      notes: session.notes || "",
      quranTargets: targets.length ? targets : [],
    });
    setError("");
    setOpen(true);
  };

  const onGroupSelect = (groupId: string) => {
    const group = groups.find((item) => item.id === groupId);
    setForm((previous) => ({
      ...previous,
      groupId,
      teacherId: group?.teacherId || "",
    }));
  };

  const onSubjectChange = (sessionSubjectId: string) => {
    setForm((previous) => ({
      ...previous,
      sessionSubjectId,
      quranTargets: previous.quranTargets,
    }));
  };

  const save = () => runMutation(async () => {
    setError("");
    if (!referencesReady || !canSaveGroup || (edit && !canEditSession(edit))) {
      setError("ليس لديك إذن لإدارة حصص هذا الفوج.");
      return;
    }
    if (!form.groupId) {
      setError("اختيار الفوج مطلوب.");
      return;
    }
    if (!form.startTime) {
      setError("وقت بداية الحصة مطلوب.");
      return;
    }
    if (!selectedSubject) {
      setError("اختيار مادة الحصة مطلوب.");
      return;
    }
    if (!wholeNumber(form.durationMin, 1, 720)) {
      setError("مدة الحصة يجب أن تكون بين دقيقة و 720 دقيقة.");
      return;
    }

    if (!isQuranSubject && !isMatnSubject && form.quranTargets.length && !window.confirm("سيتم حذف خطة الأنشطة القرآنية عند تغيير مادة الحصة. هل تريد المتابعة؟")) return;
    const quranTargets = isQuranSubject || isMatnSubject ? form.quranTargets : [];
    const targetError = validateQuranTargets(quranTargets, catalog);
    if (targetError) {
      setError(targetError);
      return;
    }

    const payload = {
      groupId: form.groupId,
      ...(isAdmin ? { teacherId: form.teacherId || null } : {}),
      day: form.day,
      startTime: form.startTime,
      period: form.period,
      durationMin: form.durationMin,
      sessionSubjectId: selectedSubject.id,
      subject: selectedSubject.code,
      surah: null,
      fromAya: null,
      toAya: null,
      mtnName: isMatnSubject ? form.mtnName.trim() || null : null,
      notes: form.notes.trim() || null,
      quranTargets,
    };

    try {
      await sessionApi.save(edit?.id, payload);
      setOpen(false);
      setEdit(null);
      setForm({ ...EMPTY });
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, edit ? "تعذر تعديل الحصة" : "تعذر إنشاء الحصة"));
    }
  });

  const remove = (id: string) => runMutation(async () => {
    setError("");
    try {
      if (!confirm("حذف الحصة؟")) return;
      await sessionApi.remove(id);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إكمال العملية"));
    }
  });

  const filtered = data;

  return (
    <div className="page act">
      <div className="bg-row responsive-toolbar" style={{ justifyContent: "space-between" }}>
        <div className="responsive-toolbar-group">
          {canCreate && <button className="btn btn-p" disabled={saving || !referencesReady} onClick={openAdd}>➕ إضافة حصة</button>}
          <select value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}>
            <option value="">كل الأفواج</option>
            {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </div>
        <div className="seg">
          {[["all", "الكل"], ["morning", "☀️ صباحي"], ["afternoon", "🌤️ بعد الظهر"], ["evening", "🌙 مسائي"]].map(([value, label]) => (
            <button key={value} className={`seg-b ${filter === value ? "act" : ""}`} onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
      </div>

      <QueryFeedback loading={referencesLoading} error={referencesError} onRetry={reloadReferences} />
      {catalogError && <div className="alert ai">ℹ️ تعذر تحميل دليل السور من الخادم؛ تم تشغيل الدليل المحلي الكامل مؤقتاً.</div>}

      <div className="session-list">
        {filtered.map((session) => {
          const subjectIcon = session.subjectIcon || "📚";
          const subjectName = session.subjectName || session.subject;
          return (
            <article className={`sess-card ${session.period === "evening" ? "eve" : ""}`} key={session.id}>
              <div className="sess-hdr">
                <span className="sess-ttl">{subjectIcon} {subjectName} — {session.groupName}</span>
                <div className="session-card-actions">
                  <span className="stag sg">{dayLabel(session.day)}</span>
                  <span className="b bgy">{session.period === "morning" ? "☀️ صباحي" : session.period === "afternoon" ? "🌤️ بعد الظهر" : "🌙 مسائي"}</span>
                  {canEditSession(session) && <button className="btn btn-o btn-sm" disabled={saving || !referencesReady} onClick={() => openEdit(session)}>✏️ تعديل</button>}
                  {canEditSession(session) && <button className="btn btn-r btn-sm" disabled={saving} onClick={() => void remove(session.id)}>🗑️</button>}
                </div>
              </div>
              <div className="sess-body">
                <span>👥 {session.groupName}</span>
                <span>👨‍🏫 {session.teacherName || "—"}</span>
                <span>🕐 {fmt12(session.startTime)}</span>
                <span>⏱ {session.durationMin} دقيقة</span>
                {session.subjectKind === "matn" && session.mtnName && <span>📜 {session.mtnName}</span>}
                {session.notes && <span style={{ color: "var(--muted)" }}>📝 {session.notes}</span>}
              </div>
              {(session.quranTargets?.length > 0 || session.surah) && (
                <div className="session-quran-plan">
                  <strong>الخطة القرآنية</strong>
                  <QuranTargetSummary
                    items={session.quranTargets || []}
                    emptyText={session.surah ? `${session.surah} ${session.fromAya || ""}–${session.toAya || ""}` : "لا توجد أهداف"}
                  />
                </div>
              )}
            </article>
          );
        })}
        
      </div>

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
        title={edit ? "✏️ تعديل الحصة والخطة القرآنية" : "🕐 إضافة حصة دراسية"}
        wide
        footer={<>
          <button className="btn btn-o" disabled={saving} onClick={() => setOpen(false)}>إلغاء</button>
          <button className="btn btn-p" disabled={saving || !referencesReady || !canSaveGroup || (edit !== null && !canEditSession(edit))} onClick={() => void save()}>{edit ? "💾 حفظ التعديلات" : "✅ إضافة"}</button>
        </>}
      >
        {error && <div className="alert aw" role="alert">⚠️ {error}</div>}
        <div className="fg">
          <div className="fgg"><label>الفوج *</label><select value={form.groupId} onChange={(event) => onGroupSelect(event.target.value)}><option value="">— اختر —</option>{groups.filter((group) => group.canManageSessions).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></div>
          <div className="fgg"><label>اليوم</label><select value={form.day} onChange={(event) => setForm({ ...form, day: event.target.value })}>{["السبت", "الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"].map((day) => <option key={day}>{day}</option>)}</select></div>
          <div className="fgg"><label>الفترة</label><select value={form.period} onChange={(event) => setForm({ ...form, period: event.target.value })}><option value="morning">☀️ صباحي</option><option value="afternoon">🌤️ بعد الظهر</option><option value="evening">🌙 مسائي</option></select></div>
          <div className="fgg"><label>وقت البداية</label><input type="time" value={form.startTime} onChange={(event) => setForm({ ...form, startTime: event.target.value })} /></div>
          <div className="fgg"><label>المدة (دقيقة)</label><input type="number" min="1" max="720" step="1" value={form.durationMin} onChange={(event) => setForm({ ...form, durationMin: Number(event.target.value) })} /></div>
          {isAdmin && <div className="fgg"><label>المعلم</label><select value={form.teacherId} onChange={(event) => setForm({ ...form, teacherId: event.target.value })}><option value="">— تلقائي/بدون —</option>{teacherOptions.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></div>}
          <div className="fgg full"><label>مادة الحصة *</label><select value={form.sessionSubjectId} onChange={(event) => onSubjectChange(event.target.value)}><option value="">— اختر المادة —</option>{sessionSubjects.filter((subject) => subject.isActive || subject.id === form.sessionSubjectId).map((subject) => <option key={subject.id} value={subject.id}>{subject.icon || "📚"} {subject.name}{subject.isActive ? "" : " (مؤرشفة)"}</option>)}</select>{!activeSessionSubjects.length && <small className="field-help">أضف مواد الحصص من صفحة الإعدادات أولاً.</small>}</div>

          {isMatnSubject && <div className="fgg full"><label>اسم المتن العلمي</label><input value={form.mtnName} onChange={(event) => setForm({ ...form, mtnName: event.target.value })} /></div>}

          {(isQuranSubject || isMatnSubject) && (
            <div className="fgg full">
              <label>خطة الأنشطة</label>
              <p className="field-help">يمكن الجمع بين الحفظ الجديد والمراجعة والمتون وإضافة نطاقات سور أو أحزاب في الحصة نفسها.</p>
              <QuranTargetEditor
                value={form.quranTargets}
                onChange={(quranTargets) => setForm((previous) => ({ ...previous, quranTargets }))}
                catalog={catalog}
                defaultMatnName={form.mtnName}
                defaultActivity={isMatnSubject ? "matn" : activityForKind(selectedSubject?.kind)}
              />
            </div>
          )}


          <div className="fgg full"><label>ملاحظات عامة</label><textarea maxLength={2000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></div>
        </div>
      </Modal>
    </div>
  );
}