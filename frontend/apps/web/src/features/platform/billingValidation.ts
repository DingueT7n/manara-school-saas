import type { PlanInput } from './api/contracts';
export const QUOTA_KEYS = ['quota:api_requests_per_minute','quota:api_burst_requests','quota:background_job_retries','quota:tenant_users','quota:tenant_api_keys','quota:tenant_webhooks','quota:tenant_service_principals','quota:webhook_inbound_messages_per_hour','quota:file_storage_bytes','quota:notifications_dispatched','quota:event_create','feature:advanced_reports'] as const;
export function integer(raw: string, min = 0, max = 2147483647): number {
  if (!/^-?\d+$/.test(raw.trim())) throw new Error('أدخل عدداً صحيحاً صالحاً.');
  const n = Number(raw); if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error('القيمة خارج النطاق المسموح.'); return n;
}
export function utcEnd(raw: string, after: number): string | null {
  if (!raw.trim()) return null;
  // ISO UTC only; no implicit timezone conversion or date-only interpretation.
  const v = raw.trim();
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,7})?Z$/.test(v) || !Number.isFinite(Date.parse(v)) || Date.parse(v) <= after || new Date(Date.parse(v)).toISOString().slice(0,19) !== v.slice(0,19)) throw new Error('أدخل تاريخ UTC صالحاً بعد بداية الاشتراك.');
  return v;
}
export function planInput(fields: Record<string,string>, isolated: boolean): PlanInput {
  const code = fields.code.trim().toUpperCase(), name = fields.name.trim();
  if (!code || code.length > 32 || !name || name.length > 128 || !/^\d+(?:\.\d{1,2})?$/.test(fields.monthlyPrice.trim())) throw new Error('تحقق من رمز الخطة والاسم والسعر (منزلتان عشريتان).');
  const monthlyPrice = Number(fields.monthlyPrice); if (!Number.isFinite(monthlyPrice) || monthlyPrice >= 1e12) throw new Error('السعر غير صالح.');
  return {code,name,monthlyPrice,maxUsers:integer(fields.maxUsers,0),allowIsolatedDb:isolated,requestsPerMinute:integer(fields.requestsPerMinute,1),burstRequests:integer(fields.burstRequests),jobRetryLimit:integer(fields.jobRetryLimit)};
}
