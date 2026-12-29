import { useEffect, useRef, useState } from 'react';
import { getApiErrorMessage } from '../../../shared/api/apiErrors';
import type { PlatformApi } from '../api/platformApi';
type Result<T> = {
    api: PlatformApi;
    key: string;
    revision: number;
    data: T | null;
    error: string;
};
export function usePlatformQuery<T>(api: PlatformApi, key: string | null, load: (signal: AbortSignal) => Promise<T>) {
    const [revision, setRevision] = useState(0);
    const [result, setResult] = useState<Result<T> | null>(null);
    const loader = useRef(load);
    loader.current = load;
    useEffect(() => {
        if (key === null)
            return;
        const abort = new AbortController();
        let active = true;
        const fetchData = loader.current;
        void Promise.resolve().then(() => fetchData(abort.signal)).then(data => { if (active)
            setResult({ api, key, revision, data, error: '' }); }, error => { if (active)
            setResult({ api, key, revision, data: null, error: getApiErrorMessage(error) }); });
        return () => { active = false; abort.abort(); };
    }, [api, key, revision]);
    const current = result?.api === api && result.key === key && result.revision === revision ? result : null;
    return { data: current?.data ?? null, error: current?.error ?? '', loading: key !== null && !current, reload: () => setRevision(x => x + 1) };
}
