import { FormEvent, useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../../shared/session/useAuth";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";

interface LocationState {
  from?: {
    pathname?: string;
    search?: string;
  };
}
function safeLocalDestination(state: LocationState | null): string {
const pathname = state?.from?.pathname?.trim();
if (!pathname || !pathname.startsWith("/") || pathname.startsWith("//") || pathname.includes("\\")) {
return "/dashboard";
}
const search = state?.from?.search || "";
return `${pathname}${search.startsWith("?") || !search ? search : ""}`;
}
export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const {
    initializing,
    isAuthenticated,
    pendingTenantSelection,
    login,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const state = location.state as LocationState | null;
  const destination = safeLocalDestination(state);

  useEffect(() => {
    setError("");
  }, [email, password]);

  if (!initializing && isAuthenticated) {
    return <Navigate to={destination} replace />;
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;

    if (!email.trim() || !password) {
      setError("يرجى إدخال البريد الإلكتروني وكلمة المرور.");
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const outcome = await login(email, password);
      if (outcome.kind === "tenant-selection") {
        navigate("/select-tenant", { replace: true, state: { destination } });
      } else {
        navigate(destination, { replace: true });
      }
    } catch (requestError) {
      setError(getApiErrorMessage(
        requestError,
        requestError instanceof Error
          ? requestError.message
          : "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
      ));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-screen">
      <form className="login-box" onSubmit={submit} noValidate>
        <div className="login-logo">
          <img
            src="/quran-school-mark.svg"
            alt="شعار المدرسة"
            onError={(event) => { event.currentTarget.src = "/quran-school-mark.svg"; }}
            style={{ width: 120, height: 120, margin: -30 }}
          />
        </div>
        <div className="login-title">منارة القرآن</div>
        <div className="login-sub">منصة متكاملة لإدارة المدارس القرآنية</div>

        <div className="login-field">
          <label htmlFor="login-email">البريد الإلكتروني</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@example.com"
            disabled={submitting}
            autoFocus
          />
        </div>

        <div className="login-field">
          <label htmlFor="login-password">كلمة المرور</label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            disabled={submitting}
          />
        </div>

        {error && (
          <div className="login-err" role="alert">
            ❌ {error}
          </div>
        )}

        <div className="login-forgot-row">
          <Link to="/forgot-password">نسيت كلمة المرور؟</Link>
        </div>

        <button className="login-btn" type="submit" disabled={submitting}>
          {submitting ? "جارٍ تسجيل الدخول..." : "تسجيل الدخول"}
        </button>

        {pendingTenantSelection && (
          <button
            className="login-secondary-btn"
            type="button"
            onClick={() => navigate("/select-tenant", { state: { destination } })}
            disabled={submitting}
          >
            متابعة اختيار المؤسسة
          </button>
        )}

        <div className="login-hint">
          لا يوجد تسجيل ذاتي. تُنشأ الحسابات وتُدار من طرف إدارة المؤسسة.
          <div style={{ marginTop: 10 }}>
            <Link to="/" style={{ color: "var(--g)", fontWeight: 700 }}>
              العودة إلى الصفحة الرئيسية
            </Link>
          </div>
        </div>
      </form>
    </div>
  );
}