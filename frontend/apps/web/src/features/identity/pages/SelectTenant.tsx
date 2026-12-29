import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../../shared/session/useAuth";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";

interface LocationState {
  destination?: string;
}

export default function SelectTenant() {
  const {
    initializing,
    isAuthenticated,
    pendingTenantSelection,
    selectTenant,
    cancelTenantSelection,
  } = useAuth();
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const destination = (location.state as LocationState | null)?.destination || "/dashboard";

  if (!initializing && isAuthenticated) {
    return <Navigate to={destination} replace />;
  }

  if (!initializing && !pendingTenantSelection) {
    return <Navigate to="/login" replace />;
  }

  const chooseTenant = async (tenantIdentifier: string) => {
    if (selected) return;

    setSelected(tenantIdentifier);
    setError("");
    try {
      await selectTenant(tenantIdentifier);
      navigate(destination, { replace: true });
    } catch (requestError) {
      setError(getApiErrorMessage(
        requestError,
        requestError instanceof Error
          ? requestError.message
          : "تعذر اختيار المؤسسة. أعد تسجيل الدخول.",
      ));
      setSelected(null);
    }
  };

  const restart = () => {
    cancelTenantSelection();
    navigate("/login", { replace: true });
  };

  return (
    <div className="login-screen">
      <div className="login-box tenant-selection-box">
        <div className="login-logo tenant-selection-logo">🏫</div>
        <div className="login-title">اختر المؤسسة</div>
        <div className="login-sub">
          هذا الحساب مرتبط بأكثر من مؤسسة. اختر المؤسسة التي تريد الدخول إليها.
        </div>

        <div className="tenant-list">
          {pendingTenantSelection?.tenants.map((tenant) => (
            <button
              key={tenant.tenantId}
              type="button"
              className="tenant-option"
              onClick={() => void chooseTenant(tenant.tenantIdentifier)}
              disabled={Boolean(selected)}
            >
              <span className="tenant-option-icon">🏫</span>
              <span className="tenant-option-content">
                <strong>{tenant.tenantName}</strong>
                <small>{tenant.tenantIdentifier}</small>
              </span>
              <span className="tenant-option-action">
                {selected === tenant.tenantIdentifier ? "جارٍ الدخول..." : "دخول"}
              </span>
            </button>
          ))}
        </div>

        {error && (
          <div className="login-err" role="alert">
            ❌ {error}
          </div>
        )}

        <button
          className="login-secondary-btn"
          type="button"
          onClick={restart}
          disabled={Boolean(selected)}
        >
          العودة إلى تسجيل الدخول
        </button>
      </div>
    </div>
  );
}