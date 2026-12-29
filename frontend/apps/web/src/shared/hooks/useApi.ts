import { useCurrentRefetch } from "./useCurrentRefetch";
import { useCallback, useEffect, useRef, useState } from "react";
import api from "../api/api";
import { getApiErrorMessage } from "../api/apiErrors";
import { getCachedRequest } from "../api/queryCache";
import { visibleQuery, type QueryState } from "./queryState";

interface UseApiOptions { staleTimeMs?: number; }

export function useApi<T = unknown>(url: string | null, options: UseApiOptions = {}) {
  const [state, setState] = useState<QueryState<T> | null>(null);
  const version = useRef(0);
  const staleTimeMs = options.staleTimeMs ?? 60_000;
  const fetchData = useCallback(async (force = true) => {
    const current = ++version.current;
    if (!url) { setState(null); return; }
    setState(previous => ({ ...visibleQuery(previous, url), loading: true, error: "" }));
    try {
      const data = await getCachedRequest<T>(api, url, staleTimeMs, force);
      if (version.current === current) setState({ key: url, data, error: "", loading: false });
    } catch (error) {
      if (version.current === current) setState(previous => ({ ...visibleQuery(previous, url), loading: false,
        error: getApiErrorMessage(error, "تعذر تحميل البيانات") }));
    }
  }, [staleTimeMs, url]);
  useEffect(() => { void fetchData(false); return () => { version.current += 1; }; }, [fetchData]);
  const refetch = useCurrentRefetch(fetchData);
  const { data, loading, error } = visibleQuery<T>(state, url);
  return { data, loading, error, refetch };
}
