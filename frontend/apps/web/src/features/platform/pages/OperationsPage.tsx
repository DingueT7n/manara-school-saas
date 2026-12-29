import type { PlatformApi } from '../api/platformApi';
import { usePlatformQuery } from '../components/usePlatformQuery';
import { QueryFeedback } from '../../../shared/ui/QueryFeedback';
import { Metric, date, fmt } from '../components/PlatformTable';
export function OperationsPage({ api }: {
    api: PlatformApi;
}) {
    const q = usePlatformQuery(api, 'storage', api.storage);
    const d = q.data;
    return <section className="pf-panel"><div className="pf-heading"><h2>تخزين رسائل Wolverine</h2><button onClick={q.reload}>تحديث</button></div><QueryFeedback {...q} onRetry={q.reload}/>{d && <><p className="pf-muted">المزود: {d.provider} · آخر قياس: {date(d.observedAtUtc)}</p><p role="status" className={d.storageAvailable === false ? 'pf-error' : 'pf-muted'}>{d.storageAvailable === true ? 'التخزين متاح' : d.storageAvailable === false ? 'التخزين غير متاح' : 'حالة التخزين غير معروفة'}</p><div className="pf-metrics"><Metric label="الرسائل الواردة" value={fmt(d.incomingRows)}/><Metric label="الرسائل الصادرة" value={fmt(d.outgoingRows)}/><Metric label="الرسائل المعطلة" value={fmt(d.deadLetterRows)}/></div><p className="pf-muted">الأعداد تمثل سجلات التخزين وليست عدد المهام قيد التنفيذ.</p></>}</section>;
}
