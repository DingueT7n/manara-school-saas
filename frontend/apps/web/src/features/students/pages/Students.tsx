import type { ReportFormat } from "../../reports/printDocument";
import { wholeNumber, validOptionalAgeRange } from "../../../shared/utils/formValidation";
import { localDate } from "../../../shared/utils/localDate";
import { studentApi } from "../api/studentApi";
import { captureViewer } from "../../../shared/api/viewerRequest";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useMemo, useState } from "react";
import { authStorage } from "../../../shared/session/authStorage";
import { Link, useNavigate } from "react-router-dom";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import { useSchoolReferenceData } from "../../reference-data/useSchoolReferenceData";
import { useDebouncedValue } from "../../../shared/hooks/useDebouncedValue";
import { useApi } from "../../../shared/hooks/useApi";
import { DataTable } from "../../../shared/ui/DataTable";
import { Modal } from "../../../shared/ui/Modal";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import { StudentCard } from "../components/StudentCard";
import { validateProfileImageFile } from "../../../shared/media/ProfileImage";
import {
  AcademicRecordEditor,
  createAcademicRecordDraft,
  toAcademicRecordPayload,
  validateAcademicRecordDraft,
  type AcademicRecordDraft,
} from "../components/AcademicRecordEditor";
import api from "../../../shared/api/api";
import {
  Student,
  StudentCardBranding,
  StudentCardItem,
  SchoolConfigResponse,
  STUDENT_STATUS_LABELS,
  nullableDate,
} from "../../../shared/contracts/index";
import { useAuth } from "../../../shared/session/useAuth";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { exportSchoolDirectory } from "../../reports/exportSchoolDirectory";
import { printStudentsReport } from "../../reports/printReports";

type StudentForm = {
  firstName: string;
  lastName: string;
  dob: string;
  birthPlace: string;
  sex: string;
  quranLevelId: string;
  schoolLevelId: string;
  groupId: string;
  guardian: string;
  phone: string;
  address: string;
  fatherJob: string;
  motherName: string;
  motherJob: string;
  motherStatus: string;
  siblingsCount: number;
  parentSpaceRegistered: boolean;
  healthStatus: string;
};

const EMPTY: StudentForm = {
  firstName: "", lastName: "", dob: "", birthPlace: "",
  sex: "ذكر", quranLevelId: "", schoolLevelId: "", groupId: "",
  guardian: "", phone: "", address: "",
  fatherJob: "", motherName: "", motherJob: "", motherStatus: "",
  siblingsCount: 0, parentSpaceRegistered: false, healthStatus: "",
};

