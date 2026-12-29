import { useCallback, useRef, useState } from "react";

/** State disables controls; the ref also closes the same-render double-click window. */
export function useExclusiveAction() {
  const active = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (action: () => Promise<void>) => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    try { await action(); }
    finally { active.current = false; setBusy(false); }
  }, []);
  return { busy, run };
}
