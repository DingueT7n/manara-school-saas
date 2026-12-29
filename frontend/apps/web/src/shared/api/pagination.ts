import api, { type ViewerRequestConfig } from "./api";
import { authStorage } from "../session/authStorage";
import type { CursorPagedResponse } from "../contracts/index";

export function addCursorPagination(
  url: string,
  pageSize: number,
  cursor?: string | null,
  includeTotalCount = false,
): string {
  const [path, query = ""] = url.split("?", 2);
  const params = new URLSearchParams(query);
  params.set("pageSize", String(pageSize));
  if (cursor) params.set("cursor", cursor);
  else params.delete("cursor");
  if (includeTotalCount) params.set("includeTotalCount", "true");
  else params.delete("includeTotalCount");
  return `${path}?${params.toString()}`;
}

/**
 * Loads a bounded collection that is genuinely needed as reference data
 * (for example groups in a select). The hard item cap prevents accidental
 * unbounded browser requests when a tenant grows unexpectedly.
 */
export async function getCursorCollection<T>(
  url: string,
  options: { pageSize?: number; maxItems?: number; signal?: AbortSignal } = {},
): Promise<T[]> {
  const pageSize = Math.min(Math.max(options.pageSize ?? 100, 1), 100);
  const maxItems = Math.max(options.maxItems ?? 1000, pageSize);
  const items: T[] = [];
  let cursor: string | null = null;
  const seenCursors = new Set<string>();
  const viewer = authStorage.viewerKey();
  if (!viewer) throw new Error("No active session.");

  do {
    const requestUrl = addCursorPagination(
      url,
      Math.min(pageSize, maxItems - items.length),
      cursor,
      false,
    );
    const config: ViewerRequestConfig = { signal: options.signal, expectedViewer: viewer };
    const page: CursorPagedResponse<T> = (await api.get<CursorPagedResponse<T>>(requestUrl, config)).data;

    items.push(...page.items);
    cursor = page.hasNextPage ? page.nextCursor : null;
    if (cursor) {
      if (seenCursors.has(cursor)) throw new Error("تعذر إكمال تحميل البيانات. حاول مجدداً.");
      seenCursors.add(cursor);
    }
  } while (cursor && items.length < maxItems);

  return items.slice(0, maxItems);
}