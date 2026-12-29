import { useCallback, useLayoutEffect, useRef } from "react";

export function useCurrentRefetch(fetchData: () => Promise<void>) {
  const current = useRef<(() => Promise<void>) | null>(null);
  useLayoutEffect(() => {
    current.current = fetchData;
    return () => { current.current = null; };
  }, [fetchData]);
  return useCallback(async () => { await current.current?.(); }, []);
}
