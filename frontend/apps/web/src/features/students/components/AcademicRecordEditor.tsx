import type {
  SaveStudentAcademicRecord,
  SchoolSubject,
  StudentAcademicRecord,
  StudentLevelDefinition,
} from "../../../shared/contracts/index";

type AcademicLevelOption = Pick<StudentLevelDefinition, "id" | "name" | "isActive">;
type AcademicSubjectOption = Pick<SchoolSubject, "id" | "name" | "isActive">;

export interface AcademicSubjectDraft {
  subjectId: string;
  term1: string;
  term2: string;
  term3: string;
  maxScore: string;
  coefficient: string;
  notes: string;
}

export interface AcademicRecordDraft {
  schoolLevelId: string;
  academicYear: string;
  isCurrent: boolean;
  notes: string;
  subjects: AcademicSubjectDraft[];
}

export function createAcademicRecordDraft(
  subjects: AcademicSubjectOption[],
  record?: StudentAcademicRecord | null,
  fallbackSchoolLevelId = "",
): AcademicRecordDraft {
  const grades = new Map(
    (record?.grades || []).map((grade) => [`${grade.subjectId}:${grade.termNumber}`, grade]),
  );

  return {
    schoolLevelId: record?.schoolLevelId || fallbackSchoolLevelId,
    academicYear: record?.academicYear || "",
    isCurrent: record?.isCurrent ?? true,
    notes: record?.notes || "",
    subjects: subjects.map((subject) => {
      const first = grades.get(`${subject.id}:1`);
      const second = grades.get(`${subject.id}:2`);
      const third = grades.get(`${subject.id}:3`);
      const sample = first || second || third;
      return {
        subjectId: subject.id,
        term1: first ? String(first.score) : "",
        term2: second ? String(second.score) : "",
        term3: third ? String(third.score) : "",
        maxScore: String(sample?.maxScore ?? 20),
        coefficient: String(sample?.coefficient ?? 1),
        notes: sample?.notes || "",
      };
    }),
  };
}

export function toAcademicRecordPayload(draft: AcademicRecordDraft): SaveStudentAcademicRecord {
  const grades = draft.subjects.flatMap((subject) => {
    const maxScore = Number(subject.maxScore || 20);
    const coefficient = Number(subject.coefficient || 1);
    return [subject.term1, subject.term2, subject.term3].flatMap((raw, index) => {
      if (!raw.trim()) return [];
      return [{
        subjectId: subject.subjectId,
        termNumber: index + 1,
        score: Number(raw),
        maxScore,
        coefficient,
        notes: subject.notes.trim() || null,
      }];
    });
  });

  return {
    schoolLevelId: draft.schoolLevelId,
    academicYear: draft.academicYear.trim(),
    isCurrent: draft.isCurrent,
    notes: draft.notes.trim() || null,
    grades,
  };
}

export function validateAcademicRecordDraft(draft: AcademicRecordDraft): string | null {
  if (!draft.schoolLevelId) return "اختر المستوى الدراسي.";
  if (!draft.academicYear.trim()) return "أدخل السنة الدراسية، مثال: 2025/2026.";

  for (const subject of draft.subjects) {
    const maxScore = Number(subject.maxScore || 20);
    const coefficient = Number(subject.coefficient || 1);
    if (!Number.isFinite(maxScore) || maxScore <= 0) return "العلامة القصوى يجب أن تكون أكبر من صفر.";
    if (!Number.isFinite(coefficient) || coefficient <= 0) return "معامل المادة يجب أن يكون أكبر من صفر.";
    for (const raw of [subject.term1, subject.term2, subject.term3]) {
      if (!raw.trim()) continue;
      const score = Number(raw);
      if (!Number.isFinite(score) || score < 0 || score > maxScore) {
        return `كل العلامات يجب أن تكون بين 0 و ${maxScore}.`;
      }
    }
  }

  return null;
}

interface Props {
  value: AcademicRecordDraft;
  onChange: (value: AcademicRecordDraft) => void;
  schoolLevels: AcademicLevelOption[];
  subjects: AcademicSubjectOption[];
  disabled?: boolean;
}

