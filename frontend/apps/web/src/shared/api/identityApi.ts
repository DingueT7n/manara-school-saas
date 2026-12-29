import axios, { AxiosHeaders } from "axios";
import type {
  AuthResponse,
  LoginEmailResponse,
  UserProfileResponse,
} from "../session/types";
import { getPreferredApiLanguage } from "../i18n/language";

import { API_ROOT } from "./apiConfig";

const identityHttp = axios.create({
  baseURL: API_ROOT,
  headers: { "Content-Type": "application/json" },
});

// Login happens before the authenticated Axios clients are available, so it
// needs its own language interceptor. Without this header the API correctly
// returns the default English identity message even when the UI is Arabic.
identityHttp.interceptors.request.use((config) => {
  const headers = AxiosHeaders.from(config.headers);
  headers.set("Accept", "application/json");
  headers.set("Accept-Language", getPreferredApiLanguage());
  config.headers = headers;
  return config;
});

export async function loginByEmail(email: string, password: string): Promise<LoginEmailResponse> {
  const response = await identityHttp.post<LoginEmailResponse>("/identity/login/email", {
    email: email.trim().toLowerCase(),
    password,
  });

  return response.data;
}

export async function selectTenantForLogin(
  selectionToken: string,
  tenantIdentifier: string,
): Promise<LoginEmailResponse> {
  const response = await identityHttp.post<LoginEmailResponse>("/identity/login/select-tenant", {
    selectionToken,
    tenantIdentifier,
  });

  return response.data;
}


export async function requestPasswordReset(email: string): Promise<void> {
  await identityHttp.post("/identity/password/forgot", {
    email: email.trim().toLowerCase(),
  });
}

export async function resetPasswordByToken(input: {
  tenantIdentifier: string;
  email: string;
  token: string;
  newPassword: string;
}): Promise<void> {
  await identityHttp.post("/identity/password/reset", {
    tenantIdentifier: input.tenantIdentifier,
    email: input.email.trim().toLowerCase(),
    token: input.token,
    newPassword: input.newPassword,
  });
}

export async function refreshTokens(
  refreshToken: string,
  expiredAccessToken: string,
  tenantIdentifier?: string,
): Promise<AuthResponse> {
  const response = await identityHttp.post<AuthResponse>(
    "/identity/refresh",
    { refreshToken, expiredAccessToken },
    {
      headers: tenantIdentifier ? { "X-Tenant": tenantIdentifier } : undefined,
    },
  );

  return response.data;
}

export async function revokeCurrentSession(
  accessToken: string,
  tenantIdentifier: string,
): Promise<void> {
  await identityHttp.post(
    "/identity/logout",
    {},
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Tenant": tenantIdentifier,
      },
    },
  );
}

export async function getCurrentProfile(
  accessToken: string,
  tenantIdentifier: string,
): Promise<UserProfileResponse> {
  const response = await identityHttp.get<UserProfileResponse>("/users/me", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Tenant": tenantIdentifier,
    },
  });

  return response.data;
}