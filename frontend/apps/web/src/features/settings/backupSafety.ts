export type RestoreMode = "replace" | "merge";
export type RestoreApproval = { file: File; mode: RestoreMode };

/** A preview authorizes only the selected immutable File instance and mode. */
export function canRestore(approval: RestoreApproval | null, file: File | null, mode: RestoreMode): boolean {
  return Boolean(file && approval && approval.file === file && approval.mode === mode);
}
export function validateBackupFile(file: Pick<File, "name" | "size">): string | null {
  if (!file.name.toLowerCase().endsWith(".json")) return "ملف الاستعادة ليس بصيغة JSON.";
  if (file.size <= 0) return "ملف الاستعادة فارغ.";
  if (file.size > 25 * 1024 * 1024) return "حجم ملف الاستعادة يجب ألا يتجاوز 25 ميغابايت.";
  return null;
}
