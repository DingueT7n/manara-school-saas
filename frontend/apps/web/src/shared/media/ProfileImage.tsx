import { useEffect, useRef, useState } from "react";
import type { ImgHTMLAttributes } from "react";
import { authStorage } from "../session/authStorage";
import { useAuth } from "../session/useAuth";
import { API_ROOT } from "../api/apiConfig";
import { resolveApiResourceUrl } from "../api/api";
import { canFallbackFromSigning, getLegacyImage, getStudentProfileImage, mediaFailureCode } from "./signedMedia";
import { brandingFileIdFromUrl, selectPrivateMedia, recoverPrivateMedia, looksLikeProtectedFile, protectedFileId, validFileId, type MediaStage } from "./mediaPolicy";

export const DEFAULT_PROFILE_IMAGE_URL = "/profiles/default-avatar.svg";
const USE_DIRECT_MEDIA = import.meta.env.VITE_PREFER_SIGNED_MEDIA_URLS !== "false";
interface ProfileImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src?: string | null;
  signedUrl?: string | null;
  signedUrlExpiresAtUtc?: string | null;
  fileId?: string | null;
  studentProfileId?: string | null;
  fallbackSrc?: string;
  allowPublicFallback?: boolean;
}

export function ProfileImage({ src, signedUrl, signedUrlExpiresAtUtc, fileId, studentProfileId,
  fallbackSrc = DEFAULT_PROFILE_IMAGE_URL, allowPublicFallback = false, alt, onError,
  loading = "lazy", ...props }: ProfileImageProps) {
  const { session } = useAuth();
  const viewer = session ? authStorage.viewerKey() : null;
  const candidate = !src || /(?:^|\/)(?:student-profile|default-avatar)\.svg(?:$|[?#])/i.test(src)
    ? fallbackSrc : resolveApiResourceUrl(src) || fallbackSrc;
  const apiOrigin = new URL(API_ROOT, window.location.origin).origin;
  const parsed = protectedFileId(candidate, apiOrigin, session?.tenant.identifier);
  const explicit = validFileId(fileId) ?? brandingFileIdFromUrl(candidate, apiOrigin, session?.tenant.identifier);
  const invalid = Boolean((looksLikeProtectedFile(candidate, apiOrigin) && !parsed) ||
    (fileId && !explicit) || (parsed && explicit && parsed !== explicit));
  const resolved = invalid ? fallbackSrc : candidate;
  const imageFileId = invalid ? null : explicit || parsed;
  const studentId = validFileId(studentProfileId);
  const requiresAuth = Boolean(imageFileId || studentId);
  const imageRef = useRef<HTMLImageElement>(null);
  const failure = useRef<(url: string) => boolean>(() => true);
  const [visible, setVisible] = useState(loading === "eager");
  const key = JSON.stringify([viewer, resolved, imageFileId, studentId, signedUrl, signedUrlExpiresAtUtc, fallbackSrc, allowPublicFallback]);
  const [display, setDisplay] = useState<{ key: string; url: string; pending: boolean; error?: string }>({ key: "", url: fallbackSrc, pending: false });
  const displaySrc = display.key === key ? display.url : requiresAuth ? fallbackSrc : resolved;

  useEffect(() => {
    if (visible) return;
    if (loading === "eager" || typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "200px" });
    if (imageRef.current) observer.observe(imageRef.current);
    return () => observer.disconnect();
  }, [loading, visible]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    let stage: MediaStage = "placeholder";
    let currentUrl = fallbackSrc;

    const publicFallback = allowPublicFallback && !looksLikeProtectedFile(resolved, apiOrigin);
    const stillCurrent = () => active && (!requiresAuth || (!!viewer && authStorage.viewerKey() === viewer));
    function show(url: string, next: MediaStage, error?: string) {
      if (!stillCurrent()) return;
      stage = next; currentUrl = url; setDisplay({ key, url, pending: false, error });
    }
    async function fallback() {
      if (!stillCurrent()) return;
      if (studentId && viewer) {
        try {
          const blob = await getStudentProfileImage(studentId, viewer);
          if (!stillCurrent()) return;
          if (!blob) { show(fallbackSrc, "placeholder"); return; }
          objectUrl = URL.createObjectURL(blob);
          show(objectUrl, "legacy");
        } catch (error) { show(fallbackSrc, "placeholder", mediaFailureCode(error)); }
        return;
      }
      if (!imageFileId || !viewer) return;
      try {
        const blob = await getLegacyImage(imageFileId, viewer);
        if (!stillCurrent()) return;
        objectUrl = URL.createObjectURL(blob);
        show(objectUrl, "legacy");
      } catch (error) {
        // The active logo has a separately authorized public route. Never bypass an explicit denial.
        if (publicFallback && canFallbackFromSigning(error)) show(resolved, "public");
        else show(fallbackSrc, "placeholder", mediaFailureCode(error));
      }
    }
    failure.current = (url: string) => {
      if (!active || url !== currentUrl || stage === "placeholder") return stage === "placeholder";

      if (recoverPrivateMedia(stage) === "legacy") { void fallback(); return false; }
      show(fallbackSrc, "placeholder", "image-decode-failed");
      return true;
    };
    if (invalid) { show(fallbackSrc, "placeholder", "invalid-file-reference"); }
    else if (!requiresAuth) { show(resolved, "public"); }
    else if (viewer && visible) {
      const preissued = selectPrivateMedia(USE_DIRECT_MEDIA, signedUrl, signedUrlExpiresAtUtc);
      if (preissued) show(preissued.url, "signed");
      else { setDisplay({ key, url: fallbackSrc, pending: true }); void fallback(); }
    }
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [key, viewer, resolved, imageFileId, studentId, requiresAuth, signedUrl, signedUrlExpiresAtUtc, fallbackSrc, allowPublicFallback, visible, apiOrigin, invalid]);

  return <img {...props} ref={imageRef} src={displaySrc} alt={alt} loading={loading} decoding="async"
    data-media-error={display.key === key ? display.error : undefined}
    data-media-pending={requiresAuth && !!viewer && visible && (display.key !== key || display.pending)}
    referrerPolicy="no-referrer" onError={event => {
      const original = event.currentTarget.getAttribute("src") || "";
      if (failure.current(original) && original !== fallbackSrc) onError?.(event);
    }} />;
}

export function validateProfileImageFile(file: File | null): string | null {
  if (!file) return "اختر صورة أولاً.";
  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) return "الصورة يجب أن تكون بصيغة JPG أو PNG أو WEBP أو GIF.";
  if (file.size > 10 * 1024 * 1024) return "حجم الصورة يجب ألا يتجاوز 10 ميغابايت.";
  return null;
}
