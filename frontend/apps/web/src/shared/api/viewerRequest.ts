import { authStorage } from "../session/authStorage";
import type { ViewerRequestConfig } from "./api";

export function captureViewer(): ViewerRequestConfig {
  const viewer = authStorage.viewerKey();
  if (!viewer) throw new Error("يجب تسجيل الدخول قبل تنفيذ هذا الطلب.");
  return { expectedViewer: viewer };
}
