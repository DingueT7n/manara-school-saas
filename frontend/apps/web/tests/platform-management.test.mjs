import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lifecycleActions, lifecyclePayload, validReason, canRepair } from '../src/features/platform/lifecycle.ts';
import { integer, utcEnd, planInput, QUOTA_KEYS } from '../src/features/platform/billingValidation.ts';
import { platformRequest } from '../src/features/platform/api/transport.ts';
const src = p => readFileSync(new URL(`../src/features/platform/${p}`,import.meta.url),'utf8');
test('lifecycle actions follow backend state machine and restrict incomplete or dropped databases',()=>{
 assert.deepEqual(lifecycleActions('Active',true,false),['suspend','lock','archive']);
 assert.deepEqual(lifecycleActions('Trial',true,false),['activate','suspend','lock','archive']);
 assert.deepEqual(lifecycleActions('Suspended',true,false),['unsuspend','lock','archive']);
 assert.deepEqual(lifecycleActions('Locked',true,false),['unlock','archive']);
 assert.deepEqual(lifecycleActions('SoftDeleted',true,false),['restore']);
 assert.deepEqual(lifecycleActions('SoftDeleted',true,true),[]);
 assert.deepEqual(lifecycleActions('Locked',false,false),['archive']);
 assert.deepEqual(lifecycleActions('Provisioning',false,false),['lock']);
 for(const status of ['Deleted','Unknown','constructor']) assert.deepEqual(lifecycleActions(status,true,false),[]);
});
test('lifecycle sends original version precision and requires nonempty reason/key',()=>{
 const v='2026-11-26T10:44:01.1234567+00:00';
 assert.deepEqual(lifecyclePayload(' reason ',v,'abc'),{reason:'reason',expectedUpdatedUtc:v,idempotencyKey:'abc'});
 for(const [reason,version,key] of [[' ',v,'abc'],['x','invalid','abc'],['x',v,''],['x'.repeat(501),v,'abc']]) assert.throws(()=>lifecyclePayload(reason,version,key));
 assert.equal(validReason('x'.repeat(500)),true);
});
test('provisioning repair only after failed incomplete workflow without a dropped database',()=>{
 assert.equal(canRepair('Locked',false,false,'Failed'),true);assert.equal(canRepair('Provisioning',false,false,'Failed'),true);
 for(const args of [['Active',false,false,'Failed'],['Locked',true,false,'Failed'],['Locked',false,true,'Failed'],['Locked',false,false,'Running'],['Locked',false,false,null]])assert.equal(canRepair(...args),false);
});
test('integers preserve zero and explicit unlimited quota and reject unsafe or empty values',()=>{
 assert.equal(integer('0'),0);assert.equal(integer('-1',-1),-1);assert.equal(integer('1099511627776',-1,Number.MAX_SAFE_INTEGER),1099511627776);
 for(const v of ['',' ','1.2','Infinity','NaN','1e3','-2','9007199254740992'])assert.throws(()=>integer(v,-1,Number.MAX_SAFE_INTEGER));
 assert.ok(QUOTA_KEYS.includes('quota:file_storage_bytes'));
});
test('plan editor validates full payload rather than accidental zero defaults',()=>{
 const raw={code:' pro ',name:' Pro ',monthlyPrice:'200.50',maxUsers:'50',requestsPerMinute:'600',burstRequests:'0',jobRetryLimit:'10'};
 assert.deepEqual(planInput(raw,true),{code:'PRO',name:'Pro',monthlyPrice:200.5,maxUsers:50,allowIsolatedDb:true,requestsPerMinute:600,burstRequests:0,jobRetryLimit:10});
 for(const fields of [{monthlyPrice:''},{monthlyPrice:'1.123'},{maxUsers:'-1'},{requestsPerMinute:'0'},{burstRequests:'1.5'},{code:'x'.repeat(33)}]) assert.throws(()=>planInput({...raw,...fields},false));
});
test('subscription date requires unambiguous UTC, future relative to start and real calendar date',()=>{
 const start=Date.parse('2026-11-26T00:00:00Z');assert.equal(utcEnd('',start),null);assert.equal(utcEnd('2027-01-01T00:00:00.1234567Z',start),'2027-01-01T00:00:00.1234567Z');
 for(const v of ['2026-11-26','2026-11-26T00:00:00Z','2027-02-30T00:00:00Z','2027-01-01T00:00:00','2027-01-01T00:00:00+01:00'])assert.throws(()=>utcEnd(v,start));
});
test('API transport treats HTML after write as uncertain outcome, not success; empty 204 works',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('<html>proxy</html>'));
 await assert.rejects(platformRequest('/api','/platform/plans','token',{method:'POST',body:{}}),e=>e.config.method==='POST');assert.equal(fetch.mock.callCount(),1);
 fetch.mock.mockImplementation(async()=>new Response(null,{status:204}));assert.equal(await platformRequest('/api','/platform/tenants/test/restore','token',{method:'POST'}),undefined);
});
test('lifecycle mutations use exact contract and never expose database drop or generic replay',()=>{
 const api=src('api/platformApi.ts');assert.match(api,/expectedUpdatedUtc|LifecycleRequest/);assert.match(api,/recreateDatabaseIfMissing: false, clearLastError: false/);assert.match(api,/action === 'restore' \? \{ \.\.\.body, recreateDatabaseIfMissing: false \}/);assert.doesNotMatch(api,/dropDatabase|repairIfFailed/);
 const page=src('pages/TenantLifecyclePage.tsx');assert.match(page,/confirmName!==tenant.identifier/);assert.match(page,/lifecyclePayload\(reason,h.updatedAtUtc,crypto.randomUUID\(\)\)/);assert.match(page,/finally\{reload\(\);\}/);
});
test('admin-only sections and shared mutation guard preserve server authorization separation',()=>{
 const page=src('pages/PlatformApp.tsx');assert.match(page,/id: 'lifecycle'.*?allowed: isAdministrator\(session\)/);assert.match(page,/isAdministrator\(session\)&&<OperationsDetails/);assert.match(page,/disabled=\{mutation.busy\}/);
 const guard=src('components/PlatformMutation.tsx');assert.match(guard,/!recentPassword\(session\)/);assert.match(guard,/useExclusiveAction\(\)/);assert.match(src('pages/AccessPage.tsx'),/usePlatformMutation\(\)/);
});
test('subscription creation is immediate and explicitly warns existing subscriptions end; onboarding never stores tenant auth',()=>{
 const page=src('pages/BillingPage.tsx');assert.match(page,/startedAt:null/);assert.match(page,/subscriptions.some\(s=>s.tenantId===tenant&&Date.parse\(s.startedAt\)>Date.now\(\)/);assert.match(page,/إنشاء الاشتراك الآن سينهي الاشتراكات الحالية/);
 const api=src('api/platformApi.ts');assert.match(api,/return \{ tenantId: result.tenantId, tenantIdentifier: result.tenantIdentifier, tenantName: result.tenantName, isolatedDb: result.isolatedDb \}/);
 assert.match(src('pages/TenantLifecyclePage.tsx'),/duplicate=tenants\?\.some/);
});
