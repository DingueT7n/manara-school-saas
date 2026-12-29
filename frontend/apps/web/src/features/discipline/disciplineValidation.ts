export function validDisciplinePeriod(from: string, to: string): boolean {
  return !from || !to || from <= to;
}
export function disciplineTextValid(form: { punishment: string; method: string; reason: string; notes: string }): boolean {
  return form.punishment.trim().length <= 500 && form.method.trim().length <= 200 && form.reason.trim().length <= 1000 && form.notes.trim().length <= 2000;
}
