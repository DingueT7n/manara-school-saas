import { useMemo, useState } from "react";
import { useExclusiveAction } from "../../../shared/hooks/useExclusiveAction";
import { useScopedDraft } from "../../../shared/hooks/useScopedDraft";
import { canEditLoadedData } from "../../../shared/hooks/scopedDraft";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { buildScorePayload, type ScoreDraft } from "../scoreDraft";
import { useApi } from "../../../shared/hooks/useApi";
import { useToast } from "../../../shared/hooks/useToast";
import { useAuth } from "../../../shared/session/useAuth";
import api from "../../../shared/api/api";
import { ExamLookup, ExamScore, StudentLookup } from "../../../shared/contracts/index";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";


function gradeLabel(score: number, max: number) {
  const percent = max > 0 ? (score / max) * 100 : 0;
  if (percent >= 90) return "🏆 ممتاز";
  if (percent >= 75) return "✅ جيد جداً";
  if (percent >= 60) return "👍 جيد";
  if (percent >= 50) return "⚠️ مقبول";
  return "❌ ضعيف";
}

function gradeClass(score: number, max: number) {
  const percent = max > 0 ? (score / max) * 100 : 0;
  if (percent >= 75) return "bg";
  if (percent >= 50) return "bo";
  return "br";
}

