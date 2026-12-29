/** Validation of numbers before serializing JSON (NaN/Infinity would become null). */
export function wholeNumber(value: number, min = 0, max = Number.MAX_SAFE_INTEGER): boolean {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}
export function nonNegativeAmount(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value < 1e16;
}
export function validOptionalAgeRange(min: string, max: string): boolean {
  return (!min || wholeNumber(Number(min), 0, 120)) &&
    (!max || wholeNumber(Number(max), 0, 120)) && (!min || !max || Number(min) <= Number(max));
}
export function keepSelectedOption<T extends { id: string }>(options: readonly T[], selected: T | null): readonly T[] {
  return selected && !options.some(item => item.id === selected.id) ? [selected, ...options] : options;
}
