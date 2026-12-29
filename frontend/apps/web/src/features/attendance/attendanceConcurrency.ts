/** Guard all submitted rows. Only a legacy snapshot with no real revision can
 * omit guards; a mixed new/legacy or malformed response fails closed. */
export function withAttendanceRevisions<T extends { studentId: string }>(records: readonly T[], revisions: ReadonlyMap<string, string | undefined>): (T & { expectedRevision?: string })[] {
  const values = records.map(row => revisions.get(row.studentId));
  const isHash = (value: string | undefined) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  if (values.some(value => value !== undefined && value !== "missing" && !isHash(value))) throw new Error("إصدار بيانات الحضور غير صالح. أعد تحميل البيانات.");
  if (values.some(value => value === undefined)) {
    if (values.some(isHash)) throw new Error("إصدارات الحضور غير مكتملة. أعد تحميل البيانات.");
    return records.map(row => ({ ...row }));
  }
  return records.map(row => ({ ...row, expectedRevision: revisions.get(row.studentId) }));
}
