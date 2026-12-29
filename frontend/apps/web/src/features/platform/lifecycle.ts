export const LIFECYCLE_ACTIONS = {
  Active: ['suspend', 'lock', 'archive'], Trial: ['activate', 'suspend', 'lock', 'archive'],
  Suspended: ['unsuspend', 'lock', 'archive'], Locked: ['unlock', 'archive'],
  Provisioning: ['lock'], SoftDeleted: ['restore'],
} as const;
export type LifecycleAction = typeof LIFECYCLE_ACTIONS[keyof typeof LIFECYCLE_ACTIONS][number];
export const actionLabels: Record<LifecycleAction, string> = {
  activate: 'تفعيل', suspend: 'تعليق', unsuspend: 'إلغاء التعليق', lock: 'قفل', unlock: 'فتح القفل', archive: 'أرشفة', restore: 'استعادة',
};
export function lifecycleActions(status: string, provisioningComplete: boolean, databaseDropped: boolean): readonly LifecycleAction[] {
  const actions = Object.hasOwn(LIFECYCLE_ACTIONS, status) ? LIFECYCLE_ACTIONS[status as keyof typeof LIFECYCLE_ACTIONS] : [];
  return actions.filter(a => !(['activate','unsuspend','unlock','restore'].includes(a) && (!provisioningComplete || databaseDropped)));
}
export function validReason(value: string) { return value.trim().length > 0 && value.trim().length <= 500; }
export function lifecyclePayload(reason: string, version: string, key: string) {
  if (!validReason(reason) || !Number.isFinite(Date.parse(version)) || !key) throw new Error('بيانات العملية غير صالحة.');
  // Preserve the server timestamp exactly, including sub-millisecond precision.
  return { reason: reason.trim(), expectedUpdatedUtc: version, idempotencyKey: key };
}

export function canRepair(status: string, complete: boolean, databaseDropped: boolean, latestStatus: string | null) {
  return !complete && !databaseDropped && ['Provisioning','Locked'].includes(status) && latestStatus === 'Failed';
}
