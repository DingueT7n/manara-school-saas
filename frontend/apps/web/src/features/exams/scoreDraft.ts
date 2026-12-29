export type ScoreDraft = { score: string; notes: string };
type ScorePayload = { studentId: string; score: number; notes: string | null };
type BuildResult = { ok: true; scores: ScorePayload[]; removedCount: number } | { ok: false; error: string };

/** Server replaces the complete score set, not just the changed rows. */
export function buildScorePayload(draft: Record<string, ScoreDraft>, roster: ReadonlySet<string>, saved: readonly { studentId: string }[], max: number): BuildResult {
  if (saved.some(row => !roster.has(row.studentId))) return { ok: false, error: "توجد نقاط محفوظة خارج قائمة الطلاب الحالية." };
  const scores: ScorePayload[] = [];
  for (const [studentId, value] of Object.entries(draft)) {
    if (!roster.has(studentId)) return { ok: false, error: "قائمة الطلاب تغيرت. أعد تحميل البيانات." };
    if (!value.score.trim()) {
      if (value.notes.trim()) return { ok: false, error: "أدخل نقطة للطالب الذي كتبت له ملاحظة أو احذف الملاحظة." };
      continue;
    }
    const score = Number(value.score);
    if (!Number.isFinite(max) || max <= 0 || !Number.isFinite(score) || score < 0 || score > max) return { ok: false, error: `يجب أن تكون كل النقاط بين 0 و ${max}.` };
    scores.push({ studentId, score, notes: value.notes.trim() ? value.notes : null });
  }
  const submitted = new Set(scores.map(row => row.studentId));
  return { ok: true, scores, removedCount: saved.filter(row => !submitted.has(row.studentId)).length };
}
