export interface Tenant {
    id: string;
    identifier: string;
    name: string;
    status: string;
    isIsolated: boolean;
    region: string | null;
    createdAt: string;
}
export interface TenantList {
    items: Tenant[];
    total: number;
}
export interface Monitoring {
    tenantId: string;
    observedAtUtc: string;
    users: number;
    files: number;
    logicalStorageBytes: number;
    students: number;
    teachers: number;
    groups: number;
    teachingSessions: number;
    exams: number;
    attendanceRecords: number;
}
export interface TenantUsers {
    tenantId: string;
    page: number;
    pageSize: number;
    total: number;
    items: {
        id: string;
        email: string | null;
        fullName: string;
        status: string;
    }[];
}
export interface UsageTrend {
    metricKey: string;
    bucketStartUtc: string;
    bucketEndUtc: string;
    usage: number;
}
export interface Role {
    name: string;
    permissions: string[];
    isAdministrator: boolean;
}
export interface Staff {
    id: string;
    email: string | null;
    userName: string | null;
    roles: string[];
}
export interface Catalog {
    permissions: string[];
    builtInRoles: Record<string, string[]>;
}
export interface JobStorage {
    provider: string;
    observedAtUtc: string;
    storageAvailable: boolean | null;
    incomingRows: number | null;
    outgoingRows: number | null;
    deadLetterRows: number | null;
}
export interface Plan {
    id: string;
    code: string;
    name: string;
    monthlyPrice: number;
    maxUsers: number;
    allowIsolatedDb: boolean;
    requestsPerMinute: number;
    burstRequests: number;
    jobRetryLimit: number;
}
export interface Subscription {
    id: string;
    tenantId: string;
    planId: string;
    startedAt: string;
    endsAt: string | null;
    isActive: boolean;
    plan: Plan | null;
}
export interface NewStaff {
    email: string;
    password: string;
    fullName: string;
    role: string;
}
export interface PlanQuota {
    planId: string;
    metricKey: string;
    limit: number;
    windowSeconds: number | null;
    description: string | null;
}
export interface TenantQuota {
    tenantId: string;
    metricKey: string;
    overrideLimit: number;
    reason: string | null;
    expiresUtc: string | null;
}

export interface TenantHealth {
  tenantId: string; identifier: string; status: string; placement: string; region: string | null;
  canLogin: boolean; canReadWrite: boolean; canRunJobs: boolean; provisioningComplete: boolean;
  lastProvisioningError: string | null; lastAppliedMigration: string | null; updatedAtUtc: string;
  lastLifecycleEventAtUtc: string | null; lastLifecycleReason: string | null; databaseDroppedAtUtc: string | null;
}
export interface LifecycleEvent { id: string; fromStatus: string | null; toStatus: string; reason: string | null; actorEmail: string | null; occurredUtc: string }
export interface LifecycleRequest { reason: string; idempotencyKey: string; expectedUpdatedUtc: string }
export type PlanInput = Omit<Plan, 'id'>;
export interface SubscriptionInput { tenantId: string; planId: string; startedAt: null; endsAt: string | null }
export interface SubscriptionUpdate { planId: string; endsAt: string | null }
export interface PlanQuotaInput { metricKey: string; limit: number; windowSeconds: number | null; description: string | null }
export interface TenantQuotaInput { metricKey: string; overrideLimit: number; reason: string; expiresUtc: string | null }
export interface ProvisioningJob { jobId: string; jobType: string; jobStatus: string; tenantId: string; tenantIdentifier: string; reason: string | null; failureReason: string | null; startedUtc: string; completedUtc: string | null; safeNoOp: boolean }
export interface OutboxHealth { generatedUtc: string; pendingCount: number; readyToRetryCount: number; deadLetteredCount: number; tenantBacklogs: { tenantId: string; tenantIdentifier: string; pendingCount: number; readyToRetryCount: number; deadLetteredCount: number; oldestPendingCreatedAtUtc: string | null }[] }
export interface HostAudit { id: string; tenantId: string | null; actorEmail: string | null; action: string; resource: string; succeeded: boolean; occurredUtc: string; correlationId: string | null }
export interface Diagnostics { utc: string; environment: string; application: { name: string; version: string }; health: { status: string; entries: { name: string; status: string; durationMs: number }[] } }
export interface SignupInput { tenantIdentifier: string; tenantName: string; isolatedDb: boolean; requestedDatabaseName: null; region: string | null; adminEmail: string; adminPassword: string; adminFirstName: string; adminLastName: string }
export interface SignupResult { tenantId: string; tenantIdentifier: string; tenantName: string; isolatedDb: boolean }

export interface ProvisioningStep { stepName: string; status: string; attemptCount: number | null; lastAttemptUtc: string | null; completedUtc: string | null }
export interface ProvisioningResult { jobId: string; tenantId: string; status: string; safeNoOp: boolean; steps: ProvisioningStep[] }
export interface ProvisioningStatus { tenantId: string; tenantStatus: string; provisioningCompleted: boolean; latestJob: ProvisioningResult | null; currentSteps: ProvisioningStep[]; generatedUtc: string }

export interface PlatformPage<T> { items: T[]; page: number; pageSize: number; total: number }
export interface SchoolOperationRow {
    id: string; tenantId: string; tenantIdentifier: string; kind: string; status: string;
    createdUtc: string; startedUtc: string | null; finishedUtc: string | null; expiresUtc: string;
}
export interface SchoolOperationPage extends PlatformPage<SchoolOperationRow> { enabled: boolean; storageAvailable: boolean }
export interface RegistrationRequest {
    id: string; reference: string; schoolName: string; managerName: string; email: string; phone: string;
    city: string | null; estimatedStudents: number | null; message: string | null; preferredLanguage: string;
    source: string; status: number | string; submittedAtUtc: string; updatedAtUtc: string;
    reviewedAtUtc: string | null; reviewedByUserId: string | null; reviewNotes: string | null;
    provisionedTenantId: string | null; lastEmailQueuedAtUtc: string | null;
}
export interface RegistrationCapabilities { enabled: boolean; emailConfigured: boolean }
