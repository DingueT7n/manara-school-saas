export type SignedMedia = { url: string; expiresAt: number };
export const RENEW_BEFORE_MS = 15_000;
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function looksLikeProtectedFile(value: string, base: string): boolean {
  try { return /^\/api\/(?:v1\/)?(?:t\/[^/]+\/)?(?:v1\/)?files(?:\/|$)/i.test(new URL(value, base).pathname); }
  catch { return false; }
}
export function protectedFileId(value: string, base: string, tenant?: string): string | null {
  try {
    const url = new URL(value, base);
    if (url.origin !== new URL(base).origin || url.username || url.password || url.search || url.hash) return null;
    const match = /^\/api\/(?:v1\/)?(?:t\/([^/]+)\/)?(?:v1\/)?files\/([^/]+)\/?$/i.exec(url.pathname);
    if (!match || (match[1] && tenant && decodeURIComponent(match[1]) !== tenant)) return null;
    return validFileId(match[2]);
  } catch { return null; }
}
export function validFileId(id: string | null | undefined): string | null {
  return id && GUID.test(id) ? id.toLowerCase() : null;
}
export function parseSignedMedia(url: unknown, expiry: unknown, now = Date.now()): SignedMedia | null {
  if (typeof url !== "string" || typeof expiry !== "string") return null;
  try {
    const parsed = new URL(url);
    const expiresAt = Date.parse(expiry);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash ||
        !Number.isFinite(expiresAt) || expiresAt <= now + 1_000) return null;
    return { url, expiresAt };
  } catch { return null; }
}
export function mayUseLegacy(status: number | undefined): boolean {
  // No bypass for explicit authorization, missing-resource or throttle responses.
  return status === undefined || status === 408 || status === 500 || status === 502 || status === 503 || status === 504;
}
export function isSigningDisabled(status: number | undefined, errorType: unknown, code?: unknown): boolean {
  return status === 503 && [errorType, code].some(value => typeof value === "string" && value.toLowerCase() === "file.directmediadisabled");
}
export type MediaStage = "signed" | "legacy" | "public" | "placeholder";
export function selectPrivateMedia(enabled: boolean, url: unknown, expiry: unknown, now = Date.now()) {
  const valid = enabled ? parseSignedMedia(url, expiry, now) : null;
  return valid && valid.expiresAt > now + RENEW_BEFORE_MS ? valid : null;
}

export function recoverPrivateMedia(stage: MediaStage) {
  return stage === "signed" ? "legacy" : "placeholder";
}

export function brandingFileIdFromUrl(value: string, base: string, tenant?: string) {
  try {
    const url = new URL(value, base);
    if (!tenant || url.origin !== new URL(base).origin || url.username || url.password || url.hash ||
        url.pathname !== `/api/t/${encodeURIComponent(tenant)}/tenant/branding/logo`) return null;
    const match = /^\?v=([a-f0-9]{8})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{12})$/i.exec(url.search);
    return match ? match.slice(1).join("-").toLowerCase() : null;
  } catch { return null; }
}

export function acceptableImage(type: string, size: number): boolean {
  return /^image\/(jpeg|png|webp|gif|avif)$/i.test(type.split(";", 1)[0].trim()) && size > 0 && size <= MAX_IMAGE_BYTES;
}
