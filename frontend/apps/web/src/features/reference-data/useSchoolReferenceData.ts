import { useApi } from "../../shared/hooks/useApi";
import type { SchoolReferenceData } from "../../shared/contracts/index";

export function useSchoolReferenceData(includeInactive = false, enabled = true) {
  return useApi<SchoolReferenceData>(
    enabled ? `/lookups/reference-data${includeInactive ? "?includeInactive=true" : ""}` : null,
    { staleTimeMs: 5 * 60_000 },
  );
}
