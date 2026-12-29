import axios from "axios";
import { authStorage } from "../session/authStorage";
import { api, tenantApi, type ViewerRequestConfig } from "../api/api";
import { acceptableImage, mayUseLegacy, validFileId } from "./mediaPolicy";

const pendingStudentImages = new Map<string, Promise<Blob | null>>();
const pendingBlobs = new Map<string, Promise<Blob>>();
const MAX_CONCURRENT = 6;
let running = 0;
const waiters: (() => void)[] = [];

async function bounded<T>(work: () => Promise<T>): Promise<T> {
  if (running < MAX_CONCURRENT) running++;
  else await new Promise<void>(resolve => waiters.push(resolve));
  try { return await work(); }
  finally {
    const next = waiters.shift();
    if (next) next(); else running--;
  }
}
function ensureViewer(viewer: string): void {
  if (!viewer || authStorage.viewerKey() !== viewer) throw new SessionChangedError();
}
class SessionChangedError extends Error {}
export function canFallbackFromSigning(error: unknown): boolean {
  return !(error instanceof SessionChangedError) && !axios.isCancel(error) &&
    mayUseLegacy(axios.isAxiosError(error) ? error.response?.status : undefined);
}
/** Safe diagnostic code: no URLs, access tokens or response bodies. */
export function mediaFailureCode(error: unknown): string {
  if (error instanceof SessionChangedError || axios.isCancel(error)) return "session-changed";
  if (axios.isAxiosError(error)) return error.response ? `http-${error.response.status}` : "network";
  if (error instanceof Error && error.message === "invalid-image-response") return "invalid-image-response";
  return "media-unavailable";
}
function requestConfig(viewer: string): ViewerRequestConfig {
  return { expectedViewer: viewer, timeout: 12_000 };
}
// Coalesce concurrent legacy reads, but do not retain private bytes in a global cache.
// Each mounted image owns and revokes its own object URL.
export async function getLegacyImage(fileId: string, viewer: string): Promise<Blob> {
  ensureViewer(viewer);
  const id = validFileId(fileId);
  if (!id) throw new Error("Invalid file identifier");
  const key = `${viewer}:${id}`;
  const current = pendingBlobs.get(key);
  if (current) return current;
  const task = bounded(async () => {
    ensureViewer(viewer);
    const config: ViewerRequestConfig = { ...requestConfig(viewer), responseType: "blob", headers: { Accept: "image/*" } };
    const response = await tenantApi.get<Blob>(`/files/${id}`, config);
    ensureViewer(viewer);
    const blob = response.data;
    if (!(blob instanceof Blob) || !acceptableImage(blob.type, blob.size)) throw new Error("invalid-image-response");
    return blob;
  });
  pendingBlobs.set(key, task);
  try { return await task; }
  finally { if (pendingBlobs.get(key) === task) pendingBlobs.delete(key); }
}
// Entity-scoped fallback: independent of optional generic legacy-file fallback.
// Never cache private bytes beyond the in-flight request.
export async function getStudentProfileImage(studentId: string, viewer: string): Promise<Blob | null> {
  ensureViewer(viewer);
  const id = validFileId(studentId);
  if (!id) throw new Error("Invalid student identifier");
  const key = `${viewer}:student-profile:${id}`;
  const current = pendingStudentImages.get(key);
  if (current) return current;
  const task = bounded(async () => {
    ensureViewer(viewer);
    const response = await api.get<Blob>(`/students/${id}/profile-image`, {
      ...requestConfig(viewer), responseType: "blob", headers: { Accept: "image/*" },
    });
    ensureViewer(viewer);
    if (response.status === 204) return null;
    const blob = response.data;
    if (!(blob instanceof Blob) || !acceptableImage(blob.type, blob.size)) throw new Error("invalid-image-response");
    return blob;
  });
  pendingStudentImages.set(key, task);
  try { return await task; }
  finally { if (pendingStudentImages.get(key) === task) pendingStudentImages.delete(key); }
}
export function clearSignedMediaCache(): void { pendingBlobs.clear(); pendingStudentImages.clear(); }
if (typeof window !== "undefined") window.addEventListener("schoolSaas:session-expired", clearSignedMediaCache);
