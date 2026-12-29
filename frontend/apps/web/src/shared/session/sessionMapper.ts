import type {
  AuthResponse,
  AuthRole,
  AuthSession,
  UserProfileResponse,
} from "./types";

interface JwtPayload {
  fullName?: string;
  school_role?: string;
  teacherId?: string;
  studentId?: string;
  [key: string]: unknown;
}

function decodeJwtPayload(token: string): JwtPayload {
  try {
    const payload = token.split(".")[1];
    if (!payload) return {};

    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const json = decodeURIComponent(
      atob(padded)
        .split("")
        .map((character) => `%${character.charCodeAt(0).toString(16).padStart(2, "0")}`)
        .join(""),
    );

    return JSON.parse(json) as JwtPayload;
  } catch {
    return {};
  }
}

export function normalizeRole(roles: string[], jwtRole?: string): AuthRole {
  const values = [...roles, jwtRole || ""].map((role) => role.trim().toLowerCase());

  if (values.includes("admin")) return "admin";
  if (values.includes("teacher")) return "teacher";
  if (values.includes("student")) return "student";
  return "viewer";
}

export function mapAuthResponse(auth: AuthResponse, previous?: AuthSession | null): AuthSession {
  if (!auth.tenantId || !auth.tenantIdentifier) {
    throw new Error("The API returned an authentication response without a tenant.");
  }

  if (!auth.jwtToken?.token || !auth.refreshToken?.token) {
    throw new Error("The API returned an incomplete token response.");
  }

  const claims = decodeJwtPayload(auth.jwtToken.token);
  const role = normalizeRole(auth.roles || [], claims.school_role);
  const email = auth.email || previous?.user.email || "";
  const fallbackName = claims.fullName || previous?.user.fullname || email;

  return {
    accessToken: auth.jwtToken.token,
    accessTokenExpiresAt: auth.jwtToken.expiresAt,
    refreshToken: auth.refreshToken.token,
    refreshTokenExpiresAt: auth.refreshToken.expiresAt,
    tenant: {
      id: auth.tenantId,
      identifier: auth.tenantIdentifier,
      name: auth.tenantName || auth.tenantIdentifier,
    },
    user: {
      id: auth.userId,
      username: previous?.user.username || email,
      fullname: fallbackName,
      email,
      phoneNumber: auth.phoneNumber || previous?.user.phoneNumber || undefined,
      profileImageUrl: previous?.user.profileImageUrl,
      role,
      roles: auth.roles || [],
      permissions: auth.permissions || [],
      teacherId: typeof claims.teacherId === "string" ? claims.teacherId : previous?.user.teacherId,
      studentId: typeof claims.studentId === "string" ? claims.studentId : previous?.user.studentId,
    },
  };
}

export function applyUserProfile(session: AuthSession, profile: UserProfileResponse): AuthSession {
  return {
    ...session,
    user: {
      ...session.user,
      id: profile.id,
      username: profile.userName || session.user.username,
      fullname: profile.displayName || profile.userName || session.user.fullname,
      email: profile.email || session.user.email,
      phoneNumber: profile.phoneNumber || session.user.phoneNumber,
      // Empty/null from the API means there is no custom image; the UI then
      // renders its bundled default avatar. Do not keep a stale uploaded URL after reset.
      profileImageUrl: profile.profileImageUrl?.trim() || undefined,
    },
  };
}

export function isExpired(expiresAt: string, safetyWindowMs = 0): boolean {
  const expiration = Date.parse(expiresAt);
  return !Number.isFinite(expiration) || expiration <= Date.now() + safetyWindowMs;
}