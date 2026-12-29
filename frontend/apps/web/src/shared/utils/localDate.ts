/** A calendar date, not a UTC instant. */
export function localDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function validDateRange(from: string, to: string, today: string): boolean {
  return Boolean(from && to && from <= to && to <= today);
}
