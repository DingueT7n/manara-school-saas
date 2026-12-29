import axios, {
  AxiosError,
  AxiosHeaders,
  AxiosRequestConfig,
  AxiosInstance,
  InternalAxiosRequestConfig,
} from "axios";
import { authStorage } from "../session/authStorage";
import { isExpired, mapAuthResponse } from "../session/sessionMapper";
import type { AuthSession } from "../session/types";
import { refreshTokens } from "./identityApi";
import { getPreferredApiLanguage } from "../i18n/language";
import { clearAllQueryCache, invalidateTenantQueries } from "./queryCache";

import { API_ROOT } from "./apiConfig";
import { canReplayAfterRefresh, isRelativeApiPath } from "./requestPath";

export function resolveApiResourceUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^https?:\/\//i.test(value) || value.startsWith("data:") || value.startsWith("blob:")) {
    return value;
  }

  if (/^https?:\/\//i.test(API_ROOT)) {
    return new URL(value, new URL(API_ROOT).origin).toString();
  }

  return value;
}

export type ViewerRequestConfig = AxiosRequestConfig & { expectedViewer?: string };

type RetryableRequest = InternalAxiosRequestConfig & {
  expectedViewer?: string;
  _retry?: boolean;
};

const refreshFlights = new Map<string, Promise<AuthSession>>();

function attachSession(config: InternalAxiosRequestConfig, session: AuthSession): void {
  const headers = AxiosHeaders.from(config.headers);
  headers.set("Authorization", `Bearer ${session.accessToken}`);
  headers.set("X-Tenant", session.tenant.identifier);
  config.headers = headers;
}

function prepareRequestHeaders(config: InternalAxiosRequestConfig): void {
  const headers = AxiosHeaders.from(config.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  headers.set("Accept-Language", getPreferredApiLanguage());

  const isMultipart = typeof FormData !== "undefined" && config.data instanceof FormData;

  if (isMultipart) {
    // The browser/Axios must generate multipart/form-data together with its
    // boundary. A global application/json header causes ASP.NET Core to return 415.
    headers.delete("Content-Type");
  } else if (config.data !== undefined && config.data !== null && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  config.headers = headers;
}

function notifySessionUpdated(session: AuthSession): void {
  window.dispatchEvent(new CustomEvent<AuthSession>("schoolSaas:session-updated", {
    detail: session,
  }));
}

function notifySessionExpired(): void {
  clearAllQueryCache();
  window.dispatchEvent(new Event("schoolSaas:session-expired"));
}

export async function refreshStoredSession(): Promise<AuthSession> {
  const startingViewer = authStorage.viewerKey();
  if (!startingViewer) throw new Error("No active session.");
  const pending = refreshFlights.get(startingViewer);
  if (pending) return pending;
  const flight = (async () => {
    const current = authStorage.readSession();
    const viewer = authStorage.viewerKey();
    if (!current || isExpired(current.refreshTokenExpiresAt)) {
      authStorage.clearAuth();
      notifySessionExpired();
      throw new Error("No valid refresh token is available.");
    }

    const response = await refreshTokens(
      current.refreshToken,
      current.accessToken,
      current.tenant.identifier,
    );

    if (authStorage.viewerKey() !== viewer) throw new Error("Session changed during refresh.");
    const refreshed = mapAuthResponse(response, current);
    authStorage.writeSession(refreshed);
    notifySessionUpdated(refreshed);
    return refreshed;
  })();
  refreshFlights.set(startingViewer, flight);

  try {
    return await flight;
  } catch (error) {
    if (authStorage.viewerKey() === startingViewer) {
      authStorage.clearAuth();
      notifySessionExpired();
    }
    throw error;
  } finally {
    if (refreshFlights.get(startingViewer) === flight) refreshFlights.delete(startingViewer);
  }
}

function installTenantInterceptors(
  client: AxiosInstance,
): AxiosInstance {
  const expectedBase = client.defaults.baseURL;
  client.interceptors.request.use(async (config) => {
    if (config.baseURL !== expectedBase || !isRelativeApiPath(config.url)) throw new Error("Invalid API route.");
    prepareRequestHeaders(config);
    const request = config as RetryableRequest;
    const viewer = authStorage.viewerKey();
    if (request.expectedViewer !== undefined && request.expectedViewer !== viewer)
      throw new Error("Session changed before request.");
    request.expectedViewer = viewer ?? undefined;

    let session = authStorage.readSession();

    if (!session) {
      return Promise.reject(
        new Error("يجب تسجيل الدخول قبل تنفيذ هذا الطلب."),
      );
    }

    if (isExpired(session.refreshTokenExpiresAt)) {
      authStorage.clearAuth();
      notifySessionExpired();

      return Promise.reject(
        new Error("انتهت جلسة تسجيل الدخول."),
      );
    }

    if (isExpired(session.accessTokenExpiresAt, 30_000)) {
      session = await refreshStoredSession();
    }

    if (authStorage.viewerKey() !== viewer) throw new Error("Session changed before request.");
    attachSession(config, session);

    return config;
  });

  client.interceptors.response.use(
    (response) => {
      const viewer = (response.config as RetryableRequest).expectedViewer;
      if (viewer && viewer !== authStorage.viewerKey()) throw new Error("Session changed during request.");
      const method = response.config.method?.toLowerCase();
      if (method && method !== "get" && method !== "head") invalidateTenantQueries();
      return response;
    },
    async (error: AxiosError) => {
      const original = error.config as RetryableRequest | undefined;

      if (error.response?.status !== 401 || !original || original._retry) {
        return Promise.reject(error);
      }

      if (!original.expectedViewer || original.expectedViewer !== authStorage.viewerKey()) return Promise.reject(error);
      original._retry = true;

      try {
        const current = authStorage.readSession();
        const sentAuthorization = AxiosHeaders.from(original.headers).get("Authorization");
        const session = current && sentAuthorization !== `Bearer ${current.accessToken}`
          && !isExpired(current.accessTokenExpiresAt, 30_000)
          ? current : await refreshStoredSession();
        if (original.expectedViewer !== authStorage.viewerKey()) return Promise.reject(error);
        if (!canReplayAfterRefresh(original.method)) return Promise.reject(error);
        prepareRequestHeaders(original);
        attachSession(original, session);
        return client(original);
      } catch {
        if (original.expectedViewer === authStorage.viewerKey()) {
          authStorage.clearAuth();
          notifySessionExpired();
        }
        return Promise.reject(error);
      }
    },
  );

  return client;
}

// Use the canonical school route and send the immutable tenant identifier in
// X-Tenant. This avoids route/header/JWT selector drift while the backend still
// enforces that the authenticated tenant claim and X-Tenant agree.
export const api = installTenantInterceptors(axios.create({
  baseURL: `${API_ROOT}/v1`,
  headers: { Accept: "application/json" },
}));

/** Tenant kernel endpoints such as /members and /identity/invitations. */
export const tenantApi = installTenantInterceptors(axios.create({
  baseURL: API_ROOT,
  headers: { Accept: "application/json" },
}));

export default api;