export default function Students() {
  const { canWrite, isAdmin, isTeacher, user, tenant } = useAuth();
  const [q, setQ] = useState("");
  const [g, setG] = useState("");
  const [quranLevelFilter, setQuranLevelFilter] = useState("");
  const [schoolLevelFilter, setSchoolLevelFilter] = useState("");
  const [motherStatusFilter, setMotherStatusFilter] = useState("");
  const [sexFilter, setSexFilter] = useState("");
  const [minAgeFilter, setMinAgeFilter] = useState("");
  const [maxAgeFilter, setMaxAgeFilter] = useState("");
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Student | null>(null);
  const [tab, setTab] = useState<"basic" | "academic" | "family" | "other">("basic");
  const [form, setForm] = useState<StudentForm>({ ...EMPTY });
  const [academic, setAcademic] = useState<AcademicRecordDraft>(() => createAcademicRecordDraft([]));
  const [includeAcademicRecord, setIncludeAcademicRecord] = useState(false);
  const [error, setError] = useState("");
  const { busy: saving, run: runMutation } = useExclusiveAction();
  const [profileImageFile, setProfileImageFile] = useState<File | null>(null);
  const [cardsOpen, setCardsOpen] = useState(false);
  const { busy: cardsLoading, run: loadCards } = useExclusiveAction();
  const [cardBranding, setCardBranding] = useState<StudentCardBranding | null>(null);
  const [cardItems, setCardItems] = useState<StudentCardItem[]>([]);
  const [cardsNotice, setCardsNotice] = useState("");
  const [cardPreferenceSaving, setCardPreferenceSaving] = useState(false);
  const [reportPrinting, setReportPrinting] = useState(false);
  const excel = useExclusiveAction();
  const [cardsPrinting, setCardsPrinting] = useState(false);

  const debouncedSearch = useDebouncedValue(q.trim(), 300);

  const validAges = validOptionalAgeRange(minAgeFilter, maxAgeFilter);
  const searchSettled = q.trim() === debouncedSearch;
  const query = useMemo(() => {
    if (!validAges) return null;
    const params = new URLSearchParams();
    if (debouncedSearch) params.set("search", debouncedSearch);
    if (g) params.set("groupId", g);
    if (quranLevelFilter) params.set("quranLevelId", quranLevelFilter);
    if (schoolLevelFilter) params.set("schoolLevelId", schoolLevelFilter);
    if (motherStatusFilter) params.set("motherStatus", motherStatusFilter);
    if (sexFilter) params.set("gender", sexFilter);
    if (minAgeFilter) params.set("minAge", minAgeFilter);
    if (maxAgeFilter) params.set("maxAge", maxAgeFilter);
    return `/students${params.size ? `?${params.toString()}` : ""}`;
  }, [debouncedSearch, g, maxAgeFilter, minAgeFilter, motherStatusFilter, quranLevelFilter, schoolLevelFilter, sexFilter, validAges]);

  const pagination = useCursorPagination<Student>(query, 25);
  const students = pagination.items;
  const { refetch } = pagination;
  const { data: references, error: referencesError, loading: referencesLoading, refetch: reloadReferences } = useSchoolReferenceData(true);
  const { data: schoolConfig, refetch: refetchSchoolConfig } = useApi<SchoolConfigResponse>("/config", { staleTimeMs: 60_000 });
  const showCardProfileImage = (schoolConfig?.values.student_card_show_profile_image || "").toLowerCase() === "true";
  const groups = references?.groups || [];
  const quranLevels = references?.quranLevels || [];
  const schoolLevels = references?.schoolLevels || [];
  const subjects = references?.subjects || [];
  const nav = useNavigate();

  const activeQuranLevels = quranLevels.filter((item) => item.isActive);
  const activeSchoolLevels = schoolLevels.filter((item) => item.isActive);
  const activeSubjects = subjects.filter((item) => item.isActive);
  const cardPages = useMemo(() => {
    const pages: StudentCardItem[][] = [];
    for (let index = 0; index < cardItems.length; index += 2) {
      pages.push(cardItems.slice(index, index + 2));
    }
    return pages;
  }, [cardItems]);

  const field = <K extends keyof StudentForm>(key: K, value: StudentForm[K]) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  const openAdd = () => {
    if (saving || referencesLoading || referencesError || !references) return;
    const defaultQuran = activeQuranLevels.find((item) => item.isDefault) || activeQuranLevels[0];
    const defaultSchool = activeSchoolLevels.find((item) => item.isDefault) || activeSchoolLevels[0];
    setEdit(null);
    setForm({
      ...EMPTY,
      quranLevelId: defaultQuran?.id || "",
      schoolLevelId: defaultSchool?.id || "",
    });
    setAcademic(createAcademicRecordDraft(activeSubjects, null, defaultSchool?.id || ""));
    setIncludeAcademicRecord(false);
    setProfileImageFile(null);
    setTab("basic");
    setError("");
    setOpen(true);
  };

  const openEdit = (student: Student) => {
    if (saving || referencesLoading || referencesError || !references) return;
    setEdit(student);
    setForm({
      firstName: student.firstName,
      lastName: student.lastName,
      dob: student.dob || "",
      birthPlace: student.birthPlace || "",
      sex: student.sex || "ذكر",
      quranLevelId: student.quranLevelId || "",
      schoolLevelId: student.schoolLevelId || "",
      groupId: student.groupId || "",
      guardian: student.guardian || "",
      phone: student.phone || "",
      address: student.address || "",
      fatherJob: student.fatherJob || "",
      motherName: student.motherName || "",
      motherJob: student.motherJob || "",
      motherStatus: student.motherStatus || "",
      siblingsCount: student.siblingsCount,
      parentSpaceRegistered: student.parentSpaceRegistered,
      healthStatus: student.healthStatus || "",
    });
    setAcademic(createAcademicRecordDraft(activeSubjects, null, student.schoolLevelId || ""));
    setIncludeAcademicRecord(false);
    setProfileImageFile(null);
    setTab("basic");
    setError("");
    setOpen(true);
  };

  const save = () => runMutation(async () => {
    setError("");
    if (!form.firstName.trim() || !form.lastName.trim() || form.firstName.trim().length > 100 || form.lastName.trim().length > 100) {
      setTab("basic");
      setError("الاسم واللقب مطلوبان (100 حرف كحد أقصى لكل منهما).");
      return;
    }
    if (form.dob && form.dob > localDate()) {
      setTab("basic"); setError("تاريخ الميلاد لا يمكن أن يكون في المستقبل."); return;
    }
    if (!wholeNumber(form.siblingsCount, 0, 2147483647)) {
      setTab("family"); setError("عدد الإخوة يجب أن يكون عدداً صحيحاً غير سالب."); return;
    }
    if (referencesLoading || referencesError || !references) { setError("تعذر التحقق من البيانات المرجعية. حاول مجدداً."); return; }
    if (edit?.groupId && !form.groupId) { setTab("basic"); setError("لا يدعم تعديل الطالب إزالة الفوج حالياً؛ اختر فوجاً آخر."); return; }
    if (!form.quranLevelId) {
      setTab("basic");
      setError("اختيار المستوى القرآني مطلوب.");
      return;
    }
    const imageValidation = profileImageFile ? validateProfileImageFile(profileImageFile) : null;
    if (imageValidation) {
      setTab("basic");
      setError(imageValidation);
      return;
    }
    if (!edit && includeAcademicRecord) {
      const academicError = validateAcademicRecordDraft(academic);
      if (academicError) {
        setTab("academic");
        setError(academicError);
        return;
      }
    }

    const payload = {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      dob: nullableDate(form.dob),
      birthPlace: form.birthPlace.trim() || null,
      sex: form.sex,
      quranLevelId: edit?.quranLevelId === form.quranLevelId ? null : form.quranLevelId || null,
      schoolLevelId: edit?.schoolLevelId === form.schoolLevelId ? null : form.schoolLevelId || null,
      groupId: form.groupId || null,
      guardian: form.guardian.trim() || null,
      phone: form.phone.trim() || null,
      address: form.address.trim() || null,
      fatherJob: form.fatherJob.trim() || null,
      motherName: form.motherName.trim() || null,
      motherJob: form.motherJob.trim() || null,
      motherStatus: form.motherStatus || null,
      siblingsCount: form.siblingsCount,
      parentSpaceRegistered: form.parentSpaceRegistered,
      healthStatus: form.healthStatus.trim() || null,
      status: edit?.status || "active",
      ...(edit && !form.schoolLevelId ? { clearSchoolLevel: true } : {}),
      ...(!edit && includeAcademicRecord ? { academicRecord: toAcademicRecordPayload(academic) } : {}),
    };

    try {
      const config = captureViewer();
      const response = await studentApi.save(edit?.id, payload, config);
      const savedStudent = response.data;

      if (profileImageFile) {
        try {
          const data = new FormData();
          data.append("image", profileImageFile);
          await studentApi.uploadProfileImage(savedStudent.id, data, config);
        } catch (requestError) {
          setEdit(savedStudent);
          await refetch();
          setError(`تم حفظ بيانات الطالب، لكن تعذر رفع الصورة: ${getApiErrorMessage(requestError, "خطأ في رفع الصورة")}`);
          return;
        }
      }

      setOpen(false);
      setForm({ ...EMPTY });
      setProfileImageFile(null);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حفظ بيانات الطالب"));
    }
  });

  const remove = (id: string) => runMutation(async () => {
    setError("");
    if (!confirm("هل تريد حذف هذا الطالب؟")) return;
    try {
      await studentApi.remove(id);
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حذف الطالب"));
    }
  });

  const toggleStatus = (student: Student) => runMutation(async () => {
    setError("");
    try {
      await studentApi.setStatus(student.id, student.status === "active" ? "inactive" : "active");
      await refetch();
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تغيير حالة الطالب"));
    }
  });

  const openStudentCard = (studentId: string) => loadCards(async () => {
    setCardsNotice("");
    setCardBranding(null);
    setCardItems([]);
    setCardsOpen(true);
    try {
      const response = await studentApi.card(studentId, captureViewer());
      setCardBranding(response.data.branding);
      setCardItems([response.data.student]);
    } catch (requestError) {
      setCardsNotice(getApiErrorMessage(requestError, "تعذر تحميل بطاقة الطالب"));
    }
  });

  const openAllStudentCards = () => loadCards(async () => {
    if (!validAges || !searchSettled) return;
    const maxCards = 2000;
    setCardsNotice("");
    setCardBranding(null);
    setCardItems([]);
    setCardsOpen(true);

    try {
      const filters = new URLSearchParams();
      if (debouncedSearch) filters.set("search", debouncedSearch);
      if (g) filters.set("groupId", g);
      if (quranLevelFilter) filters.set("quranLevelId", quranLevelFilter);
      if (schoolLevelFilter) filters.set("schoolLevelId", schoolLevelFilter);
      if (motherStatusFilter) filters.set("motherStatus", motherStatusFilter);
      if (sexFilter) filters.set("gender", sexFilter);
      if (minAgeFilter) filters.set("minAge", minAgeFilter);
      if (maxAgeFilter) filters.set("maxAge", maxAgeFilter);

      const config = captureViewer();
      const collected: StudentCardItem[] = [];
      let cursor: string | null = null;
      let hasNextPage = true;
      let totalCount: number | null = null;
      const seenCursors = new Set<string>();

      while (hasNextPage && collected.length < maxCards) {
        const remaining = maxCards - collected.length;
        filters.set("pageSize", String(Math.min(400, remaining)));
        filters.set("includeTotalCount", cursor ? "false" : "true");
        if (cursor) filters.set("cursor", cursor);
        else filters.delete("cursor");
        const response = await studentApi.cards(filters, config);
        setCardBranding(response.data.branding);
        collected.push(...response.data.items);
        totalCount = response.data.totalCount ?? totalCount;
        cursor = response.data.nextCursor;
        hasNextPage = response.data.hasNextPage && Boolean(cursor);
        if (hasNextPage && cursor) {
          if (seenCursors.has(cursor)) throw new Error("تعذر إكمال تحميل البطاقات. حاول مجدداً.");
          seenCursors.add(cursor);
        }
      }

      setCardItems(collected);
      if (hasNextPage || (totalCount !== null && totalCount > collected.length)) {
        setCardsNotice(`تم تحميل أول ${collected.length} بطاقة فقط لحماية المتصفح. استعمل فلاتر الفوج أو المستوى لطباعة الباقي.`);
      }
    } catch (requestError) {
      setCardsNotice(getApiErrorMessage(requestError, "تعذر تحميل بطاقات الطلاب"));
    }
  });

  const setTenantCardPhotoPreference = async (showPhoto: boolean) => {
    if (!isAdmin) return;

    setCardPreferenceSaving(true);
    setCardsNotice("");
    try {
      await api.put<SchoolConfigResponse>("/config", {
        values: {
          student_card_show_profile_image: showPhoto ? "true" : "false",
        },
      });
      await refetchSchoolConfig();
    } catch (requestError) {
      setCardsNotice(getApiErrorMessage(requestError, "تعذر حفظ خيار صورة بطاقة الطالب"));
    } finally {
      setCardPreferenceSaving(false);
    }
  };

  const printStudentCards = async () => {
    const printClass = "printing-student-cards";
    const cleanup = () => document.body.classList.remove(printClass);

    if (cardsPrinting) return;
    const viewer = authStorage.viewerKey();
    setCardsPrinting(true);
    setCardsNotice("");
    try {
      const deadline = Date.now() + 15_000;
      const pending = () => Array.from(document.querySelectorAll<HTMLImageElement>(
        ".student-card-print-document img",
      )).some(image => image.dataset.mediaPending === "true" || !image.complete);
      while (pending() && Date.now() < deadline) {
        await new Promise<void>(resolve => window.setTimeout(resolve, 100));
      }
      if (pending()) {
        setCardsNotice("لم يكتمل تحميل الصور. يرجى الانتظار قليلاً ثم إعادة الطباعة.");
        return;
      }
      if ("fonts" in document) await document.fonts.ready;
      if (!viewer || viewer !== authStorage.viewerKey() || !document.querySelector(".student-card-print-document")) return;
      document.body.classList.add(printClass);
      window.addEventListener("afterprint", cleanup, { once: true });
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.print()));
    } finally { setCardsPrinting(false); }
  };

  const printStudentList = async (format: ReportFormat = "pdf") => {
    if (!validAges || !searchSettled) return;
    setReportPrinting(true);
    setError("");
    try {
      await printStudentsReport({
        search: debouncedSearch,
        groupId: g,
        quranLevelId: quranLevelFilter,
        schoolLevelId: schoolLevelFilter,
        motherStatus: motherStatusFilter,
        gender: sexFilter,
        minAge: minAgeFilter,
        maxAge: maxAgeFilter,
      }, {
        format,
        printedBy: user?.fullname || user?.username || "المستخدم",
        fallbackTenantName: tenant?.name,
      });
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تجهيز تقرير الطلاب للطباعة"));
    } finally {
      setReportPrinting(false);
    }
  };

  const exportExcel = () => excel.run(async () => {
    if (!isAdmin || !query || !validAges || !searchSettled) return;
    setError("");
    try { await exportSchoolDirectory(new URLSearchParams(query.split("?")[1] || "")); }
    catch (e) { setError(getApiErrorMessage(e, "تعذر تصدير ملف Excel")); }
  });

  const tabs = [
    { key: "basic", label: "البيانات الأساسية" },
    { key: "academic", label: "البيانات الدراسية" },
    { key: "family", label: "بيانات الأسرة" },
    { key: "other", label: "بيانات إضافية" },
  ] as const;

  return (
    <div className="page act">
      <div className="bg-row responsive-toolbar">
        {canWrite && <button className="btn btn-p" disabled={saving || referencesLoading || !!referencesError || !references} onClick={openAdd}>➕ إضافة طالب</button>}
        <button className="btn btn-o" disabled={cardsLoading || !validAges || !searchSettled} onClick={() => void openAllStudentCards()}>🪪 معاينة وطباعة البطاقات</button>
        {isAdmin && (
          <>
            <button className="btn btn-o" disabled={reportPrinting || !validAges || !searchSettled} onClick={() => void printStudentList()}>
            {reportPrinting ? "جارٍ تجهيز التقرير..." : "PDF — طباعة قائمة الطلاب"}
          </button>
            <button className="btn btn-o" disabled={reportPrinting || !validAges || !searchSettled} onClick={() => void printStudentList("excel")}>Excel التقرير</button>
          </>
        )}
        {isAdmin && <button type="button" className="btn btn-o" disabled={excel.busy || !validAges || !searchSettled} onClick={() => void exportExcel()}>{excel.busy ? "جارٍ إعداد Excel..." : "📥 Excel — سجل الحفظ"}</button>}
        <input placeholder="🔍 بحث..." value={q} onChange={(event) => setQ(event.target.value)} style={{ width: 200 }} />
        <select value={g} onChange={(event) => setG(event.target.value)}>
          <option value="">كل الأفواج</option>
          {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select>
        <select value={quranLevelFilter} onChange={(event) => setQuranLevelFilter(event.target.value)}>
          <option value="">كل المستويات القرآنية</option>
          {activeQuranLevels.map((level) => <option key={level.id} value={level.id}>{level.name}</option>)}
        </select>
        <select value={schoolLevelFilter} onChange={(event) => setSchoolLevelFilter(event.target.value)}>
          <option value="">كل المستويات الدراسية</option>
          {activeSchoolLevels.map((level) => <option key={level.id} value={level.id}>{level.name}</option>)}
        </select>
        <select value={sexFilter} onChange={(event) => setSexFilter(event.target.value)}>
          <option value="">كل الأجناس</option>
          <option value="ذكر">ذكور</option>
          <option value="أنثى">إناث</option>
        </select>
        <select value={motherStatusFilter} onChange={(event) => setMotherStatusFilter(event.target.value)}>
          <option value="">كل حالات الأم</option>
          <option value="متزوجة">متزوجة</option>
          <option value="مطلقة">مطلقة</option>
          <option value="أرملة">أرملة</option>
          <option value="متوفية">متوفية</option>
        </select>
        <input
          type="number"
          min={0}
          max={120}
          inputMode="numeric"
          placeholder="العمر من"
          value={minAgeFilter}
          onChange={(event) => setMinAgeFilter(event.target.value)}
          style={{ width: 100 }}
        />
        <input
          type="number"
          min={0}
          max={120}
          inputMode="numeric"
          placeholder="العمر إلى"
          value={maxAgeFilter}
          onChange={(event) => setMaxAgeFilter(event.target.value)}
          style={{ width: 100 }}
        />
        <button type="button" className="btn btn-o" onClick={() => { setQ(""); setG(""); setQuranLevelFilter(""); setSchoolLevelFilter(""); setSexFilter(""); setMotherStatusFilter(""); setMinAgeFilter(""); setMaxAgeFilter(""); }}>مسح الفلاتر</button>
        {isAdmin && <Link className="btn btn-o" to="/settings">⚙️ إدارة المستويات والمواد</Link>}
      </div>

      {!validAges && <div className="alert aw" role="alert">نطاق العمر غير صالح (من 0 إلى 120، ومن أصغر أو يساوي إلى).</div>}
      {error && !open && <div className="alert aw" role="alert">{error}</div>}
      <QueryFeedback loading={referencesLoading} error={referencesError} onRetry={reloadReferences} />

      <DataTable headers={["رقم التسجيل", "الاسم", "الجنس", "المستوى القرآني", "المستوى الدراسي", "الفوج", "ولي الأمر", "الهاتف", "الأجزاء", "الحالة", "إجراءات"]}>
        {students.length ? students.map((student) => (
          <tr key={student.id}>
            <td><span className="b bb">{student.code}</span></td>
            <td>
              <div className="entity-name-cell">
                <Link to={`/students/${student.id}`} className="student-name-link">
                  {student.firstName} {student.lastName}
                </Link>
              </div>
            </td>
            <td>{student.sex || "—"}</td>
            <td><span className="b bt">{student.level || "—"}</span></td>
            <td><span className="b bo">{student.schoolLevel || "—"}</span></td>
            <td>{student.group?.name || "—"}</td>
            <td>{student.guardian || "—"}</td>
            <td>{student.phone || "—"}</td>
            <td><strong>{student.memorizedJuz}</strong></td>
            <td><span className={`b ${student.status === "active" ? "bg" : "br"}`}>{STUDENT_STATUS_LABELS[student.status]}</span></td>
            <td><div className="table-actions">
              <button className="btn btn-o btn-sm" title="فتح ملف الطالب" onClick={() => nav(`/students/${student.id}`)}>👁️</button>
              <button className="btn btn-o btn-sm" title="معاينة بطاقة الطالب" disabled={cardsLoading} onClick={() => void openStudentCard(student.id)}>🪪</button>
              {canWrite && <button className="btn btn-o btn-sm" disabled={saving || referencesLoading || !!referencesError || !references} onClick={() => openEdit(student)}>✏️</button>}
              {canWrite && <button className="btn btn-o btn-sm" disabled={saving} onClick={() => void toggleStatus(student)}>🔄</button>}
              {isAdmin && <button className="btn btn-r btn-sm" disabled={saving} onClick={() => void remove(student.id)}>🗑️</button>}
            </div></td>
          </tr>
        )) : validAges && !pagination.loading && !pagination.error ? <tr><td colSpan={11} className="empty-table-cell">لا يوجد طلاب مطابقون.</td></tr> : null}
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
        title={edit ? "✏️ تعديل بيانات الطالب" : "📚 تسجيل طالب جديد"}
        wide
        footer={<>
          <button className="btn btn-o" disabled={saving} onClick={() => setOpen(false)}>إلغاء</button>
          <button className="btn btn-p" disabled={saving || referencesLoading || !!referencesError || !references} onClick={() => void save()}>{saving ? "جارٍ الحفظ..." : edit ? "💾 حفظ" : "✅ تسجيل"}</button>
        </>}
      >
        <div className="student-form-tabs">
          {tabs.map((item) => (
            <button key={item.key} type="button" onClick={() => setTab(item.key)} className={`btn btn-sm ${tab === item.key ? "btn-g" : "btn-o"}`}>
              {item.label}
            </button>
          ))}
        </div>

        {error && <div className="alert aw" role="alert">⚠️ {error}</div>}

        {tab === "basic" && (
          <div className="fg">
            <div className="fgg"><label>الاسم الأول *</label><input maxLength={100} value={form.firstName} onChange={(e) => field("firstName", e.target.value)} /></div>
            <div className="fgg"><label>اللقب *</label><input maxLength={100} value={form.lastName} onChange={(e) => field("lastName", e.target.value)} /></div>
            <div className="fgg"><label>تاريخ الميلاد</label><input type="date" max={localDate()} value={form.dob} onChange={(e) => field("dob", e.target.value)} /></div>
            <div className="fgg"><label>مكان الميلاد</label><input value={form.birthPlace} onChange={(e) => field("birthPlace", e.target.value)} /></div>
            <div className="fgg"><label>الجنس</label><select value={form.sex} onChange={(e) => field("sex", e.target.value)}><option>ذكر</option><option>أنثى</option></select></div>
            <div className="fgg"><label>المستوى القرآني *</label><select value={form.quranLevelId} onChange={(e) => field("quranLevelId", e.target.value)}><option value="">— اختر —</option>{quranLevels.filter(level => level.isActive || level.id === form.quranLevelId).map((level) => <option key={level.id} value={level.id}>{level.name}{!level.isActive ? " (مؤرشف)" : ""}</option>)}</select></div>
            <div className="fgg"><label>المستوى الدراسي الحالي</label><select value={form.schoolLevelId} onChange={(e) => { field("schoolLevelId", e.target.value); if (!academic.schoolLevelId) setAcademic({ ...academic, schoolLevelId: e.target.value }); }}><option value="">— اختر —</option>{schoolLevels.filter(level => level.isActive || level.id === form.schoolLevelId).map((level) => <option key={level.id} value={level.id}>{level.name}{!level.isActive ? " (مؤرشف)" : ""}</option>)}</select></div>
            <div className="fgg"><label>الفوج</label><select value={form.groupId} onChange={(e) => field("groupId", e.target.value)}><option value="" disabled={!!edit?.groupId}>{edit?.groupId ? "لا يمكن إزالة الفوج من هذا النموذج" : "بدون فوج"}</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></div>
            <div className="fgg"><label>ولي الأمر</label><input value={form.guardian} onChange={(e) => field("guardian", e.target.value)} /></div>
            <div className="fgg"><label>الهاتف</label><input type="tel" value={form.phone} onChange={(e) => field("phone", e.target.value)} /></div>
            <div className="fgg full"><label>العنوان</label><input value={form.address} onChange={(e) => field("address", e.target.value)} /></div>
            <div className="fgg full profile-form-field">
              <label>الصورة الشخصية</label>
              <div className="profile-form-row">
                <div className="profile-form-actions">
                  {open && <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={(event) => setProfileImageFile(event.target.files?.[0] || null)}
                  />}
                  {edit && (
                    <button
                      type="button"
                      className="btn btn-o btn-sm"
                      disabled={saving}
                      onClick={() => { setOpen(false); nav(`/students/${edit.id}`); }}
                    >
                      إدارة الصورة من ملف الطالب
                    </button>
                  )}
                  <small>اختياري · JPG/PNG/WEBP/GIF · حتى 10 MB · تُعرض الصورة الحالية عند فتح ملف الطالب</small>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "academic" && (
          edit ? (
            <div className="academic-edit-existing">
              <div className="alert ai">تُدار السنوات الدراسية والنتائج من ملف الطالب حتى لا تختلط عملية تعديل بياناته الأساسية مع سجل تاريخي متعدد السنوات.</div>
              <button className="btn btn-p" onClick={() => { setOpen(false); nav(`/students/${edit.id}`); }}>فتح الملف وإدارة النتائج</button>
            </div>
          ) : (
            <>
              <label className="academic-enable-toggle">
                <input type="checkbox" checked={includeAcademicRecord} onChange={(event) => setIncludeAcademicRecord(event.target.checked)} />
                <span>إضافة سنة دراسية ونتائج الفصول الآن</span>
              </label>
              {includeAcademicRecord
                ? <AcademicRecordEditor value={academic} onChange={setAcademic} schoolLevels={activeSchoolLevels} subjects={activeSubjects} />
                : <div className="card empty-state">يمكن تسجيل الطالب أولاً وإضافة النتائج لاحقاً من ملفه.</div>}
            </>
          )
        )}

        {tab === "family" && (
          <div className="fg">
            <div className="fgg"><label>مهنة الأب</label><input value={form.fatherJob} onChange={(e) => field("fatherJob", e.target.value)} /></div>
            <div className="fgg"><label>اسم ولقب الأم</label><input value={form.motherName} onChange={(e) => field("motherName", e.target.value)} /></div>
            <div className="fgg"><label>مهنة الأم</label><input value={form.motherJob} onChange={(e) => field("motherJob", e.target.value)} /></div>
            <div className="fgg"><label>حالة الأم</label><select value={form.motherStatus} onChange={(e) => field("motherStatus", e.target.value)}><option value="">— اختر —</option><option>متزوجة</option><option>مطلقة</option><option>أرملة</option><option>متوفية</option></select></div>
            <div className="fgg"><label>عدد الإخوة المتمدرسين</label><input type="number" min="0" step="1" value={form.siblingsCount} onChange={(e) => field("siblingsCount", Number(e.target.value))} /></div>
            <div className="fgg"><label>منظم لفضاء الأولياء؟</label><select value={form.parentSpaceRegistered ? "yes" : "no"} onChange={(e) => field("parentSpaceRegistered", e.target.value === "yes")}><option value="no">لا</option><option value="yes">نعم</option></select></div>
          </div>
        )}

        {tab === "other" && (
          <div className="fg">
            <div className="fgg full"><label>الحالة الصحية</label><textarea value={form.healthStatus} onChange={(e) => field("healthStatus", e.target.value)} /></div>
          </div>
        )}
      </Modal>

      <Modal
        open={cardsOpen}
        onClose={() => setCardsOpen(false)}
        title={cardItems.length === 1 ? "🪪 بطاقة الطالب" : `🪪 بطاقات الطلاب (${cardItems.length})`}
        wide
        footer={<>
          <button className="btn btn-o" onClick={() => setCardsOpen(false)}>إغلاق</button>
          <button className="btn btn-p" disabled={cardsLoading || cardsPrinting || !cardItems.length} onClick={() => void printStudentCards()}>{cardsPrinting ? "جارٍ تجهيز الصور..." : "🖨️ طباعة"}</button>
        </>}
      >
        {cardsLoading && <div className="card empty-state">جاري تجهيز البطاقات...</div>}
        {cardsNotice && <div className="alert aw">⚠️ {cardsNotice}</div>}
        {!cardsLoading && cardBranding && cardItems.length > 0 && (
          <div className="student-card-image-mode">
            <span>{showCardProfileImage ? "🖼️ ستظهر صورة الطالب في بطاقات هذه المؤسسة" : "🪪 ستُعرض البطاقات بدون صورة الطالب"}</span>
            {isAdmin ? (
              <label className="student-card-photo-toggle">
                <input
                  type="checkbox"
                  checked={showCardProfileImage}
                  disabled={cardPreferenceSaving}
                  onChange={(event) => void setTenantCardPhotoPreference(event.target.checked)}
                />
                <span>{cardPreferenceSaving ? "جارٍ الحفظ..." : "إظهار الصورة"}</span>
              </label>
            ) : (
              <small>يحدد مدير المؤسسة هذا الخيار.</small>
            )}
          </div>
        )}
        {!cardsLoading && cardBranding && cardItems.length > 0 && (
          <div className="student-card-preview-area">
            {cardPages.map((page, pageIndex) => (
              <section className="student-card-preview-page" key={`card-preview-page-${pageIndex + 1}`}>
                {page.map((student) => <StudentCard key={student.id} branding={cardBranding} student={student} showProfileImage={showCardProfileImage} />)}
              </section>
            ))}
          </div>
        )}
        {!cardsLoading && !cardItems.length && !cardsNotice && <div className="card empty-state">لا توجد بطاقات مطابقة للفلاتر الحالية.</div>}
      </Modal>

      {cardsOpen && !cardsLoading && cardBranding && cardItems.length > 0 && (
        <div className="student-card-print-document" aria-hidden="true">
          {cardPages.map((page, pageIndex) => (
            <section className="student-card-print-page" key={`card-print-page-${pageIndex + 1}`}>
              {page.map((student) => <StudentCard key={student.id} branding={cardBranding} student={student} showProfileImage={showCardProfileImage} />)}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
