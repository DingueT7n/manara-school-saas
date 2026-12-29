import { useState } from "react";
import type { PlatformApi } from "../api/platformApi";
import { PlatformPagination } from "../components/PlatformPagination";
import { PlatformTable, date } from "../components/PlatformTable";
import { usePlatformQuery } from "../components/usePlatformQuery";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";

export function SchoolOperationsPage({api, tenantId = ""}: {api: PlatformApi; tenantId?: string}) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const query = usePlatformQuery(api, `${tenantId}:${page}:${size}`,
    signal => api.schoolOperations(page, size, tenantId, "", "", signal));
  return <section className="pf-panel">
    <h2>عمليات المدارس</h2>
    <QueryFeedback {...query} onRetry={query.reload}/>
    {query.data && (query.data.enabled ? <>
      <PlatformTable headers={["المدرسة","العملية","الحالة","الإنشاء","الانتهاء"]}
        rows={query.data.items.map(row => [row.tenantIdentifier,row.kind,row.status,date(row.createdUtc),date(row.finishedUtc)])}/>
      <PlatformPagination page={page} pageSize={size} total={query.data.total} onPage={setPage}
        onSize={n => {setSize(n); setPage(1);}}/>
    </> : <p>خدمة العمليات غير مفعلة.</p>)}
  </section>;
}
