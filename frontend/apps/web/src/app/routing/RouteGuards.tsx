import { Fragment, type ReactElement } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { authStorage } from "../../shared/session/authStorage";
import { useAuth } from "../../shared/session/useAuth";
import type { AuthRole } from "../../shared/session/types";

function AuthLoading() {
  return (
    <div className="login-screen">
      <div className="auth-loading-card">
        <div className="loader" />
        <div>جارٍ التحقق من الجلسة...</div>
      </div>
    </div>
  );
}

export function ProtectedRoute({ children }: { children: ReactElement }) {
  const { initializing, isAuthenticated } = useAuth();
  const location = useLocation();

  if (initializing) return <AuthLoading />;

  return isAuthenticated
    ? <Fragment key={authStorage.viewerKey()}>{children}</Fragment>
    : <Navigate to="/login" replace state={{ from: location }} />;
}

export function RoleRoute({ allowed, children }: { allowed: AuthRole[]; children: ReactElement }) {
  const { role } = useAuth();
  return role && allowed.includes(role) ? children : <Navigate to="/dashboard" replace />;
}

