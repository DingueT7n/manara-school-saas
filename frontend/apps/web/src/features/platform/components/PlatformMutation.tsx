import { createContext, useContext, useState, type ReactNode } from 'react';
import { useExclusiveAction } from '../../../shared/hooks/useExclusiveAction';
import { getApiErrorMessage } from '../../../shared/api/apiErrors';
import { recentPassword, type PlatformSession } from '../session/platformSession';

type MutationContext = { busy: boolean; run: (work: () => Promise<unknown>, done: () => void) => Promise<void>; onReauthenticate: () => void; error: string; message: string; clear: () => void };
const Context = createContext<MutationContext | null>(null);
export function PlatformMutationProvider({session,onReauthenticate,children}:{session:PlatformSession;onReauthenticate:()=>void;children:ReactNode}) {
  const action = useExclusiveAction();
  const [error,setError]=useState(''); const [message,setMessage]=useState('');
  const clear=()=>{setError('');setMessage('');};
  const run=(work:()=>Promise<unknown>,done:()=>void)=>action.run(async()=>{
    clear();
    if (!recentPassword(session) || Date.parse(session.expiresAt) <= Date.now()) {setError('يلزم التحقق من كلمة المرور مجدداً.'); return;}
    try { await work(); }
    catch (e) {setError(getApiErrorMessage(e)); return;}
    setMessage('تم تنفيذ الطلب. تحقق من الحالة المحدثة.');
    try {done();} catch {setError('تم تنفيذ الطلب، لكن تعذر تحديث العرض. أعد تحميل البيانات.');}
  });
  return <Context.Provider value={{busy:action.busy,run,onReauthenticate,error,message,clear}}>{children}</Context.Provider>;
}
export function usePlatformMutation() {const value=useContext(Context);if(!value)throw new Error('Missing Platform mutation provider');return value;}
export function MutationFeedback() {const m=usePlatformMutation();return <><div className="pf-actions"><button type="button" disabled={m.busy} onClick={m.onReauthenticate}>إعادة التحقق من كلمة المرور</button>{m.busy&&<span role="status">جارٍ تنفيذ العملية...</span>}</div><p className="pf-muted">التعديلات تتطلب تحققاً حديثاً من كلمة المرور. عند انقطاع الاتصال، تحقق من الحالة قبل إعادة المحاولة.</p>{m.error&&<p className="pf-error" role="alert">{m.error}</p>}{m.message&&<p role="status">{m.message}</p>}</>;}
