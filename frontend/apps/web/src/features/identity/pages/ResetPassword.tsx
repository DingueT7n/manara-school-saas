import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { resetPasswordByToken } from "../../../shared/api/identityApi";

export default function ResetPassword() {
      const [link] = useState(() => {
      const query = new URLSearchParams(window.location.search);
      const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const value = (key: string) => fragment.get(key) ?? query.get(key);
      return {
        tenantIdentifier: value("tenantIdentifier")?.trim() || "",
      tenantName: value("tenantName")?.trim() || "المؤسسة المختارة",
      email: value("email")?.trim() || "",
        token: value("token") || "",
    };
    });
    const { tenantIdentifier, tenantName, email, token } = link;
    useEffect(() => {
    if (window.location.search || window.location.hash) {
      window.history.replaceState(window.history.state, document.title, window.location.pathname);
    }
    }, []);
  const linkValid = useMemo(
    () => Boolean(tenantIdentifier && email && token),
    [tenantIdentifier, email, token],
  );

  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || !linkValid) return;
    if (password.length < 8) {
      setError("يجب أن تحتوي كلمة المرور على 8 أحرف على الأقل.");
      return;
    }
    if (password !== confirmation) {
      setError("تأكيد كلمة المرور غير مطابق.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await resetPasswordByToken({ tenantIdentifier, email, token, newPassword: password });
      setCompleted(true);
      setPassword("");
      setConfirmation("");
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "الرابط غير صالح أو منتهي الصلاحية، أو كلمة المرور لا تستوفي شروط الأمان."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-screen">
      <form className="login-box" onSubmit={submit} noValidate>
        <div className="login-logo">🔑</div>
        <div className="login-title">تعيين كلمة مرور جديدة</div>
        <div className="login-sub">الحساب المرتبط بـ <strong>{tenantName}</strong></div>

        {!linkValid ? (
          <div className="login-err" role="alert">❌ رابط الاستعادة ناقص أو غير صالح. اطلب رسالة جديدة من صفحة تسجيل الدخول.</div>
        ) : completed ? (
          <div className="login-success" role="status">
            تم تغيير كلمة المرور وإغلاق الجلسات القديمة. يمكنك الآن تسجيل الدخول بالكلمة الجديدة.
          </div>
        ) : (
          <>
            <div className="login-account-summary">
              <span>البريد</span><strong dir="ltr">{email}</strong>
            </div>
            <div className="login-field">
              <label htmlFor="new-password">كلمة المرور الجديدة</label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
                autoFocus
              />
            </div>
            <div className="login-field">
              <label htmlFor="confirm-password">تأكيد كلمة المرور</label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                disabled={submitting}
              />
            </div>
            {error && <div className="login-err" role="alert">❌ {error}</div>}
            <button className="login-btn" type="submit" disabled={submitting}>
              {submitting ? "جارٍ تغيير كلمة المرور..." : "حفظ كلمة المرور الجديدة"}
            </button>
          </>
        )}

        <div className="login-hint">
          <Link className="login-text-link" to={completed ? "/login" : "/forgot-password"}>
            {completed ? "الانتقال إلى تسجيل الدخول" : "طلب رابط استعادة جديد"}
          </Link>
        </div>
      </form>
    </div>
  );
}
