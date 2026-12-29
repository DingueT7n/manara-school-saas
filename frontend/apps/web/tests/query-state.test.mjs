import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visibleQuery } from '../src/shared/hooks/queryState.ts';
const previous = {key:'/students?groupId=a',data:[{id:'a'}],error:'',loading:false};
test('a query change hides old data and starts in loading state immediately', () => {
  assert.deepEqual(visibleQuery(previous,'/students?groupId=b'), {key:'/students?groupId=b',data:null,error:'',loading:true});
});
test('a disabled query never displays previous results or loading', () => {
  assert.deepEqual(visibleQuery(previous,null),{key:'',data:null,error:'',loading:false});
});
test('same-key refresh may retain current results', () => {
  assert.equal(visibleQuery(previous,previous.key),previous);
});
test('errors are scoped to the request and not shown for a new cursor', () => {
  const failure={key:'/students?cursor=a',data:null,error:'old failure',loading:false};
  assert.equal(visibleQuery(failure,'/students?cursor=b').error,'');
  assert.equal(visibleQuery(failure,failure.key).error,'old failure');
});
