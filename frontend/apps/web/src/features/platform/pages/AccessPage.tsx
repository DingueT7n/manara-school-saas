import { useState } from 'react';
import type { PlatformApi } from '../api/platformApi';
import type { Role } from '../api/contracts';
import { isDelegatedRole } from '../session/platformSession';
import { usePlatformQuery } from '../components/usePlatformQuery';
import { QueryFeedback } from '../../../shared/ui/QueryFeedback';
import { PlatformTable } from '../components/PlatformTable';
import { PlatformPagination } from '../components/PlatformPagination';
import { usePlatformMutation, MutationFeedback } from '../components/PlatformMutation';
const permissionLabels: Record<string, string> = { 'platform:monitoring:read': 'مراقبة الاستهلاك', 'platform:tenants:read': 'عرض مستخدمي المؤسسات', 'platform:operations:read': 'مراقبة العمليات', 'platform:registrations:read': 'عرض طلبات التسجيل' };
function Permissions({ catalog, selected, onChange }: {
    catalog: string[];
    selected: string[];
    onChange: (values: string[]) => void;
}) { return <div className="pf-checks">{catalog.map(p => <label key={p}><input type="checkbox" checked={selected.includes(p)} onChange={e => onChange(e.target.checked ? [...selected, p] : selected.filter(x => x !== p))}/>{permissionLabels[p] ?? p}</label>)}</div>; }
export function AccessPage({ api }: { api: PlatformApi }) {
    const [page, setPage] = useState(1);
    const [pageSize,setPageSize] = useState(25);
    const [search,setSearch] = useState(''), [draftSearch,setDraftSearch] = useState('');
    const roles = usePlatformQuery(api, 'roles', api.access);
    const staff = usePlatformQuery(api, `staff:${page}:${pageSize}:${search}`, s => api.staffPage(page, pageSize, search, s));
    const [name, setName] = useState('Platform.');
    const [grants, setGrants] = useState<string[]>([]);
    const [editing, setEditing] = useState<Role | null>(null);
    const [email, setEmail] = useState('');
    const [fullName, setFullName] = useState('');
    const [password, setPassword] = useState('');
    const [newRole, setNewRole] = useState('');
    const [assignment, setAssignment] = useState<{
        id: string;
        role: string;
    } | null>(null);
    const action = usePlatformMutation();
    const delegated = roles.data?.roles.filter(r => !r.isAdministrator && isDelegatedRole(r.name)) ?? [];
    const mutate = (work: () => Promise<unknown>, done: () => void) => void action.run(async () => {
        try { await work(); } finally { roles.reload(); staff.reload(); setPassword(''); }
    }, done);
    return <><MutationFeedback/><section className="pf-panel"><h2>إدارة الصلاحيات والحسابات</h2><p className="pf-muted">لا يمكن تعديل دور مدير المنصة أو إسناده من هنا.</p></section>
  <section className="pf-panel"><h2>الأدوار</h2><QueryFeedback {...roles} onRetry={roles.reload}/>{roles.data && <><PlatformTable headers={['الدور', 'الصلاحيات', '']} rows={roles.data.roles.map(r => [r.name, r.isAdministrator ? 'جميع الصلاحيات' : r.permissions.map(p => permissionLabels[p] ?? p).join('، '), !r.isAdministrator && <button disabled={action.busy} onClick={() => { setEditing(r); setGrants([...r.permissions]); setName(r.name); }}>تعديل</button>])}/><form onSubmit={e => { e.preventDefault(); if (!isDelegatedRole(name))
        return; if (editing && !window.confirm('تأكيد تعديل صلاحيات الدور؟'))
        return; mutate(() => editing ? api.updateRole(editing.name, grants) : api.createRole(name, grants), () => { setEditing(null); setName('Platform.'); setGrants([]); }); }}><fieldset disabled={action.busy}><legend>{editing ? 'تعديل الدور' : 'إنشاء دور'}</legend>{!editing&&<label>قالب دور<select value="" onChange={e=>{const template=e.target.value;if(template&&roles.data){setName(template);setGrants([...roles.data.catalog.builtInRoles[template]]);}}}><option value="">اختيار قالب اختياري</option>{Object.keys(roles.data.catalog.builtInRoles).filter(k=>!roles.data?.roles.some(r=>r.name===k)).map(k=><option key={k}>{k}</option>)}</select></label>}<label>اسم الدور <input dir="ltr" required maxLength={80} value={name} readOnly={!!editing} onChange={e => setName(e.target.value)}/></label><Permissions catalog={roles.data.catalog.permissions} selected={grants} onChange={setGrants}/><div className="pf-actions"><button disabled={!isDelegatedRole(name)}>حفظ الدور</button><button type="button" onClick={() => { setEditing(null); setName('Platform.'); setGrants([]); }}>إلغاء</button></div></fieldset></form></>}</section>
  <section className="pf-panel"><h2>فريق المنصة</h2><form className="pf-actions" onSubmit={e=>{e.preventDefault();setSearch(draftSearch.trim());setPage(1);}}><label>بحث<input value={draftSearch} maxLength={150} onChange={e=>setDraftSearch(e.target.value)}/></label><button disabled={action.busy}>بحث</button></form><QueryFeedback {...staff} onRetry={staff.reload}/>{staff.data && <><PlatformTable headers={['البريد', 'اسم المستخدم', 'الأدوار', '']} rows={staff.data.items.map(u => [u.email, u.userName, u.roles.join('، '), !u.roles.includes('PlatformAdmin') && <button disabled={action.busy || !delegated.length} onClick={() => setAssignment({ id: u.id, role: delegated.find(r => u.roles.includes(r.name))?.name ?? '' })}>تغيير الدور</button>])}/><PlatformPagination page={page} pageSize={pageSize} total={staff.data.total} disabled={action.busy} onPage={setPage} onSize={n=>{setPageSize(n);setPage(1);}}/></>}
  {assignment && <form onSubmit={e => { e.preventDefault(); if (!delegated.some(r => r.name === assignment.role) || !window.confirm('تأكيد تغيير دور المستخدم؟'))
        return; mutate(() => api.assignRole(assignment.id, assignment.role), () => setAssignment(null)); }}><fieldset disabled={action.busy}><legend>تغيير دور المستخدم</legend><label>الدور <select required value={assignment.role} onChange={e => setAssignment({ ...assignment, role: e.target.value })}><option value="">اختر الدور</option>{delegated.map(r => <option key={r.name}>{r.name}</option>)}</select></label><div className="pf-actions"><button>حفظ</button><button type="button" onClick={() => setAssignment(null)}>إلغاء</button></div></fieldset></form>}
  <form onSubmit={e => { e.preventDefault(); if (!delegated.some(r => r.name === newRole))
        return; mutate(() => api.createStaff({ email: email.trim(), fullName: fullName.trim(), password, role: newRole }), () => { setEmail(''); setFullName(''); setPassword(''); setNewRole(''); }); }}><fieldset disabled={action.busy || !delegated.length}><legend>إنشاء حساب لفريق المنصة</legend><div className="pf-form"><label>الاسم الكامل <input required maxLength={150} value={fullName} onChange={e => setFullName(e.target.value)}/></label><label>البريد الإلكتروني <input type="email" dir="ltr" required value={email} onChange={e => setEmail(e.target.value)}/></label><label>كلمة المرور <input type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)}/></label><label>الدور <select required value={newRole} onChange={e => setNewRole(e.target.value)}><option value="">اختر الدور</option>{delegated.map(r => <option key={r.name}>{r.name}</option>)}</select></label></div><button>إنشاء الحساب</button></fieldset></form></section></>;
}
