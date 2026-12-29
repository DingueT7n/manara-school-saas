import { API_ROOT } from '../../../shared/api/apiConfig';
import { parsePlatformSession, isUuid, isDelegatedRole } from '../session/platformSession';
import type { Catalog, JobStorage, Monitoring, NewStaff, Plan, PlanQuota, TenantQuota, Role, Staff, Subscription, TenantList, TenantUsers, UsageTrend } from './contracts';
import type { TenantHealth, LifecycleEvent, LifecycleRequest, PlanInput, SubscriptionInput, SubscriptionUpdate, PlanQuotaInput, TenantQuotaInput, ProvisioningJob, OutboxHealth, HostAudit, Diagnostics, SignupInput, SignupResult, ProvisioningStatus, ProvisioningResult } from './contracts';
import type { Tenant, PlatformPage, SchoolOperationPage, RegistrationRequest, RegistrationCapabilities } from './contracts';
import type { LifecycleAction } from '../lifecycle';
import { platformRequest } from './transport';
const call = <T>(path: string, token: string | null, options?: Parameters<typeof platformRequest>[3]) => platformRequest<T>(API_ROOT, `/platform/${path}`, token, options);
function id(value: string) { if (!isUuid(value))
    throw new Error('معرف غير صالح.'); return value; }
function role(value: string) { if (!isDelegatedRole(value))
    throw new Error('اسم الدور غير صالح.'); return value; }
