import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { parsePlatformSession, isPlatformPath, recentPassword, canRead, PLATFORM_PERMISSIONS, isDelegatedRole } from '../src/features/platform/session/platformSession.ts';
import { platformUrl, platformRequest } from '../src/features/platform/api/transport.ts';
const userId='f6c483f0-7c87-4fa6-a4d4-e81e1966a111';
const now=Date.UTC(2026,10,26,10,0,0);
const encode=(claims)=>`header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
function auth({claims={},roles=['PlatformAdmin'],permissions=[],...rest}={}) {
 return {userId,email:'host@example.com',tenantId:null,tenantIdentifier:null,roles,permissions,jwtToken:{token:encode({sub:userId,token_type:'platform',platform_password_verified_at:now/1000,...claims}),expiresAt:new Date(now+600000).toISOString()},...rest};
}
test('host response is parsed without storing refresh tokens',()=>{const s=parsePlatformSession(auth({refreshToken:{token:'secret'}}),now);assert.equal(s.userId,userId);assert.ok(!('refreshToken' in s));assert.ok(recentPassword(s,now));});
test('school and impersonation tokens, tenant claims and invalid roles are rejected',()=>{for(const a of [auth({tenantId:userId}),auth({tenantIdentifier:'school'}),auth({claims:{token_type:'tenant'}}),auth({claims:{token_type:'support_impersonation'}}),auth({claims:{tid:null}}),auth({claims:{tenant:'school'}}),auth({roles:['Admin']}),auth({claims:{sub:'other'}})])assert.throws(()=>parsePlatformSession(a,now));});
test('expired and malformed login responses are rejected',()=>{assert.throws(()=>parsePlatformSession(auth(),now+600000));assert.throws(()=>parsePlatformSession({...auth(),jwtToken:{token:'broken',expiresAt:new Date(now+1).toISOString()}},now));});
test('recent password expires and future timestamps are rejected',()=>{const s=parsePlatformSession(auth(),now);assert.equal(recentPassword(s,now+300000),false);assert.equal(recentPassword(s,now-1),false);assert.equal(recentPassword({...s,passwordVerifiedAt:null},now),false);});
test('delegated permissions do not grant administrator actions',()=>{const s=parsePlatformSession(auth({roles:['Platform.Monitoring'],permissions:[PLATFORM_PERMISSIONS.monitoring]}),now);assert.ok(canRead(s,PLATFORM_PERMISSIONS.monitoring));assert.equal(canRead(s,PLATFORM_PERMISSIONS.users),false);assert.equal(recentPassword(s,now),false);assert.ok(isDelegatedRole('Platform.Support'));assert.equal(isDelegatedRole('PlatformAdmin'),false);assert.equal(isDelegatedRole('Platform../other'),false);});
test('platform URL boundary rejects tenant and absolute URLs and traversal',()=>{assert.equal(platformUrl('/api','/platform/jobs/storage'),'/api/platform/jobs/storage');for(const path of ['https://bad.test/platform/jobs/storage','//platform/foo','/tenant/branding','/platform/../identity','/platform/%2e%2e/identity','/platform/foo\\bar','/platform//foo'])assert.throws(()=>platformUrl('/api',path));assert.ok(isPlatformPath('/platform/'));assert.equal(isPlatformPath('/platform-other'),false);});
test('transport only sends its own bearer, no tenant header, cookies or redirects',async(t)=>{let request;t.mock.method(globalThis,'fetch',async(url,options)=>{request={url,options};return new Response(JSON.stringify({items:[],total:0}));});await platformRequest('/api','/platform/tenants','host');assert.equal(request.options.headers.Authorization,'Bearer host');assert.equal(request.options.headers['X-Tenant'],undefined);assert.equal(request.options.credentials,'omit');assert.equal(request.options.cache,'no-store');assert.equal(request.options.redirect,'error');await platformRequest('/api','/platform/identity/login/email',null,{method:'POST',body:{email:'host',password:'x'}});assert.equal(request.options.headers.Authorization,undefined);});
test('403 never retries or falls back, and 503 jobs state is not confused with zero',async(t)=>{const f=t.mock.method(globalThis,'fetch',async()=>new Response('{}',{status:403}));await assert.rejects(platformRequest('/api','/platform/access/roles','host'),e=>e.response.status===403);assert.equal(f.mock.callCount(),1);f.mock.mockImplementation(async()=>new Response(JSON.stringify({storageAvailable:false,incomingRows:null}),{status:503}));const result=await platformRequest('/api','/platform/jobs/storage','host',{acceptUnavailable:true});assert.equal(result.incomingRows,null);await assert.rejects(platformRequest('/api','/platform/jobs/storage','host'),e=>e.response.status===503);});
test('unknown mutation outcomes are not replayed',async(t)=>{const f=t.mock.method(globalThis,'fetch',async()=>{throw new TypeError('network failure');});await assert.rejects(platformRequest('/api','/platform/access/roles','host',{method:'POST',body:{name:'Platform.Test'}}),e=>e.config.method==='POST');assert.equal(f.mock.callCount(),1);});
test('platform and preview routes stay outside the authenticated school providers', () => {
  const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  const root = read('main.tsx');
  assert.match(root, /isPlatformPath\(location.pathname\) \? PlatformApp : SchoolApp/);
  assert.match(root, /"\/demo" \? Demo/);
  assert.doesNotMatch(root, /AuthProvider|TenantBrandingProvider/);
  assert.match(read('SchoolApp.tsx'), /<AuthProvider><TenantBrandingProvider><App \/>/);
  for (const path of ['features/platform/api/platformApi.ts', 'features/platform/api/transport.ts',
    'features/platform/pages/PlatformApp.tsx', 'features/dashboard/pages/Demo.tsx', 'features/dashboard/Overview.tsx']) {
    assert.doesNotMatch(read(path), /authStorage|tenantApi|localStorage|sessionStorage|useApi\(/);
  }
});
