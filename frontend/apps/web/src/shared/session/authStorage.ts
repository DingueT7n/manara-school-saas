import type { AuthSession, PendingTenantSelection } from "./types";

const SESSION_KEY = "schoolSaas.auth.session";
const SELECTION_KEY = "schoolSaas.auth.tenantSelection";
let generation = 0;

function readJson<T>(storage: Storage, key: string): T | null {
  const raw = storage.getItem(key);
  if (!raw) return null;

  try {
    return JSON.parse(raw) as T;
  } catch {
    storage.removeItem(key);
    return null;
  }
}

function migrateLegacyValue<T>(key: string): T | null {
const current = readJson<T>(sessionStorage, key);
if (current) {
 localStorage.removeItem(key);
 return current;
}
const legacy = readJson<T>(localStorage, key);
 localStorage.removeItem(key);
if (legacy) sessionStorage.setItem(key, JSON.stringify(legacy));
return legacy;
}

export const authStorage = {
  readSession(): AuthSession | null {
     return migrateLegacyValue<AuthSession>(SESSION_KEY);
  },

  writeSession(session: AuthSession): void {
    const previous = this.readSession();
    if (previous && (previous.tenant.id !== session.tenant.id || previous.user.id !== session.user.id)) generation += 1;
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  },

  viewerKey(): string | null {
    const session = this.readSession();
    return session ? `${generation}:${session.tenant.id}:${session.user.id}` : null;
  },

  clearSession(): void {
    generation += 1;
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  },

  readTenantSelection(): PendingTenantSelection | null {
   return migrateLegacyValue<PendingTenantSelection>(SELECTION_KEY);
  },

  writeTenantSelection(selection: PendingTenantSelection): void {
    localStorage.removeItem(SELECTION_KEY);
    sessionStorage.setItem(SELECTION_KEY, JSON.stringify(selection));
  },

  clearTenantSelection(): void {
   sessionStorage.removeItem(SELECTION_KEY);
  },

  clearAuth(): void {
    this.clearSession();
    this.clearTenantSelection();
  },

  sessionStorageKey: SESSION_KEY,
  selectionStorageKey: SELECTION_KEY,
};