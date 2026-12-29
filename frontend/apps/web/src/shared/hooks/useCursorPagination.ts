import { getCachedRequest } from "../api/queryCache";
import { useCurrentRefetch } from "./useCurrentRefetch";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AxiosInstance } from "axios";
import api from "../api/api";
import { getApiErrorMessage } from "../api/apiErrors";
import { addCursorPagination } from "../api/pagination";
import type { CursorPagedResponse } from "../contracts/index";

import { visibleQuery, type QueryState } from "./queryState";

type CursorState = { key: string; stack: Array<string | null> };

export const TABLE_PAGE_SIZE_OPTIONS = [25, 50, 100, 200, 400] as const;
export type TablePageSize = typeof TABLE_PAGE_SIZE_OPTIONS[number];

function normalizeTablePageSize(value: number): TablePageSize {
  return TABLE_PAGE_SIZE_OPTIONS.includes(value as TablePageSize)
    ? value as TablePageSize
    : 25;
}

export function useCursorPagination<T>(
  url: string | null,
  initialPageSize = 25,
  client: AxiosInstance = api,
  includeTotalCount = false,
) {
  const [pageSize, setPageSizeState] = useState<TablePageSize>(() => normalizeTablePageSize(initialPageSize));
  const queryKey = `${url ?? ""}|${pageSize}`;
  const [cursorState, setCursorState] = useState<CursorState>({ key: queryKey, stack: [null] });
  const [state, setState] = useState<QueryState<CursorPagedResponse<T>> | null>(null);
  const [count, setCount] = useState<{ key: string; value: number } | null>(null);
  const requestVersion = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const activeStack = cursorState.key === queryKey ? cursorState.stack : [null];
  const currentCursor = activeStack[activeStack.length - 1] ?? null;

  useEffect(() => {
    if (cursorState.key !== queryKey) {
      setCursorState({ key: queryKey, stack: [null] });
      setCount(null);
    }
  }, [cursorState.key, queryKey]);

  const requestUrl = useMemo(() => url
    ? addCursorPagination(url, pageSize, currentCursor, includeTotalCount && currentCursor === null)
    : null, [currentCursor, includeTotalCount, pageSize, url]);

  const { data, loading, error } = visibleQuery<CursorPagedResponse<T>>(state, requestUrl);
  const totalCount = count?.key === queryKey ? count.value : null;

  const fetchData = useCallback(async (force = true) => {
    const version = ++requestVersion.current;
    abortRef.current?.abort();
    if (!requestUrl) {
      setState(null); setCount(null); return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setState(previous => ({ ...visibleQuery(previous, requestUrl), loading: true, error: "" }));
    try {
      const response = await getCachedRequest<CursorPagedResponse<T>>(client, requestUrl, 15_000, force);
      if (controller.signal.aborted || requestVersion.current !== version) return;
      setState({ key: requestUrl, data: response, error: "", loading: false });
      if (typeof response.totalCount === "number") setCount({ key: queryKey, value: response.totalCount });
    } catch (requestError) {
      if (controller.signal.aborted || requestVersion.current !== version) return;
      setState(previous => ({ ...visibleQuery(previous, requestUrl), loading: false, error: getApiErrorMessage(requestError, "تعذر تحميل البيانات") }));
    }
  }, [client, queryKey, requestUrl]);

  useEffect(() => {
    void fetchData(false);
    return () => { requestVersion.current += 1; abortRef.current?.abort(); };
  }, [fetchData]);

  const refetch = useCurrentRefetch(fetchData);

  const nextPage = useCallback(() => {
    if (loading || !data?.hasNextPage || !data.nextCursor) return;
    setCursorState((previous) => ({ key: queryKey, stack: [...(previous.key === queryKey ? previous.stack : [null]), data.nextCursor] }));
  }, [data, loading, queryKey]);

  const previousPage = useCallback(() => {
    setCursorState((previous) => {
      const stack = previous.key === queryKey ? previous.stack : [null];
      return { key: queryKey, stack: stack.length > 1 ? stack.slice(0, -1) : stack };
    });
  }, [queryKey]);

  const setPageSize = useCallback((value: number) => {
    const normalized = normalizeTablePageSize(value);
    setPageSizeState(normalized);
  }, []);

  return {
    data, items: data?.items ?? [], totalCount, loading, error, refetch,
    page: activeStack.length, pageSize, setPageSize,
    hasNextPage: data?.hasNextPage ?? false,
    canPrevious: activeStack.length > 1, nextPage, previousPage,
  };
}
