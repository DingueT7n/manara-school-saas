import { useState } from 'react';
import type { PlatformApi } from '../api/platformApi';
import type { SignupInput, Tenant } from '../api/contracts';
import { usePlatformQuery } from '../components/usePlatformQuery';
import { usePlatformMutation, MutationFeedback } from '../components/PlatformMutation';
import { QueryFeedback } from '../../../shared/ui/QueryFeedback';
import { PlatformTable, date } from '../components/PlatformTable';
import { actionLabels, lifecycleActions, lifecyclePayload, validReason, canRepair, type LifecycleAction } from '../lifecycle';

function TenantLifecycle({api,tenant,onChanged}:{api:PlatformApi;tenant:Tenant;onChanged:()=>void}) {
  const m=usePlatformMutation();
  const health=usePlatformQuery(api,tenant.id,s=>api.tenantHealth(tenant.id,s));
  const provisioning=usePlatformQuery(api,tenant.id,s=>api.provisioningStatus(tenant.id,s));
  const events=usePlatformQuery(api,tenant.id,s=>api.lifecycleEvents(tenant.id,s));
  const [action,setAction]=useState<LifecycleAction|'repair'|''>('');const [reason,setReason]=useState('');const [confirmName,setConfirmName]=useState('');
  const h=health.data;
  const provision=provisioning.data;
  const allowed: readonly (LifecycleAction|'repair')[]=h&&h.tenantId===tenant.id?[
    ...lifecycleActions(h.status,h.provisioningComplete,Boolean(h.databaseDroppedAtUtc)),
    ...(provision?.tenantId===tenant.id && provision.tenantStatus===h.status && canRepair(h.status,h.provisioningComplete,Boolean(h.databaseDroppedAtUtc),provision.latestJob?.status??null)? ['repair' as const]:[]),
  ]:[];
  const label=(a:LifecycleAction|'repair')=>a==='repair'?'إصلاح التهيئة':actionLabels[a];
  const reload=()=>{setAction('');setReason('');setConfirmName('');health.reload();provisioning.reload();events.reload();onChanged();};
  const submit=()=>{if(!h||h.tenantId!==tenant.id||!action||!allowed.includes(action)||!validReason(reason)||confirmName!==tenant.identifier)return;
    const body=lifecyclePayload(reason,h.updatedAtUtc,crypto.randomUUID());
    if(!window.confirm(`${label(action)}: ${tenant.name}؟`))return;
    void m.run(async()=>{try{if(action==='repair'){const result=await api.repairProvisioning(tenant.id,body);if(!['Succeeded','NoOp'].includes(result.status))throw new Error('لم يكتمل الإصلاح. راجع سجل التهيئة.');}else await api.transition(tenant.id,action,body);}finally{reload();}},()=>{});
  };
  return <><section className="pf-panel"><div className="pf-heading"><h2>{tenant.name} — دورة الحياة</h2><button disabled={m.busy} onClick={reload}>تحديث</button></div><QueryFeedback {...health} onRetry={reload}/>
    {h&&<><PlatformTable headers={['الحالة','الموضع','تسجيل الدخول','قراءة/كتابة','المهام','التهيئة','آخر تحديث']} rows={[[h.status,h.placement,h.canLogin?'نعم':'لا',h.canReadWrite?'نعم':'لا',h.canRunJobs?'نعم':'لا',h.provisioningComplete?'مكتملة':'غير مكتملة',date(h.updatedAtUtc)]]}/><p>آخر سبب: {h.lastLifecycleReason??'—'} · آخر ترحيل: {h.lastAppliedMigration??'—'}</p>{h.databaseDroppedAtUtc&&<p className="pf-error">قاعدة البيانات محذوفة. الاستعادة من هذه الواجهة غير متاحة.</p>}
    <form onSubmit={e=>{e.preventDefault();submit();}}><fieldset disabled={m.busy||!allowed.length}><legend>تغيير الحالة</legend><label>الإجراء<select required value={action} onChange={e=>{setAction(e.target.value as LifecycleAction|'repair'|'');setConfirmName('');}}><option value="">اختر الإجراء</option>{allowed.map(a=><option key={a} value={a}>{label(a)}</option>)}</select></label><label>سبب العملية<input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label><label>للتأكيد اكتب معرف المؤسسة: <bdi>{tenant.identifier}</bdi><input dir="ltr" required value={confirmName} onChange={e=>setConfirmName(e.target.value)}/></label><p className="pf-muted">الأرشفة لا تحذف قاعدة البيانات. الاستعادة والإصلاح لا يعيدان إنشاء قاعدة محذوفة. قد يعيد الإصلاح تفعيل المؤسسة.</p><button disabled={!action||!allowed.includes(action)||!validReason(reason)||confirmName!==tenant.identifier}>تنفيذ</button></fieldset></form></>}</section>
    <section className="pf-panel"><h2>حالة التهيئة</h2><QueryFeedback {...provisioning} onRetry={provisioning.reload}/>{provision&&<><p>آخر مهمة: {provision.latestJob?.status??'—'} · {date(provision.generatedUtc)}</p><PlatformTable headers={['المرحلة','الحالة','المحاولات','آخر محاولة']} rows={provision.currentSteps.map(step=>[step.stepName,step.status,step.attemptCount,date(step.lastAttemptUtc)])}/></>}</section>
    <section className="pf-panel"><h2>سجل دورة الحياة</h2><QueryFeedback {...events} onRetry={events.reload}/>{events.data&&<PlatformTable headers={['من','إلى','السبب','المشرف','التاريخ']} rows={events.data.map(e=>[e.fromStatus,e.toStatus,e.reason,e.actorEmail,date(e.occurredUtc)])}/>}</section></>;
}
const blank:SignupInput={tenantIdentifier:'',tenantName:'',isolatedDb:false,requestedDatabaseName:null,region:null,adminEmail:'',adminPassword:'',adminFirstName:'',adminLastName:''};
function Signup({api,tenants,onChanged}:{api:PlatformApi;tenants:Tenant[]|null;onChanged:()=>void}) {
  const m=usePlatformMutation();const [form,setForm]=useState(blank);const [result,setResult]=useState('');const [warning,setWarning]=useState('');
  const duplicate=tenants?.some(t=>t.identifier.toLowerCase()===form.tenantIdentifier.trim().toLowerCase());
  return <section className="pf-panel"><h2>إنشاء مؤسسة ومديرها الأول</h2><form onSubmit={e=>{e.preventDefault();setResult('');setWarning('');if(!tenants||duplicate||!/^[a-z0-9][a-z0-9-]{1,62}$/.test(form.tenantIdentifier)||!form.tenantName.trim()||!form.adminFirstName.trim()||!form.adminLastName.trim())return;if(!window.confirm(`إنشاء المؤسسة ${form.tenantIdentifier}؟`))return;
    const body={...form,tenantName:form.tenantName.trim(),adminEmail:form.adminEmail.trim(),adminFirstName:form.adminFirstName.trim(),adminLastName:form.adminLastName.trim(),region:form.region?.trim()||null};
    void m.run(async()=>{try{const created=await api.signup(body);setResult(created.tenantIdentifier);setForm(blank);}catch(error){setWarning('قد تكون المؤسسة قد أنشئت دون اكتمال حساب المدير. تحقق من السجل قبل إعادة المحاولة.');throw error;}finally{setForm(f=>({...f,adminPassword:''}));onChanged();}},()=>{});
  }}><fieldset disabled={m.busy||!tenants}><div className="pf-form">{([['tenantIdentifier','معرف المؤسسة'],['tenantName','اسم المؤسسة'],['adminFirstName','اسم المدير'],['adminLastName','لقب المدير'],['adminEmail','بريد المدير'],['adminPassword','كلمة المرور'],['region','المنطقة (اختياري)']] as const).map(([key,label])=><label key={key}>{label}<input required={key!=='region'} type={key==='adminEmail'?'email':key==='adminPassword'?'password':'text'} autoComplete={key==='adminPassword'?'new-password':undefined} minLength={key==='adminPassword'?8:undefined} maxLength={key==='tenantIdentifier'?63:128} pattern={key==='tenantIdentifier'?'[a-z0-9][a-z0-9-]{1,62}':undefined} value={form[key]??''} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}/></label>)}</div><label className="pf-checks"><input type="checkbox" checked={form.isolatedDb} onChange={e=>setForm(f=>({...f,isolatedDb:e.target.checked}))}/> قاعدة بيانات معزولة</label><button disabled={!!duplicate}>إنشاء المؤسسة</button>{duplicate&&<p role="alert">المعرف مستخدم. تحقق من حالة المؤسسة ومديرها.</p>}</fieldset></form>{warning&&<p role="alert" className="pf-error">{warning}</p>}{result&&<p role="status">تم إنشاء: <bdi>{result}</bdi></p>}</section>;
}
export function TenantLifecyclePage({api}:{api:PlatformApi}) {
  const q=usePlatformQuery(api,'tenants',api.tenants);const m=usePlatformMutation();const [id,setId]=useState('');const selected=q.data?.items.find(t=>t.id===id);
  return <><MutationFeedback/><section className="pf-panel"><h2>إدارة المؤسسات</h2><QueryFeedback {...q} onRetry={q.reload}/><label>المؤسسة<select disabled={m.busy||!q.data} value={id} onChange={e=>setId(e.target.value)}><option value="">اختر المؤسسة</option>{q.data?.items.map(t=><option key={t.id} value={t.id}>{t.name} ({t.identifier}) — {t.status}</option>)}</select></label></section>{selected&&<TenantLifecycle key={selected.id} api={api} tenant={selected} onChanged={q.reload}/>}<Signup api={api} tenants={q.data?.items??null} onChanged={q.reload}/></>;
}
