import { useApi } from "../../../shared/hooks/useApi";
import type { SchoolDashboard } from "../../../shared/contracts/index";
import { Overview } from "../Overview";

export default function Dashboard() {
  const {data, loading, error, refetch} = useApi<SchoolDashboard>("/dashboard/overview", {staleTimeMs: 30_000});
  return <div className="page act" aria-busy={loading}>
    {error && <div className="alert aw" role="alert">{error} <button type="button" className="btn btn-o" disabled={loading} onClick={() => void refetch()}>إعادة المحاولة</button></div>}
    {!data && loading && <p className="card empty-state" role="status">جارٍ تحميل لوحة المدرسة…</p>}
    {data && <Overview data={data}/>}
  </div>;
}
