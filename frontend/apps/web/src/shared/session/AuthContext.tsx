import {
  createContext,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { authStorage } from "./authStorage";
import {
  applyUserProfile,
  isExpired,
  mapAuthResponse,
} from "./sessionMapper";
import type {
  AuthRole,
  AuthSession,
  AuthTenant,
  AuthUser,
  LoginOutcome,
  PendingTenantSelection,
} from "./types";
import {
  getCurrentProfile,
  loginByEmail,
  revokeCurrentSession,
  selectTenantForLogin,
} from "../api/identityApi";
import { refreshStoredSession } from "../api/api";
import { clearAllQueryCache } from "../api/queryCache";
import { clearSignedMediaCache } from "../media/signedMedia";

interface AuthCtx {
  initializing: boolean;
  isAuthenticated: boolean;
  token: string | null;
  session: AuthSession | null;
  user: AuthUser | null;
  tenant: AuthTenant | null;
  pendingTenantSelection: PendingTenantSelection | null;
  role: AuthRole | null;
  roles: string[];
  permissions: string[];
  isAdmin: boolean;
  isTeacher: boolean;
  isStudent: boolean;
  canWrite: boolean;
  scopedToSelf: boolean;
  login: (email: string, password: string) => Promise<LoginOutcome>;
  selectTenant: (tenantIdentifier: string) => Promise<void>;
  cancelTenantSelection: () => void;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateTenantDisplayName: (name: string) => void;
}

const defaultContext: AuthCtx = {
  initializing: true,
  isAuthenticated: false,
  token: null,
  session: null,
  user: null,
  tenant: null,
  pendingTenantSelection: null,
  role: null,
  roles: [],
  permissions: [],
  isAdmin: false,
  isTeacher: false,
  isStudent: false,
  canWrite: false,
  scopedToSelf: false,
  login: async () => ({ kind: "authenticated" }),
  selectTenant: async () => undefined,
  cancelTenantSelection: () => undefined,
  logout: async () => undefined,
  refreshProfile: async () => undefined,
  updateTenantDisplayName: () => undefined,
};

export const AuthContext = createContext<AuthCtx>(defaultContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [initializing, setInitializing] = useState(true);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [pendingTenantSelection, setPendingTenantSelection] =
    useState<PendingTenantSelection | null>(() => authStorage.readTenantSelection());

  const persistSession = useCallback((next: AuthSession | null) => {
    clearAllQueryCache();
    clearSignedMediaCache();
    if (next) authStorage.writeSession(next);
    else authStorage.clearSession();
    setSession(next);
  }, []);

  const loadProfile = useCallback(async (current: AuthSession) => {
    const viewer = authStorage.viewerKey();
    try {
      const profile = await getCurrentProfile(
        current.accessToken,
        current.tenant.identifier,
      );
      const latest = authStorage.readSession();
      if (!latest || authStorage.viewerKey() !== viewer || latest.user.id !== current.user.id
          || latest.tenant.id !== current.tenant.id) return;
      const enriched = applyUserProfile(latest, profile);
      persistSession(enriched);
    } catch {
      // Profile enrichment is optional. Authentication remains valid when the
      // profile endpoint is temporarily unavailable.
    }
  }, [persistSession]);

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      const stored = authStorage.readSession();
      if (!stored || isExpired(stored.refreshTokenExpiresAt)) {
        authStorage.clearSession();
        if (active) {
          setSession(null);
          setInitializing(false);
        }
        return;
      }

      try {
        const current = isExpired(stored.accessTokenExpiresAt, 30_000)
          ? await refreshStoredSession()
          : stored;

        if (!active) return;
        setSession(current);
        setInitializing(false);
        void loadProfile(current);
      } catch {
        if (active) {
          setSession(null);
          setInitializing(false);
        }
      }
    };

    void bootstrap();
    return () => { active = false; };
  }, [loadProfile]);

  useEffect(() => {
    const onSessionUpdated = (event: Event) => {
      const detail = (event as CustomEvent<AuthSession>).detail;
      setSession(detail || authStorage.readSession());
    };

    const onSessionExpired = () => {
      setSession(null);
    };

   

    window.addEventListener("schoolSaas:session-updated", onSessionUpdated);
    window.addEventListener("schoolSaas:session-expired", onSessionExpired);

    return () => {
      window.removeEventListener("schoolSaas:session-updated", onSessionUpdated);
      window.removeEventListener("schoolSaas:session-expired", onSessionExpired);
    };
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<LoginOutcome> => {
    authStorage.clearAuth();
    clearAllQueryCache();
    clearSignedMediaCache();
    setSession(null);
    setPendingTenantSelection(null);

    const result = await loginByEmail(email, password);

    if (result.requiresTenantSelection) {
      if (!result.selectionToken || !result.tenants?.length) {
        throw new Error("لم يرجع الخادم بيانات اختيار المؤسسة بشكل صحيح.");
      }

      const pending: PendingTenantSelection = {
        selectionToken: result.selectionToken,
        tenants: result.tenants,
        createdAt: new Date().toISOString(),
      };

      authStorage.writeTenantSelection(pending);
      setPendingTenantSelection(pending);
      return { kind: "tenant-selection" };
    }

    if (!result.auth) {
      throw new Error("لم يرجع الخادم بيانات تسجيل الدخول.");
    }

    const next = mapAuthResponse(result.auth);
    authStorage.clearTenantSelection();
    setPendingTenantSelection(null);
    persistSession(next);
    void loadProfile(next);
    return { kind: "authenticated" };
  }, [loadProfile, persistSession]);

  const selectTenant = useCallback(async (tenantIdentifier: string): Promise<void> => {
    const pending = pendingTenantSelection || authStorage.readTenantSelection();
    if (!pending) {
      throw new Error("انتهت عملية اختيار المؤسسة. أعد تسجيل الدخول.");
    }

    const result = await selectTenantForLogin(
      pending.selectionToken,
      tenantIdentifier,
    );

    if (result.requiresTenantSelection || !result.auth) {
      throw new Error("تعذر إكمال تسجيل الدخول للمؤسسة المختارة.");
    }

    const next = mapAuthResponse(result.auth);
    authStorage.clearTenantSelection();
    setPendingTenantSelection(null);
    persistSession(next);
    void loadProfile(next);
  }, [loadProfile, pendingTenantSelection, persistSession]);

  const cancelTenantSelection = useCallback(() => {
    authStorage.clearTenantSelection();
    setPendingTenantSelection(null);
  }, []);

  const logout = useCallback(async () => {
    const current = authStorage.readSession();

    // Invalidate the viewer immediately: a slow logout request must not restore
    // private data or clear a new session after a subsequent sign-in.
    authStorage.clearAuth();
    clearAllQueryCache();
    clearSignedMediaCache();
    setSession(null);
    setPendingTenantSelection(null);
    try {
      if (current) await revokeCurrentSession(current.accessToken, current.tenant.identifier);
    } catch { /* Local logout succeeds even if the API is unreachable. */ }
  }, []);

  const refreshProfile = useCallback(async () => {
    const current = authStorage.readSession();
    if (current) await loadProfile(current);
  }, [loadProfile]);

  const updateTenantDisplayName = useCallback((name: string) => {
    const normalized = name.trim();
    if (!normalized) return;

    const current = authStorage.readSession();
    if (!current) return;

    const next: AuthSession = {
      ...current,
      tenant: {
        ...current.tenant,
        name: normalized,
      },
    };

    authStorage.writeSession(next);
    setSession(next);
  }, []);

  const value = useMemo<AuthCtx>(() => {
    const role = session?.user.role ?? null;
    const roles = session?.user.roles ?? [];
    const permissions = session?.user.permissions ?? [];
    const isAdmin = role === "admin";
    const isTeacher = role === "teacher";
    const isStudent = role === "student";

    return {
      initializing,
      isAuthenticated: Boolean(session?.accessToken),
      token: session?.accessToken ?? null,
      session,
      user: session?.user ?? null,
      tenant: session?.tenant ?? null,
      pendingTenantSelection,
      role,
      roles,
      permissions,
      isAdmin,
      isTeacher,
      isStudent,
      // School CRUD controllers currently authorize by the concrete Admin/Teacher roles.
      // Do not expose write controls to a custom permission-only role until the
      // backend school controllers migrate to permission policies.
      canWrite: isAdmin || isTeacher,
      scopedToSelf: isStudent,
      login,
      selectTenant,
      cancelTenantSelection,
      logout,
      refreshProfile,
      updateTenantDisplayName,
    };
  }, [
    cancelTenantSelection,
    initializing,
    login,
    logout,
    pendingTenantSelection,
    refreshProfile,
    selectTenant,
    session,
    updateTenantDisplayName,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
