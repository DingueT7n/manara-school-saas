export interface LocalNavigationState {
  from?: {
    pathname?: string;
    search?: string;
  };
}

export function safeLocalPath(value: string | null | undefined, fallback = "/dashboard"): string {
  const candidate = value?.trim();
  if (!candidate) return fallback;

  if (!candidate.startsWith("/") || candidate.startsWith("//") || candidate.includes("\\")) {
    return fallback;
  }

  try {
    const parsed = new URL(candidate, window.location.origin);
    if (parsed.origin !== window.location.origin) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function safeDestinationFromState(
  state: LocalNavigationState | null | undefined,
  fallback = "/dashboard",
): string {
  const pathname = state?.from?.pathname;
  const search = state?.from?.search || "";
  const combined = `${pathname || ""}${search.startsWith("?") || !search ? search : ""}`;
  return safeLocalPath(combined, fallback);
}
