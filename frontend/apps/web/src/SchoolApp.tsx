import { AuthProvider } from "./shared/session/AuthContext";
import { TenantBrandingProvider } from "./features/branding/TenantBrandingContext";
import App from "./app/App";

export default function SchoolApp() {
  return <AuthProvider><TenantBrandingProvider><App /></TenantBrandingProvider></AuthProvider>;
}
