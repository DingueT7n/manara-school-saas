import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { createPlatformApi, platformLogin, platformLogout } from '../api/platformApi';
import { canRead, isAdministrator, PLATFORM_PERMISSIONS, type PlatformSession } from '../session/platformSession';
import { getApiErrorMessage } from '../../../shared/api/apiErrors';
import { useExclusiveAction } from '../../../shared/hooks/useExclusiveAction';
import { MonitoringPage } from './MonitoringPage';
import { OperationsPage } from './OperationsPage';
import { BillingPage } from './BillingPage';
import { TenantLifecyclePage } from './TenantLifecyclePage';
import { OperationsDetails } from './OperationsDetails';
import { PlatformMutationProvider, usePlatformMutation } from '../components/PlatformMutation';
import { AccessPage } from './AccessPage';
import { RegistrationRequestsPage } from './RegistrationRequestsPage';
import { SchoolOperationsPage } from './SchoolOperationsPage';
import '../platform.css';
function LoginForm({ session, onLogin, onCancel }: {
    session: PlatformSession | null;
    onLogin: (s: PlatformSession) => void;
    onCancel?: () => void;
}) {
    const [email, setEmail] = useState(session?.email ?? '');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const action = useExclusiveAction();
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => request.current?.abort(), []);
    return <form className="pf-panel pf-login" onSubmit={e => { e.preventDefault(); void action.run(async () => { setError(''); const controller = new AbortController(); request.current = controller; try {
        const next = await platformLogin(email, password, controller.signal);
        if (controller.signal.aborted)
            return;
        if (session && next.userId !== session.userId) {
            throw new Error('يجب استخدام حساب المنصة الحالي.');
        }
        onLogin(next);
    }
    catch (err) {
        if (!controller.signal.aborted)
            setError(getApiErrorMessage(err, 'تعذر تسجيل الدخول.'));
    }
    finally {
        if (!controller.signal.aborted)
            setPassword('');
    } }); }}>
    <h1>{session ? 'إعادة التحقق من كلمة المرور' : 'إدارة المنصة'}</h1><p className="pf-muted">{session ? 'تأكيد هوية مدير المنصة قبل تعديل الصلاحيات.' : 'تسجيل دخول مستقل لمشرفي المنصة، وليس حساب المؤسسة.'}</p>{error && <p role="alert" className="pf-error">{error}</p>}
    <fieldset disabled={action.busy}><label>البريد الإلكتروني <input required type="email" dir="ltr" autoComplete="username" value={email} readOnly={!!session} onChange={e => setEmail(e.target.value)}/></label><label>كلمة المرور <input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)}/></label><button>{action.busy ? 'جارٍ التحقق...' : session ? 'تأكيد' : 'تسجيل الدخول'}</button>{onCancel && <button type="button" onClick={onCancel}>إلغاء</button>}</fieldset>
  </form>;
}
type Tab = 'monitoring' | 'lifecycle' | 'operations' | 'billing' | 'access' | 'registrations';
function Workspace({ session }: { session: PlatformSession }) {
    const mutation = usePlatformMutation();
    const api = useMemo(() => createPlatformApi(session.accessToken), [session.accessToken]);
    const tabs: {
        id: Tab;
        label: string;
        allowed: boolean;
    }[] = [{ id: 'monitoring', label: 'المؤسسات والاستهلاك', allowed: canRead(session, PLATFORM_PERMISSIONS.monitoring) }, { id: 'lifecycle', label: 'إدارة المؤسسات', allowed: isAdministrator(session) }, { id: 'operations', label: 'العمليات', allowed: canRead(session, PLATFORM_PERMISSIONS.operations) }, { id: 'billing', label: 'الاشتراكات', allowed: isAdministrator(session) }, { id: 'registrations', label: 'طلبات التسجيل', allowed: !!import.meta.env.VITE_REGISTRATION_REQUEST_ENDPOINT && canRead(session, PLATFORM_PERMISSIONS.registrations) }, { id: 'access', label: 'الأدوار والحسابات', allowed: isAdministrator(session) }];
    const visible = tabs.filter(t => t.allowed);
    const [tab, setTab] = useState<Tab>('monitoring');
    const active = visible.find(t => t.id === tab)?.id ?? visible[0]?.id;
    return <><nav aria-label="أقسام المنصة" className="pf-nav">{visible.map(t => <button key={t.id} aria-current={active === t.id ? 'page' : undefined} disabled={mutation.busy} onClick={() => { mutation.clear(); setTab(t.id); }}>{t.label}</button>)}</nav><main className="pf-main">{active === 'monitoring' && <MonitoringPage api={api} session={session}/>}{active === 'lifecycle' && <TenantLifecyclePage api={api}/>}
    {active === 'operations' && <><OperationsPage api={api}/>{import.meta.env.VITE_ENABLE_BACKUPS === "true" && <SchoolOperationsPage api={api}/>}{isAdministrator(session)&&<OperationsDetails api={api}/>}</>}{active === 'billing' && <BillingPage api={api}/>}{active === 'access' && <AccessPage api={api}/>}{active === 'registrations' && <RegistrationRequestsPage api={api}/>} {!active && <p role="status">لا توجد صلاحيات عرض لهذا الحساب. تواصل مع مدير المنصة.</p>}</main></>;
}
export default function PlatformApp() {
    const [session, setSession] = useState<PlatformSession | null>(null);
    const [reauth, setReauth] = useState(false);
    const [notice, setNotice] = useState('');
    const [leaving, setLeaving] = useState(false);
    useEffect(() => { if (!session)
        return; const expires = Date.parse(session.expiresAt); const timer = setTimeout(() => { setSession(null); setReauth(false); setNotice('انتهت جلسة المنصة. يرجى تسجيل الدخول مجدداً.'); }, Math.max(0, Math.min(2147483647, expires - Date.now()))); return () => clearTimeout(timer); }, [session]);
    const logout = async () => { if (!session || leaving)
        return; setLeaving(true); setNotice(''); const token = session.accessToken; setSession(null); setReauth(false); try {
        await platformLogout(token);
    }
    catch {
        setNotice('تم إنهاء الجلسة محلياً، لكن تعذر تأكيد تسجيل الخروج على الخادم.');
    }
    finally {
        setLeaving(false);
    } };
    return <div className="pf-root" dir="rtl"><header className="pf-header"><div><strong>منصة إدارة المدارس</strong><p>لوحة إدارة SaaS</p></div><div className="pf-actions">{session && <><span><bdi>{session.email || session.userId}</bdi></span><button onClick={() => void logout()}>تسجيل الخروج</button></>}<Link to="/login">دخول المؤسسة</Link></div></header>{notice && <p className="pf-notice" role="status">{notice}</p>}{leaving ? <p role="status" className="pf-notice">جارٍ تسجيل الخروج...</p> : session ? <><div hidden={reauth}><PlatformMutationProvider key={session.userId} session={session} onReauthenticate={() => setReauth(true)}><Workspace session={session}/></PlatformMutationProvider></div>{reauth && <LoginForm session={session} onCancel={() => setReauth(false)} onLogin={next => { setSession(next); setReauth(false); setNotice('تم التحقق من كلمة المرور.'); }}/>}</> : <LoginForm session={null} onLogin={next => { setSession(next); setNotice(''); }}/>}</div>;
}
