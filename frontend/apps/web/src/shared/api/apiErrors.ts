// Shared error presentation; only trusted, structured API messages are displayed.
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  code?: string;
  errorType?: string;
  fieldErrors?: Record<string, string[]>;
  traceId?: string;
  correlationId?: string;
}

const EXPECTED_ERROR_MESSAGES: Record<string, string> = {
  "LoginFlow.InvalidCredentials": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
  "IdentityUser.InvalidCredentials": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
  "LoginFlow.SelectionTokenInvalid": "انتهت أو لم تعد صالحة عملية اختيار المؤسسة. أعد تسجيل الدخول.",
  "LoginFlow.SelectionTokenExpired": "انتهت مهلة اختيار المؤسسة. أعد تسجيل الدخول.",
};

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

export function getApiErrorMessage(error: unknown, fallback = "حدث خطأ غير متوقع"): string {
  const request = object(error);
  if (request?.isAxiosError !== true) return error instanceof Error && error.message ? error.message : fallback;
  const method = text(object(request.config)?.method)?.toLowerCase();
  const mutation = Boolean(method && !["get", "head", "options"].includes(method));
  const response = object(request.response);
  if (!response && mutation) return "انقطع الاتصال قبل تأكيد نتيجة العملية. تحقق من الحالة الحالية قبل إعادة المحاولة.";
  if (!response) return request.code === "ECONNABORTED" || request.code === "ETIMEDOUT"
    ? "انتهت مهلة الاتصال. حاول مجدداً."
    : "تعذر الاتصال بالخادم. تحقق من اتصالك وحاول مجدداً.";
  const status = typeof response.status === "number" ? response.status : 0;
  const data = object(response.data);
  const code = text(data?.code) || text(data?.errorType);
  if (status >= 500) {
    // Never present server exception details, SQL or stack traces to users.
    const reference = text(data?.correlationId) || text(data?.traceId);
    const message = code === "TRANSACTION_OUTCOME_UNKNOWN" || mutation
      ? "تعذر تأكيد نتيجة العملية. قد تكون نجحت؛ تحقق من الحالة الحالية قبل إعادة المحاولة."
      : "تعذر إكمال الطلب بسبب مشكلة في الخادم. حاول مجدداً.";
    return reference && /^[a-zA-Z0-9_.:-]{1,128}$/.test(reference)
      ? `${message} (مرجع الخطأ: ${reference})` : message;
  }
  if (code && Object.hasOwn(EXPECTED_ERROR_MESSAGES, code)) return EXPECTED_ERROR_MESSAGES[code];
  if (status === 409 && data?.errorType === "School.Attendance.RevisionConflict") return "تغير الحضور على الخادم. حدّث البيانات وراجع التغييرات قبل الحفظ.";
  if (status === 429) return "طلبات كثيرة. يرجى الانتظار قليلاً ثم إعادة المحاولة.";
  if (status === 403) return "ليس لديك صلاحية لتنفيذ هذا الإجراء.";
  for (const candidate of [data?.fieldErrors, data?.errors]) {
    const fields = object(candidate);
    if (!fields) continue;
    for (const value of Object.values(fields)) {
      const messages = Array.isArray(value) ? value : [value];
      const first = messages.map(text).find(Boolean);
      if (first) return first;
    }
  }
  return text(data?.detail) || text(data?.title) || fallback;
}
