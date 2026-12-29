import { useCurrentRefetch } from "./useCurrentRefetch";
import { useCallback, useEffect, useRef, useState } from "react";
import { getApiErrorMessage } from "../api/apiErrors";
import { getCursorCollection } from "../api/pagination";
import { getCachedValue, tenantQueryKey } from "../api/queryCache";
import api from "../api/api";
import { visibleQuery, type QueryState } from "./queryState";

export function useCursorCollection<T>(url: string | null,
  options: { pageSize?: number; maxItems?: number; staleTimeMs?: number } = {}) {
  const [state, setState] = useState<QueryState<T[]> | null>(null);
  const version = useRef(0);
  const pageSize = options.pageSize ?? 100;
  const maxItems = options.maxItems ?? 1000;
  const staleTimeMs = options.staleTimeMs ?? 5 * 60_000;
  const key = url ? `${url}|${pageSize}|${maxItems}` : null;
  const fetchData = useCallback(async (force = true) => {
    const current = ++version.current;
    if (!url || !key) { setState(null); return; }
    setState(previous => ({ ...visibleQuery(previous, key), loading: true, error: "" }));
    try {
      const data = await getCachedValue(tenantQueryKey(api, `COLLECTION:${key}`),
        () => getCursorCollection<T>(url, { pageSize, maxItems }), staleTimeMs, force);
      if (version.current === current) setState({ key, data, error: "", loading: false });
    } catch (error) {
      if (version.current === current) setState(previous => ({ ...visibleQuery(previous, key), loading: false,
        error: getApiErrorMessage(error, "تعذر تحميل البيانات المرجعية") }));
    }
  }, [key, maxItems, pageSize, staleTimeMs, url]);
  useEffect(() => { void fetchData(false); return () => { version.current += 1; }; }, [fetchData]);
  const refetch = useCurrentRefetch(fetchData);
  const { data, loading, error } = visibleQuery<T[]>(state, key);
  return { data, loading, error, refetch };
}
