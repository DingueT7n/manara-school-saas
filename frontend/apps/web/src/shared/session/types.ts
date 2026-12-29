export type AuthRole = "admin" | "teacher" | "student" | "viewer";

export interface TokenResponse {
  token: string;
  expiresAt: string;
}

export interface AuthResponse {
  userId: string;
  tenantId: string | null;
  tenantIdentifier: string | null;
  tenantName: string | null;
  email: string | null;
  phoneNumber: string | null;
  jwtToken: TokenResponse;
  refreshToken: TokenResponse;
  roles: string[];
  permissions: string[];
}

export interface TenantOption {
  tenantId: string;
  tenantIdentifier: string;
  tenantName: string;
}

export interface LoginEmailResponse {
  requiresTenantSelection: boolean;
  selectionToken: string | null;
  tenants: TenantOption[] | null;
  auth: AuthResponse | null;
}

export interface AuthTenant {
  id: string;
  identifier: string;
  name: string;
}

export interface AuthUser {
  id: string;
  username: string;
  fullname?: string;
  email?: string;
  phoneNumber?: string;
  profileImageUrl?: string;
  role: AuthRole;
  roles: string[];
  permissions: string[];
  teacherId?: string;
  studentId?: string;
}

export interface AuthSession {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  tenant: AuthTenant;
  user: AuthUser;
}

export interface PendingTenantSelection {
  selectionToken: string;
  tenants: TenantOption[];
  createdAt: string;
}

export interface UserProfileResponse {
  id: string;
  displayName: string | null;
  userName: string;
  bio: string | null;
  customLink: string | null;
  isMale: boolean | null;
  profession: string | null;
  email: string | null;
  phoneNumber: string | null;
  profileImageUrl: string | null;
}

export type LoginOutcome =
  | { kind: "authenticated" }
  | { kind: "tenant-selection" };