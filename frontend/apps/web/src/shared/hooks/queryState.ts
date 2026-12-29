export type QueryState<T> = { key: string; data: T | null; error: string; loading: boolean };

export function visibleQuery<T>(state: QueryState<T> | null, key: string | null): QueryState<T> {
  if (key !== null && state?.key === key) return state;
  return { key: key ?? "", data: null, error: "", loading: key !== null };
}
