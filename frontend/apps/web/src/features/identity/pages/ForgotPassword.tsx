import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";
import { requestPasswordReset } from "../../../shared/api/identityApi";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("أدخل بريداً إلكترونياً صحيحاً.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر إرسال طلب استعادة كلمة المرور."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-screen">
      <form className="login-box" onSubmit={submit} noValidate>
        <div className="login-logo">🔐</div>
        <div className="login-title">استعادة كلمة المرور</div>
        <div className="login-sub">أدخل بريدك فقط. سنرسل رابطاً منفصلاً لكل مؤسسة مرتبطة بهذا البريد.</div>

        {sent ? (
          <div className="login-success" role="status">
            إذا كان البريد مرتبطاً بحساب، ستصلك رسالة تحتوي على المؤسسات المتاحة. اختر رابط المؤسسة التي تريد تغيير كلمة المرور فيها.
          </div>
        ) : (
          <>
            <div className="login-field">
              <label htmlFor="forgot-email">البريد الإلكتروني</label>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
                disabled={submitting}
                autoFocus
              />
            </div>
            {error && <div className="login-err" role="alert">❌ {error}</div>}
            <button className="login-btn" type="submit" disabled={submitting}>
              {submitting ? "جارٍ إرسال الروابط..." : "إرسال روابط الاستعادة"}
            </button>
          </>
        )}

        <div className="login-hint">
          <Link className="login-text-link" to="/login">العودة إلى تسجيل الدخول</Link>
        </div>
      </form>
    </div>
  );
}
