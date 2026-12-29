import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getApiErrorMessage } from '../src/shared/api/apiErrors.ts';
const http = (status, data, method = 'get') => ({ isAxiosError:true, response:{ status, data }, config:{method} });

test('localized identity messages survive generic server titles', () => {
  assert.match(getApiErrorMessage(http(401,{code:'LoginFlow.InvalidCredentials',title:'Unauthorized'},'post')), /كلمة المرور/);
});
test('canonical and ASP.NET validation payloads are supported without trusting malformed fields', () => {
  assert.equal(getApiErrorMessage(http(400,{fieldErrors:{name:['', 'اسم مطلوب']}})), 'اسم مطلوب');
  assert.equal(getApiErrorMessage(http(400,{errors:{name:['Required']}})), 'Required');
  assert.equal(getApiErrorMessage(http(400,{fieldErrors:{name:42}},'post'),'خطأ'), 'خطأ');
});
test('forbidden and throttled errors use actionable messages', () => {
  assert.match(getApiErrorMessage(http(403,{title:'Forbidden'})), /صلاحية/);
  assert.match(getApiErrorMessage(http(429,{detail:'Too many requests'})), /الانتظار/);
});
test('5xx never presents diagnostic detail, but keeps support reference', () => {
  const message=getApiErrorMessage(http(500,{detail:'SELECT password FROM users',traceId:'abc-123'}));
  assert.doesNotMatch(message,/SELECT|password/);
  assert.match(message,/abc-123/);
  assert.doesNotMatch(getApiErrorMessage(http(500,{traceId:'private secret'})),/private secret/);
});
test('uncertain writes instruct users to reconcile instead of blindly retrying', () => {
  assert.match(getApiErrorMessage(http(500,{code:'TRANSACTION_OUTCOME_UNKNOWN'},'post')), /قد تكون نجحت/);
  assert.match(getApiErrorMessage(http(503,{},'delete')), /تحقق من الحالة الحالية/);
  assert.match(getApiErrorMessage({isAxiosError:true,config:{method:'patch'}}), /قبل إعادة المحاولة/);
});
test('network read failure, timeout, malformed HTTP and intentional local errors', () => {
  assert.match(getApiErrorMessage({isAxiosError:true}), /الاتصال/);
  assert.match(getApiErrorMessage({isAxiosError:true,code:'ETIMEDOUT'}), /مهلة/);
  assert.equal(getApiErrorMessage(http(400,'<html>gateway</html>'),'خطأ'), 'خطأ');
  assert.equal(getApiErrorMessage(new Error('رابط غير صالح')), 'رابط غير صالح');
});
