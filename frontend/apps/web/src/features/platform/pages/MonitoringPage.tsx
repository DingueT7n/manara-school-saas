import { useState } from 'react';
import type { PlatformApi } from '../api/platformApi';
import { canRead, isAdministrator, isUuid, PLATFORM_PERMISSIONS, type PlatformSession } from '../session/platformSession';
import { usePlatformQuery } from '../components/usePlatformQuery';
import { QueryFeedback } from '../../../shared/ui/QueryFeedback';
import { Metric, PlatformTable, bytes, date, fmt } from '../components/PlatformTable';
import { PlatformPagination } from '../components/PlatformPagination';
import { SchoolOperationsPage } from './SchoolOperationsPage';
function TenantDetails({ api, session, id }: {
    api: PlatformApi;
    session: PlatformSession;
    id: string;
}) {
    const [page, setPage] = useState(1);
    const [days, setDays] = useState(30);
    const monitoring = usePlatformQuery(api, id, s => api.monitoring(id, s));
    const users = usePlatformQuery(api, canRead(session, PLATFORM_PERMISSIONS.users) ? `${id}:${page}` : null, s => api.users(id, page, s));
    const trends = usePlatformQuery(api, `${id}:${days}`, s => api.trends(id, days, s));
    const quotas = usePlatformQuery(api, isAdministrator(session) ? id : null, s => api.tenantQuotas(id, s));
    const m = monitoring.data;
    return <>
    <section className="pf-panel"><div className="pf-heading"><h2>استهلاك المؤسسة</h2><button onClick={monitoring.reload}>تحديث</button></div><QueryFeedback {...monitoring} onRetry={monitoring.reload}/>
    {m && <><p className="pf-muted">آخر قياس: {date(m.observedAtUtc)} · التخزين المنطقي (وليس مساحة القرص الفعلية)</p><div className="pf-metrics">
      <Metric label="المستخدمون" value={fmt(m.users)}/><Metric label="الملفات" value={fmt(m.files)}/><Metric label="التخزين" value={bytes(m.logicalStorageBytes)}/><Metric label="الطلاب" value={fmt(m.students)}/><Metric label="المعلمون" value={fmt(m.teachers)}/><Metric label="المجموعات" value={fmt(m.groups)}/><Metric label="الحصص" value={fmt(m.teachingSessions)}/><Metric label="الاختبارات" value={fmt(m.exams)}/><Metric label="سجلات الحضور" value={fmt(m.attendanceRecords)}/>
    </div></>}</section>
    <section className="pf-panel"><div className="pf-heading"><h2>سجل الاستهلاك</h2><label>الفترة <select value={days} onChange={e => setDays(Number(e.target.value))}><option value={7}>7 أيام</option><option value={30}>30 يوماً</option><option value={90}>90 يوماً</option></select></label></div><QueryFeedback {...trends} onRetry={trends.reload}/>{trends.data && <PlatformTable headers={['المؤشر', 'بداية الفترة', 'نهاية الفترة', 'الاستهلاك']} rows={trends.data.map(t => [t.metricKey, date(t.bucketStartUtc), date(t.bucketEndUtc), fmt(t.usage)])}/>}</section>
    {isAdministrator(session) && <section className="pf-panel"><h2>حصص المؤسسة المخصصة</h2><QueryFeedback {...quotas} onRetry={quotas.reload}/>{quotas.data && <PlatformTable headers={['المؤشر', 'الحد', 'السبب', 'انتهاء الصلاحية']} rows={quotas.data.map(q => [q.metricKey, fmt(q.overrideLimit), q.reason, date(q.expiresUtc)])}/>}</section>}
    {canRead(session, PLATFORM_PERMISSIONS.users) && <section className="pf-panel"><h2>مستخدمو المؤسسة</h2><QueryFeedback {...users} onRetry={users.reload}/>{users.data && <><p>{fmt(users.data.total)} مستخدم</p><PlatformTable headers={['الاسم', 'البريد الإلكتروني', 'الحالة']} rows={users.data.items.map(u => [u.fullName, u.email, u.status])}/><div className="pf-actions"><button disabled={page === 1} onClick={() => setPage(p => p - 1)}>السابق</button><span>{page}</span><button disabled={page * 25 >= users.data.total} onClick={() => setPage(p => p + 1)}>التالي</button></div></>}</section>}
    {import.meta.env.VITE_ENABLE_BACKUPS === "true" && canRead(session, PLATFORM_PERMISSIONS.operations) && <SchoolOperationsPage api={api} tenantId={id}/>}
    </>;
}
export function MonitoringPage({ api, session }: {
    api: PlatformApi;
    session: PlatformSession;
}) {
    const admin = isAdministrator(session);
    const [search,setSearch] = useState(''), [searchDraft,setSearchDraft] = useState('');
    const [listPage,setListPage] = useState(1), [pageSize,setPageSize] = useState(25);
    const [draft,setDraft] = useState(''), [selected,setSelected] = useState('');
    const tenants = usePlatformQuery(api, admin ? `tenants:${listPage}:${pageSize}:${search}` : null, s=>api.tenantsPage(listPage,pageSize,search,s));
    return <><section className="pf-panel"><h2>المؤسسات</h2>{admin ? <>
    <form className="pf-actions" onSubmit={e=>{e.preventDefault();setSearch(searchDraft.trim());setListPage(1);}}><label>بحث<input value={searchDraft} maxLength={150} onChange={e=>setSearchDraft(e.target.value)} placeholder="الاسم أو المعرف"/></label><button>بحث</button><button type="button" onClick={tenants.reload}>تحديث</button></form>
    <QueryFeedback {...tenants} onRetry={tenants.reload}/>{tenants.data && <><Metric label="عدد المؤسسات المطابقة" value={fmt(tenants.data.total)}/><PlatformTable headers={['المؤسسة','المعرف','الحالة','قاعدة البيانات','المنطقة','']} rows={tenants.data.items.map(t=>[t.name,<bdi>{t.identifier}</bdi>,t.status,t.isIsolated?'معزولة':'مشتركة',t.region,<button type="button" aria-pressed={selected===t.id} onClick={()=>setSelected(t.id)}>عرض الاستهلاك</button>])}/><PlatformPagination page={listPage} pageSize={pageSize} total={tenants.data.total} onPage={setListPage} onSize={n=>{setPageSize(n);setListPage(1);}}/></>}
    </> : <form className="pf-actions" onSubmit={e=>{e.preventDefault();if(isUuid(draft.trim()))setSelected(draft.trim());}}><p className="pf-muted">أدخل معرف المؤسسة (UUID) المقدم من مدير المنصة. قائمة المؤسسات العامة محصورة بالمدير.</p><label>معرف المؤسسة <input dir="ltr" required value={draft} onChange={e=>setDraft(e.target.value)}/></label><button disabled={!isUuid(draft.trim())}>عرض</button></form>}
    {selected&&<p className="pf-muted">المؤسسة المحددة: <bdi>{tenants.data?.items.find(t=>t.id===selected)?.name??selected}</bdi></p>}</section>
    {selected&&<TenantDetails key={selected} api={api} session={session} id={selected}/>}
    </>;
}
