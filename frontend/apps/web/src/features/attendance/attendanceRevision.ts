import type { AttendanceRecord } from "../../shared/contracts/index";

/** Only the affected records are compared; unrelated students do not block a save. */
export function attendanceRevision(records: readonly AttendanceRecord[], studentIds: readonly string[]): string {
  const ids = new Set(studentIds);
  return JSON.stringify(records.filter(row => ids.has(row.studentId)).map(row => [
    row.studentId, row.id, row.revision, row.status, row.lastModifiedUtc, row.createdAtUtc,
    row.hifzSurah, row.hifzFrom, row.hifzTo, row.hifzNotes,
    row.quranProgress.map(item => [item.id, item.activityType, item.targetType, item.outcome,
      item.surahNumber, item.endSurahNumber, item.fromAyah, item.toAyah, item.hizbNumber,
      item.matnName, item.fromVerse, item.toVerse, item.notes]),
  ]).sort((a,b) => String(a[0]).localeCompare(String(b[0]))));
}