export function AcademicRecordEditor({ value, onChange, schoolLevels, subjects, disabled }: Props) {
  const updateSubject = (subjectId: string, patch: Partial<AcademicSubjectDraft>) => {
    const exists = value.subjects.some((item) => item.subjectId === subjectId);
    const empty: AcademicSubjectDraft = {
      subjectId,
      term1: "",
      term2: "",
      term3: "",
      maxScore: "20",
      coefficient: "1",
      notes: "",
    };
    onChange({
      ...value,
      subjects: exists
        ? value.subjects.map((item) => item.subjectId === subjectId ? { ...item, ...patch } : item)
        : [...value.subjects, { ...empty, ...patch }],
    });
  };

  const visibleSchoolLevels = schoolLevels.filter((level) =>
    level.isActive || level.id === value.schoolLevelId);
  const visibleSubjects = subjects.filter((subject) => {
    if (subject.isActive) return true;
    const row = value.subjects.find((item) => item.subjectId === subject.id);
    return Boolean(row && [row.term1, row.term2, row.term3].some((score) => score.trim()));
  });

  return (
    <div className="academic-editor">
      <div className="alert ai">
        ℹ️ أدخل نتائج سنة واحدة. اترك علامة الفصل فارغة إذا لم تكن متوفرة؛ التحليل يحسب المعدل العام، أفضل 3 مواد وأضعف 3 مواد تلقائياً.
      </div>
      <div className="fg">
        <div className="fgg">
          <label>المستوى الدراسي *</label>
          <select value={value.schoolLevelId} disabled={disabled} onChange={(event) => onChange({ ...value, schoolLevelId: event.target.value })}>
            <option value="">— اختر المستوى —</option>
            {visibleSchoolLevels.map((level) => <option key={level.id} value={level.id}>{level.name}{level.isActive ? "" : " (مؤرشف)"}</option>)}
          </select>
        </div>
        <div className="fgg">
          <label>السنة الدراسية *</label>
          <input value={value.academicYear} disabled={disabled} placeholder="2025/2026" onChange={(event) => onChange({ ...value, academicYear: event.target.value })} />
        </div>
        <div className="fgg">
          <label>السنة الحالية؟</label>
          <select value={value.isCurrent ? "yes" : "no"} disabled={disabled} onChange={(event) => onChange({ ...value, isCurrent: event.target.value === "yes" })}>
            <option value="yes">نعم</option>
            <option value="no">لا، سنة سابقة</option>
          </select>
        </div>
        <div className="fgg full">
          <label>ملاحظات عامة</label>
          <input value={value.notes} disabled={disabled} placeholder="مثال: يحتاج دعماً إضافياً في الرياضيات" onChange={(event) => onChange({ ...value, notes: event.target.value })} />
        </div>
      </div>

      <div className="academic-grade-table tw">
        <table>
          <thead><tr><th>المادة</th><th>الفصل 1</th><th>الفصل 2</th><th>الفصل 3</th><th>من</th><th>المعامل</th><th>ملاحظة</th></tr></thead>
          <tbody>
            {visibleSubjects.map((subject) => {
              const row = value.subjects.find((item) => item.subjectId === subject.id) || {
                subjectId: subject.id, term1: "", term2: "", term3: "", maxScore: "20", coefficient: "1", notes: "",
              };
              return (
                <tr key={subject.id}>
                  <td><strong>{subject.name}</strong>{!subject.isActive && <small className="archived-reference-label">مؤرشف</small>}</td>
                  {(["term1", "term2", "term3"] as const).map((term) => (
                    <td key={term}><input type="number" min="0" step="0.25" disabled={disabled} value={row[term]} onChange={(event) => updateSubject(subject.id, { [term]: event.target.value })} /></td>
                  ))}
                  <td><input type="number" min="1" step="1" disabled={disabled} value={row.maxScore} onChange={(event) => updateSubject(subject.id, { maxScore: event.target.value })} /></td>
                  <td><input type="number" min="0.1" step="0.1" disabled={disabled} value={row.coefficient} onChange={(event) => updateSubject(subject.id, { coefficient: event.target.value })} /></td>
                  <td><input disabled={disabled} value={row.notes} placeholder="اختياري" onChange={(event) => updateSubject(subject.id, { notes: event.target.value })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!visibleSubjects.length && <div className="alert aw">⚠️ لا توجد مواد دراسية. أضف المواد من صفحة الإعدادات أولاً.</div>}
    </div>
  );
}