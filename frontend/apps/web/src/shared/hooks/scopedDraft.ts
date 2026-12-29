export type ScopedDraft<T, S> = { key: string; source: S; value: T };

export function visibleDraft<T, S>(draft: ScopedDraft<T, S> | null, key: string, source: S, initial: T): T {
  return draft?.key === key && draft.source === source ? draft.value : initial;
}

export function canEditLoadedData(...queries: { data: unknown; loading: boolean; error: string }[]): boolean {
  return queries.every(query => query.data != null && !query.loading && !query.error);
}
