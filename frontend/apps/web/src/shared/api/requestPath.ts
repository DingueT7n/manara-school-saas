/** Authenticated clients accept API-relative routes only, never capability URLs. */
export function canReplayAfterRefresh(method: string | undefined): boolean {
  return ["get", "head", "options"].includes((method ?? "get").toLowerCase());
}
export function isRelativeApiPath(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//")
    && !value.includes("\\") && !/[\u0000-\u001f\u007f]/.test(value);
}
