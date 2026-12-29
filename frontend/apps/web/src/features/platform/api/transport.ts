// Platform-only transport. Never uses school headers, credentials, interceptors or caches.
export function platformUrl(root: string, path: string): string {
    const [route, query, ...extra] = path.split('?');
    if (extra.length || !/^\/platform\/[A-Za-z0-9._/-]+$/.test(route) || route.split('/').some(part => part === '.' || part === '..') || route.includes('//') ||
        (query !== undefined && (!/^[A-Za-z0-9=&_+.%~-]*$/.test(query) || /%(?![0-9A-Fa-f]{2})/.test(query))))
        throw new Error('Invalid Platform API path.');
    return root.replace(/\/$/, '') + path;
}
export async function platformRequest<T>(root: string, path: string, token: string | null, options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
    body?: unknown;
    signal?: AbortSignal;
    acceptUnavailable?: boolean;
} = {}): Promise<T> {
    const method = options.method ?? 'GET';
    const url = platformUrl(root, path);
    const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': 'ar' };
    if (token)
        headers.Authorization = `Bearer ${token}`;
    if (options.body !== undefined)
        headers['Content-Type'] = 'application/json';
    const controller = new AbortController();
    const abort = () => controller.abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted)
        abort();
    const timeout = setTimeout(abort, 30000);
    try {
        const response = await fetch(url, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'error' });
        const raw = await response.text();
        let data: unknown;
        if (raw) {
            try {
                data = JSON.parse(raw);
            }
            catch { /* Never expose arbitrary server HTML. */ }
        }
        if (!response.ok && !(options.acceptUnavailable && response.status === 503 && data && typeof data === 'object' && 'storageAvailable' in data && data.storageAvailable === false)) {
            throw { isAxiosError: true, config: { method }, response: { status: response.status, data } };
        }
        if ((method === 'GET' || raw.length > 0) && data === undefined) {
            if (method === 'GET') throw new Error('استجابة الخادم غير صالحة.');
            // A write may have committed even if its response is malformed.
            throw { isAxiosError: true, config: { method } };
        }
        return data as T;
    }
    catch (error) {
        if (error instanceof Error && error.message === 'استجابة الخادم غير صالحة.')
            throw error;
        if (error && typeof error === 'object' && 'isAxiosError' in error)
            throw error;
        throw { isAxiosError: true, config: { method }, code: controller.signal.aborted ? 'ETIMEDOUT' : undefined };
    }
    finally {
        clearTimeout(timeout);
        options.signal?.removeEventListener('abort', abort);
    }
}
