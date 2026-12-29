export const PLATFORM_ADMIN = 'PlatformAdmin';
export const PLATFORM_PERMISSIONS = {
    monitoring: 'platform:monitoring:read', users: 'platform:tenants:read', operations: 'platform:operations:read', registrations: 'platform:registrations:read',
} as const;
export type PlatformPermission = typeof PLATFORM_PERMISSIONS[keyof typeof PLATFORM_PERMISSIONS];
export interface PlatformSession {
    userId: string;
    email: string;
    roles: string[];
    permissions: string[];
    accessToken: string;
    expiresAt: string;
    passwordVerifiedAt: number | null;
}
export const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) && value !== '00000000-0000-0000-0000-000000000000';
export const isDelegatedRole = (value: string) => /^Platform\.[A-Za-z0-9._-]{1,71}$/.test(value);
export const isPlatformPath = (path: string) => path === '/platform' || path.startsWith('/platform/');
export function isAdministrator(session: PlatformSession) { return session.roles.includes(PLATFORM_ADMIN); }
export function canRead(session: PlatformSession, permission: PlatformPermission) { return isAdministrator(session) || session.permissions.includes(permission); }
export function recentPassword(session: PlatformSession, now = Date.now()) {
    return isAdministrator(session) && session.passwordVerifiedAt !== null && now >= session.passwordVerifiedAt * 1000 && now - session.passwordVerifiedAt * 1000 < 300000;
}
function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('استجابة تسجيل الدخول غير صالحة.');
    return value as Record<string, unknown>;
}
function strings(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []; }
export function parsePlatformSession(value: unknown, now = Date.now()): PlatformSession {
    const auth = record(value);
    const jwt = record(auth.jwtToken);
    if (auth.tenantId != null || auth.tenantIdentifier != null || typeof jwt.token !== 'string' || typeof jwt.expiresAt !== 'string' || !Number.isFinite(Date.parse(jwt.expiresAt)) || Date.parse(jwt.expiresAt) <= now || typeof auth.userId !== 'string' || !isUuid(auth.userId))
        throw new Error('هذا الحساب غير صالح لإدارة المنصة.');
    let claims: Record<string, unknown>;
    try {
        const payload = jwt.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        claims = record(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), c => c.charCodeAt(0)))));
    }
    catch {
        throw new Error('رمز جلسة المنصة غير صالح.');
    }
    const roles = strings(auth.roles);
    if (claims.token_type !== 'platform' || claims.sub !== auth.userId || ['tenantId', 'tenant', 'tid'].some(k => Object.hasOwn(claims, k)) || !roles.some(r => r === PLATFORM_ADMIN || r.startsWith('Platform.')))
        throw new Error('هذا الحساب غير صالح لإدارة المنصة.');
    const verified = typeof claims.platform_password_verified_at === 'number' || typeof claims.platform_password_verified_at === 'string' ? Number(claims.platform_password_verified_at) : NaN;
    return { userId: auth.userId, email: typeof auth.email === 'string' ? auth.email : '', roles, permissions: strings(auth.permissions), accessToken: jwt.token, expiresAt: jwt.expiresAt, passwordVerifiedAt: Number.isSafeInteger(verified) ? verified : null };
}
