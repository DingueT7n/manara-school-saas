import { useState } from "react";
import type { PlatformApi } from "../api/platformApi";
import { PlatformPagination } from "../components/PlatformPagination";
import { PlatformTable, date } from "../components/PlatformTable";
import { usePlatformQuery } from "../components/usePlatformQuery";
import { QueryFeedback } from "../../../shared/ui/QueryFeedback";

export function RegistrationRequestsPage({api}: {api: PlatformApi}) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [search, setSearch] = useState("");
  const query = usePlatformQuery(api, `${page}:${size}:${search}`,
    signal => api.registrations(page, size, "", search, signal));
  return <section className="pf-panel">
    <h2>طلبات التسجيل</h2>
    <form className="pf-actions" onSubmit={event => {
      event.preventDefault();
      setSearch(String(new FormData(event.currentTarget).get("school")).trim());
      setPage(1);
    }}>
      <label>اسم المدرسة <input name="school" type="search" maxLength={150}/></label>
      <button>بحث</button>
    </form>
    <QueryFeedback {...query} onRetry={query.reload}/>
    {query.data && <>
      <PlatformTable headers={["المرجع","المدرسة","المدينة","الحالة","تاريخ الطلب"]}
        rows={query.data.items.map(row => [row.reference,row.schoolName,row.city,row.status,date(row.submittedAtUtc)])}/>
      <PlatformPagination page={page} pageSize={size} total={query.data.total} onPage={setPage}
        onSize={n => {setSize(n); setPage(1);}}/>
    </>}
  </section>;
}