export default function ExamScores() {
  const { canWrite } = useAuth();
  const examsQuery = useApi<ExamLookup[]>("/lookups/exams?limit=200", { staleTimeMs: 60_000 });
  const [examId, setExamId] = useState("");
  const exams = examsQuery.data;
  const action = useExclusiveAction();
  const [error, setError] = useState("");
  const { toast, msg, visible } = useToast();

  const exam = exams?.find((item) => item.id === examId);
  const studentsUrl = exam
    ? `/lookups/students?groupId=${encodeURIComponent(exam.groupId)}&limit=500`
    : null;
  const scoresUrl = exam ? `/exams/${exam.id}/scores` : null;
  const studentsQuery = useApi<StudentLookup[]>(studentsUrl, { staleTimeMs: 0 });
  const scoresQuery = useApi<ExamScore[]>(scoresUrl, { staleTimeMs: 0 });
  const students = studentsQuery.data || [];
  const initial = useMemo(() => Object.fromEntries((scoresQuery.data || []).map(score => [score.studentId, { score: String(score.score), notes: score.notes || "" }])), [scoresQuery.data]);
  const draft = useScopedDraft<Record<string, ScoreDraft>, ExamScore[] | null>(examId, scoresQuery.data, initial);
  const { value: scores, update: setScores } = draft;
  const ready = Boolean(exam && canEditLoadedData(examsQuery, studentsQuery, scoresQuery));
  const rosterIds = new Set(students.map(student => student.id));
  // The backend replaces ALL scores. Never drop saved rows hidden by the active roster.
  const hiddenScores = (scoresQuery.data || []).filter(score => !rosterIds.has(score.studentId));
  const editable = canWrite && ready && !hiddenScores.length && students.length < 500 && !action.busy;
  const changeExam = (id: string) => {
    if (action.busy || (draft.dirty && !window.confirm("لديك نقاط غير محفوظة. هل تريد تجاهلها؟"))) return;
    draft.reset(); setError(""); setExamId(id);
  };
  const retry = async () => {
    if (action.busy || (draft.dirty && !window.confirm("إعادة التحميل ستلغي النقاط غير المحفوظة. هل تريد المتابعة؟"))) return;
    draft.reset(); setError("");
    await Promise.all([examsQuery.refetch(), studentsQuery.refetch(), scoresQuery.refetch()]);
  };
  const updateScore = (studentId: string, score: string) => {
    if (!editable) return;
    setScores(previous => ({ ...previous, [studentId]: { score, notes: previous[studentId]?.notes || "" } }));
  };
  const updateNotes = (studentId: string, notes: string) => {
    if (!editable) return;
    setScores(previous => ({ ...previous, [studentId]: { score: previous[studentId]?.score || "", notes } }));
  };
  const save = () => action.run(async () => {
    if (!exam || !editable || !draft.dirty) return;
    const result = buildScorePayload(scores, rosterIds, scoresQuery.data || [], exam.maxScore);
    if (!result.ok) { setError(result.error); return; }
    if (result.removedCount && !window.confirm(`سيتم حذف ${result.removedCount} نقطة محفوظة. هل تريد المتابعة؟`)) return;
    try {
      await api.post(`/exams/${exam.id}/scores`, { scores: result.scores });
      draft.reset();
      setError("");
      await scoresQuery.refetch();
      toast("✅ تم حفظ النقاط بنجاح");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر حفظ النقاط"));
    }
  });

  const values = useMemo(() => Object.entries(ready ? scores : {})
    .filter(([, value]) => value.score.trim() !== "" && Number.isFinite(Number(value.score)) && Number(value.score) >= 0 && Number(value.score) <= (exam?.maxScore ?? 0))
    .map(([studentId, value]) => ({ studentId, score: Number(value.score) })), [scores, ready, exam?.maxScore]);

  const average = values.length ? (values.reduce((sum, item) => sum + item.score, 0) / values.length).toFixed(2) : "—";
  const maximum = values.length ? Math.max(...values.map((item) => item.score)) : null;
  const minimum = values.length ? Math.min(...values.map((item) => item.score)) : null;
  const passing = exam ? values.filter((item) => item.score / exam.maxScore >= 0.5).length : 0;
  const passPercent = values.length ? Math.round((passing / values.length) * 100) : null;
 const studentsById = useMemo(
 () => new Map(students.map((student) => [student.id, student])),
   [students],
);
const ranked = useMemo(() => [...values]
    .sort((a, b) => b.score - a.score)
    .map((item, index) => ({ ...item, student: studentsById.get(item.studentId), rank: index + 1 })),
     [studentsById, values]);

  return (
    <div className="page act">
      <div className={`notif${visible ? " show" : ""}`}>{msg}</div>
      {error && <div className="alert aw" role="alert">⚠️ {error}</div>}
      <QueryFeedback loading={examsQuery.loading || studentsQuery.loading || scoresQuery.loading} error={examsQuery.error || studentsQuery.error || scoresQuery.error} onRetry={retry} />
      {ready && hiddenScores.length > 0 && <div className="alert aw" role="alert">توجد نقاط محفوظة لطلاب خارج القائمة الحالية. تم تعطيل الحفظ لحماية هذه النقاط. راجع إدارة المؤسسة.</div>}
      {ready && students.length >= 500 && <div className="alert aw" role="alert">قد تكون قائمة الطلاب غير كاملة (الحد 500). تم تعطيل حفظ النقاط لحماية السجل.</div>}
      {draft.dirty && <div className="workflow-draft" role="status">توجد نقاط غير محفوظة. <button className="btn btn-o btn-sm" disabled={action.busy} onClick={() => { if (window.confirm("هل تريد تجاهل التغييرات؟")) { draft.reset(); setError(""); } }}>تجاهل التغييرات</button></div>}

      <div className="bg-row">
        <select aria-label="الامتحان" disabled={action.busy || examsQuery.loading} value={examId} onChange={(e) => changeExam(e.target.value)} style={{ minWidth: 260 }}>
          <option value="">اختر الامتحان</option>
          {exams?.map((item) => <option key={item.id} value={item.id}>{item.title} — {item.examDate || ""}</option>)}
        </select>
        {canWrite && <button className="btn btn-p" disabled={!editable || !draft.dirty} onClick={() => void save()}>{action.busy ? "جارٍ الحفظ..." : "💾 حفظ النقاط"}</button>}
        <button className="btn btn-o" disabled={!ready || action.busy || draft.dirty} onClick={() => exam && window.print()}>🖨️ طباعة</button>
      </div>

      {exam && (
        <div style={{ marginBottom: 14, background: "linear-gradient(135deg,var(--gd),var(--g))", color: "#fff", borderRadius: 11, padding: "14px 18px" }}>
          <strong>{exam.title}</strong> — العلامة القصوى: {exam.maxScore} — الفوج: {exam.groupName}
        </div>
      )}

      <div className="tc">
        <div>
          <div className="stitle">📝 إدخال النقاط</div>
          {ready && students.length ? (
            <div className="card" style={{ padding: 0 }}><div className="tw"><table><thead><tr><th>الطالب</th><th>النقطة / {exam?.maxScore || 20}</th><th>ملاحظة</th></tr></thead><tbody>{students.map((student) => <tr key={student.id}><td><strong>{student.fullName}</strong></td><td><input aria-label={`نقطة ${student.fullName}`} disabled={!editable} type="number" min="0" max={exam?.maxScore} step="0.5" value={scores[student.id]?.score ?? ""} onChange={(e) => updateScore(student.id, e.target.value)} style={{ width: 70 }} /></td><td><input aria-label={`ملاحظة ${student.fullName}`} disabled={!editable} value={scores[student.id]?.notes || ""} onChange={(e) => updateNotes(student.id, e.target.value)} placeholder="ملاحظة..." style={{ width: "100%" }} /></td></tr>)}</tbody></table></div></div>
          ) : <div className="card" style={{ textAlign: "center", color: "var(--muted)", padding: 28 }}>{examId ? ready ? "لا يوجد طلاب" : "قائمة النقاط غير جاهزة بعد." : "اختر الامتحان أولاً"}</div>}
        </div>

        <div>
          <div className="stitle">📊 إحصائيات</div>
          <div className="card">
            {values.length ? (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, textAlign: "center" }}>
                <div><strong>{average}</strong><div>المعدل العام</div></div>
                <div><strong>{passPercent}%</strong><div>نسبة النجاح</div></div>
                <div><strong>{maximum}</strong><div>أعلى نقطة</div></div>
                <div><strong>{minimum}</strong><div>أدنى نقطة</div></div>
              </div>
            ) : <div style={{ textAlign: "center", color: "var(--muted)" }}>لم تُدخل نقاط بعد</div>}
          </div>

          {ranked.length > 0 && exam && (
            <><div className="stitle">🏆 الترتيب</div><div className="card" style={{ padding: 0 }}><div className="tw"><table><thead><tr><th>#</th><th>الطالب</th><th>النقطة</th><th>التقدير</th></tr></thead><tbody>{ranked.map((item) => <tr key={item.studentId}><td>{item.rank}</td><td>{item.student?.fullName || (scoresQuery.data || []).find(score => score.studentId === item.studentId)?.studentFirstName || "طالب سابق"}</td><td>{item.score}/{exam.maxScore}</td><td><span className={`b ${gradeClass(item.score, exam.maxScore)}`}>{gradeLabel(item.score, exam.maxScore)}</span></td></tr>)}</tbody></table></div></div></>
          )}
        </div>
      </div>
    </div>
  );
}