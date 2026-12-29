import { useEffect, useMemo, useState } from "react";
import { DataTable } from "../../../shared/ui/DataTable";
import api from "../../../shared/api/api";
import { AuditLogEntry, AuditLogListResponse } from "../../../shared/contracts/index";
import { getApiErrorMessage } from "../../../shared/api/apiErrors";

const ENTITIES = [
  "",
  "Student",
  "Teacher",
  "Group",
  "Session",
  "Attendance",
  "StudentQuranProgress",
  "TeachingSessionQuranTarget",
  "StudentDisciplineRecord",
  "Exam",
  "Fee",
  "User",
  "SchoolConfig",
];

const actionClasses: Record<string, string> = {
  CREATE: "bg",
  UPDATE: "bo",
  UPDATE_ROLE: "bo",
  DELETE: "br",
  CHANGE_PASSWORD: "bgy",
};

export default function AuditLog() {
  const [entity, setEntity] = useState("");
  const [username, setUsername] = useState("");
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [pageSize, setPageSize] = useState(50);

  const baseParams = useMemo(() => {
    const params = new URLSearchParams({ limit: String(pageSize), includeTotalCount: "true" });
    if (entity) params.set("entity", entity);
    if (username.trim()) params.set("username", username.trim());
    return params;
  }, [entity, pageSize, username]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const response = await api.get<AuditLogListResponse>(
          `/audit?${baseParams.toString()}`,
          { signal: controller.signal },
        );
        setLogs(response.data.data);
        setNextCursor(response.data.nextCursor);
        setHasNextPage(response.data.hasNextPage);
        setTotalCount(response.data.totalCount);
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setError(getApiErrorMessage(requestError, "تعذر تحميل سجل العمليات"));
          setLogs([]);
          setNextCursor(null);
          setHasNextPage(false);
          setTotalCount(null);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [baseParams]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;

    const params = new URLSearchParams(baseParams);
    params.set("cursor", nextCursor);
    params.delete("includeTotalCount");
    setLoadingMore(true);
    setError("");

    try {
      const response = await api.get<AuditLogListResponse>(`/audit?${params.toString()}`);
      setLogs((previous) => {
        const known = new Set(previous.map((item) => item.id));
        return [...previous, ...response.data.data.filter((item) => !known.has(item.id))];
      });
      setNextCursor(response.data.nextCursor);
      setHasNextPage(response.data.hasNextPage);
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, "تعذر تحميل المزيد من العمليات"));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="page act">
      <div className="bg-row">
        <select value={entity} onChange={(event) => setEntity(event.target.value)}>
          <option value="">كل الجداول</option>
          {ENTITIES.filter(Boolean).map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          عدد الصفوف
          <select value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}>
            {[25, 50, 100, 200, 400].map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <input
          placeholder="🔍 بحث ببريد المستخدم..."
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          style={{ width: 240 }}
        />
      </div>

      {error && <div className="alert aw">⚠️ {error}</div>}
      {totalCount !== null && !loading && (
        <div style={{ marginBottom: 10, color: "var(--muted)", fontSize: 12 }}>
          إجمالي العمليات المطابقة: {totalCount.toLocaleString("ar-DZ")}
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: "center", padding: 40, color: "var(--muted)" }}>
          جاري التحميل...
        </div>
      ) : (
        <>
          <DataTable headers={["التاريخ", "المستخدم", "العملية", "الحالة", "الجدول", "المعرف", "التفاصيل", "المسار"]}>
            {logs.length ? logs.map((log) => (
              <tr key={log.id}>
                <td style={{ whiteSpace: "nowrap" }}>{new Date(log.createdAtUtc).toLocaleString("ar-DZ")}</td>
                <td><strong>{log.username || "—"}</strong></td>
                <td><span className={`b ${actionClasses[log.action] || "bgy"}`}>{log.action}</span></td>
                <td><span className={`b ${log.succeeded ? "bg" : "br"}`} title={log.failureReason || undefined}>{log.succeeded ? "ناجحة" : "فشلت"}</span></td>
                <td><span className="b bb">{log.entity}</span></td>
                <td>{log.entityId || "—"}</td>
                <td
                  title={log.details || undefined}
                  style={{ maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", direction: "ltr" }}
                >
                  {log.details || "—"}
                </td>
                <td style={{ direction: "ltr", whiteSpace: "nowrap" }}>{log.endpoint || "—"}</td>
              </tr>
            )) : (
              <tr>
                <td colSpan={8} style={{ textAlign: "center", color: "var(--muted)", padding: 28 }}>
                  لا توجد عمليات مسجلة بعد
                </td>
              </tr>
            )}
          </DataTable>

          {hasNextPage && (
            <div style={{ display: "flex", justifyContent: "center", marginTop: 12 }}>
              <button className="btn btn-o" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? "جارٍ التحميل..." : "تحميل المزيد"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}