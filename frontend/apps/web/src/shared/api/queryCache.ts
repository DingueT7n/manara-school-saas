import type { AxiosInstance } from "axios";
import { captureViewer } from "./viewerRequest";
import { authStorage } from "../session/authStorage";

type CacheEntry<T> = {
  value?: T;
  expiresAt: number;
  pending?: Promise<T>;
};

const cache = new Map<string, CacheEntry<unknown>>();
const clientIds = new WeakMap<AxiosInstance, number>();
let nextClientId = 1;
const MAX_ENTRIES = 400;

function pruneCache(): void {
  for (const [key, entry] of cache) {
    if (!entry.pending && (entry.expiresAt <= Date.now() || cache.size > MAX_ENTRIES)) cache.delete(key);
  }
}

function clientId(client: AxiosInstance): number {
  const existing = clientIds.get(client);
  if (existing) return existing;
  const created = nextClientId++;
  clientIds.set(client, created);
  return created;
}

function tenantPrefix(): string {
  return authStorage.viewerKey() || "anonymous";
}

export function tenantQueryKey(client: AxiosInstance, key: string): string {
  return `${tenantPrefix()}|${clientId(client)}|${key}`;
}

export async function getCachedValue<T>(
  key: string,
  loader: () => Promise<T>,
  staleTimeMs: number,
  force = false,
): Promise<T> {
  const now = Date.now();
  const existing = cache.get(key) as CacheEntry<T> | undefined;

  if (!force && existing?.value !== undefined && existing.expiresAt > now) {
    cache.delete(key);
    cache.set(key, existing);
    return existing.value;
  }
  if (!force && existing?.pending) return existing.pending;

  const pending = loader()
    .then((value) => {
      // A forced refresh can supersede an older in-flight request. Only the
      // currently registered promise may publish into the cache, otherwise a
      // slower stale response could overwrite the newer value.
      if (cache.get(key)?.pending === pending) {
        cache.delete(key);
        cache.set(key, { value, expiresAt: Date.now() + Math.max(0, staleTimeMs) });
        pruneCache();
      }
      return value;
    })
    .catch((error) => {
      if (cache.get(key)?.pending === pending) cache.delete(key);
      throw error;
    });

  cache.set(key, {
    value: force ? undefined : existing?.value,
    expiresAt: force ? 0 : existing?.expiresAt ?? 0,
    pending,
  });
  return pending;
}

export async function getCachedRequest<T>(
  client: AxiosInstance,
  url: string,
  staleTimeMs = 60_000,
  force = false,
): Promise<T> {
  const config = captureViewer();
  const key = tenantQueryKey(client, `GET:${url}`);
  const data = await getCachedValue(
    key,
    async () => (await client.get<T>(url, config)).data,
    staleTimeMs,
    force,
  );
  if (authStorage.viewerKey() !== config.expectedViewer) throw new Error("Session changed during cached request.");
  return data;
}

export function invalidateTenantQueries(match?: string): void {
  const prefix = `${tenantPrefix()}|`;
  for (const key of cache.keys()) {
    if (key.startsWith(prefix) && (!match || key.includes(match))) cache.delete(key);
  }
}

export function clearAllQueryCache(): void {
  cache.clear();
}
