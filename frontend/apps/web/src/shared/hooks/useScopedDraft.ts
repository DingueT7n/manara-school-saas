import { useEffect, useState } from "react";
import { visibleDraft, type ScopedDraft } from "./scopedDraft";

/** An editable snapshot is valid only for its exact selection and server snapshot. */
export function useScopedDraft<T, S>(key: string, source: S, initial: T) {
  const [draft, setDraft] = useState<ScopedDraft<T, S> | null>(null);
  const dirty = draft?.key === key && draft.source === source;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const value = visibleDraft(draft, key, source, initial);
  const update = (change: (previous: T) => T) => setDraft(previous => ({
    key, source, value: change(visibleDraft(previous, key, source, initial)),
  }));
  const reset = () => setDraft(null);
  return { value, dirty, update, reset };
}