export async function platformLogin(email: string, password: string, signal?: AbortSignal) {
    return parsePlatformSession(await call<unknown>('identity/login/email', null, { method: 'POST', body: { email: email.trim().toLowerCase(), password }, signal }));
}
export const platformLogout = (token: string) => call<void>('identity/logout', token, { method: 'POST' });
export function createPlatformApi(token: string) {
    const get = <T>(path: string, signal: AbortSignal) => call<T>(path, token, { signal });
    return {
        tenantHealth: (tenant: string, s: AbortSignal) => get<TenantHealth>(`tenants/${id(tenant)}/health`, s),
        provisioningStatus: (tenant: string, s: AbortSignal) => get<ProvisioningStatus>(`tenants/${id(tenant)}/provisioning-status`, s),
        repairProvisioning: (tenant: string, body: LifecycleRequest) => call<ProvisioningResult>(`tenants/${id(tenant)}/repair`, token, { method: 'POST', body: { ...body, recreateDatabaseIfMissing: false, clearLastError: false } }),
        lifecycleEvents: (tenant: string, s: AbortSignal) => get<LifecycleEvent[]>(`tenants/${id(tenant)}/lifecycle-events`, s),
        transition: (tenant: string, action: LifecycleAction, body: LifecycleRequest) => call<unknown>(`tenants/${id(tenant)}/${action}`, token, { method: 'POST', body: action === 'restore' ? { ...body, recreateDatabaseIfMissing: false } : body }),
        signup: async (body: SignupInput): Promise<SignupResult> => {
            const result = await call<SignupResult>('onboarding/signup', token, { method: 'POST', body });
            // Never adopt the tenant-scoped Auth returned by onboarding.
            if (!result || !isUuid(result.tenantId) || result.tenantIdentifier !== body.tenantIdentifier) throw { isAxiosError: true, config: { method: 'POST' } };
            return { tenantId: result.tenantId, tenantIdentifier: result.tenantIdentifier, tenantName: result.tenantName, isolatedDb: result.isolatedDb };
        },
        savePlan: (body: PlanInput, planId?: string) => call<Plan>(planId ? `plans/${id(planId)}` : 'plans', token, { method: planId ? 'PUT' : 'POST', body }),
        createSubscription: (body: SubscriptionInput) => call<Subscription>('subscriptions', token, { method: 'POST', body }),
        updateSubscription: (subscriptionId: string, body: SubscriptionUpdate) => call<Subscription>(`subscriptions/${id(subscriptionId)}`, token, { method: 'PUT', body }),
        planQuotas: (planId: string, s: AbortSignal) => get<PlanQuota[]>(`quotas/plans/${id(planId)}`, s),
        tenantQuotas: (tenantId: string, s: AbortSignal) => get<TenantQuota[]>(`quotas/tenants/${id(tenantId)}`, s),
        savePlanQuota: (planId: string, body: PlanQuotaInput) => call<PlanQuota>(`quotas/plans/${id(planId)}`, token, { method: 'POST', body }),
        saveTenantQuota: (tenantId: string, body: TenantQuotaInput) => call<TenantQuota>(`quotas/tenants/${id(tenantId)}`, token, { method: 'POST', body }),
        provisioningJobs: (s: AbortSignal) => get<ProvisioningJob[]>('jobs?take=100', s),
        outboxHealth: (s: AbortSignal) => get<OutboxHealth>('outbox/health', s),
        audit: (s: AbortSignal) => get<HostAudit[]>('ops/audit?take=100', s),
        diagnostics: (s: AbortSignal) => get<Diagnostics>('ops/diagnostics/bundle', s),
        tenants: (s: AbortSignal) => get<TenantList>('tenants', s),
        tenantsPage: (page: number, pageSize: number, search: string, s: AbortSignal) => get<PlatformPage<Tenant>>(`tenants/page?${new URLSearchParams({page:String(page),pageSize:String(pageSize),search})}`, s),
        monitoring: (tenant: string, s: AbortSignal) => get<Monitoring>(`tenants/${id(tenant)}/monitoring`, s),
        users: (tenant: string, page: number, s: AbortSignal) => get<TenantUsers>(`tenants/${id(tenant)}/monitoring/users?page=${page}&pageSize=25`, s),
        trends: (tenant: string, days: number, s: AbortSignal) => get<UsageTrend[]>(`tenants/${id(tenant)}/monitoring/usage-trends?days=${days}&bucketDays=${days === 90 ? 7 : 1}`, s),
        storage: (s: AbortSignal) => call<JobStorage>('jobs/storage', token, { signal: s, acceptUnavailable: true }),
        plans: (s: AbortSignal) => get<Plan[]>('plans', s), subscriptions: (s: AbortSignal) => get<Subscription[]>('subscriptions', s),
        access: async (s: AbortSignal) => { const [catalog, roles] = await Promise.all([get<Catalog>('access/catalog', s), get<Role[]>('access/roles', s)]); return { catalog, roles }; },
        staff: (page: number, s: AbortSignal) => get<Staff[]>(`access/users?page=${page}&pageSize=25`, s),
        staffPage: (page: number, pageSize: number, search: string, s: AbortSignal) => get<PlatformPage<Staff>>(`access/users/page?${new URLSearchParams({ page: String(page), pageSize: String(pageSize), search })}`, s),
        schoolOperations: (page: number, pageSize: number, tenantId: string, kind: string, status: string, signal: AbortSignal) => {
            const q = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
            if (tenantId) q.set('tenantId', id(tenantId)); if (kind) q.set('kind', kind); if (status) q.set('status', status);
            return call<SchoolOperationPage>(`school-operations?${q}`, token, { signal, acceptUnavailable: true });
        },
        registrationCapabilities: (s: AbortSignal) => get<RegistrationCapabilities>('registration-requests/capabilities', s),
        registrations: (page: number, pageSize: number, status: string, search: string, s: AbortSignal) => {
            const q = new URLSearchParams({ page: String(page), pageSize: String(pageSize), search }); if (status) q.set('status', status);
            return get<PlatformPage<RegistrationRequest>>(`registration-requests/page?${q}`, s);
        },
        registration: (requestId: string, s: AbortSignal) => get<RegistrationRequest>(`registration-requests/${id(requestId)}`, s),
        approveRegistration: (requestId: string, reviewNotes: string) => call<unknown>(`registration-requests/${id(requestId)}/approve`, token, { method: 'POST', body: { reviewNotes } }),
        changeRegistrationStatus: (requestId: string, status: number, reviewNotes: string) => call<RegistrationRequest>(`registration-requests/${id(requestId)}/status`, token, { method: 'PATCH', body: { status, reviewNotes } }),
        sendRegistrationEmail: (requestId: string) => call<unknown>(`registration-requests/${id(requestId)}/email`, token, { method: 'POST' }),
        createRole: (name: string, permissions: string[]) => call<void>('access/roles', token, { method: 'POST', body: { name: role(name), permissions } }),
        updateRole: (name: string, permissions: string[]) => call<void>(`access/roles/${role(name)}/permissions`, token, { method: 'PUT', body: { permissions } }),
        createStaff: (body: NewStaff) => call<string>('access/users', token, { method: 'POST', body: { ...body, role: role(body.role) } }),
        assignRole: (user: string, name: string) => call<void>(`access/users/${id(user)}/role`, token, { method: 'PUT', body: { role: role(name) } }),
    };
}
export type PlatformApi = ReturnType<typeof createPlatformApi>;
