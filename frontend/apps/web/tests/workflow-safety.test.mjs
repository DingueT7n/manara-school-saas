import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { visibleDraft, canEditLoadedData } from '../src/shared/hooks/scopedDraft.ts';
import { buildScorePayload } from '../src/features/exams/scoreDraft.ts';
import { localDate, validDateRange } from '../src/shared/utils/localDate.ts';
const src = p => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
test('draft belongs to exact selection and server snapshot', () => {
  const source = [], initial = {}, value = {student: {score:'10'}};
  const draft = {key:'examA',source,value};
  assert.equal(visibleDraft(draft,'examA',source,initial),value);
  assert.equal(visibleDraft(draft,'examB',source,initial),initial);
  assert.equal(visibleDraft(draft,'examA',[],initial),initial);
});
test('only loaded successful queries permit editing (empty array is a valid result)', () => {
  const ready = {data:[],loading:false,error:''};
  assert.equal(canEditLoadedData(ready,ready),true);
  for (const invalid of [{...ready,data:null},{...ready,loading:true},{...ready,error:'failed'}]) assert.equal(canEditLoadedData(ready,invalid),false);
});
test('score replacement preserves zero and unchanged records and notes', () => {
  const result = buildScorePayload({a:{score:'0',notes:''},b:{score:'20',notes:' note '}},new Set(['a','b']),[{studentId:'b'}],20);
  assert.deepEqual(result,{ok:true,scores:[{studentId:'a',score:0,notes:null},{studentId:'b',score:20,notes:' note '}],removedCount:0});
});
test('score replacement blocks hidden historical records and foreign rows', () => {
  assert.equal(buildScorePayload({},new Set(['a']),[{studentId:'b'}],20).ok,false);
  assert.equal(buildScorePayload({b:{score:'10',notes:''}},new Set(['a']),[],20).ok,false);
});
test('score replacement reports intentional deletion including clearing all scores', () => {
  assert.deepEqual(buildScorePayload({a:{score:'',notes:''}},new Set(['a']),[{studentId:'a'}],20),{ok:true,scores:[],removedCount:1});
});
test('invalid scores and notes without a score are rejected', () => {
  for(const score of ['NaN','Infinity','-1','21']) assert.equal(buildScorePayload({a:{score,notes:''}},new Set(['a']),[],20).ok,false);
  assert.equal(buildScorePayload({a:{score:' ',notes:'note'}},new Set(['a']),[],20).ok,false);
});
test('calendar dates are local and report date ranges are bounded', () => {
  assert.equal(localDate(new Date(2026,10,26,0,15)),'2026-11-26');
  assert.equal(validDateRange('2026-11-01','2026-11-26','2026-11-26'),true);
  for(const [from,to] of [['','2026-11-26'],['2026-11-27','2026-11-26'],['2026-11-01','2026-11-27']]) assert.equal(validDateRange(from,to,'2026-11-26'),false);
});
test('attendance uses scoped reads, non-destructive partial writes and explicit progress', () => {
  const page=src('features/attendance/pages/Attendance.tsx');
  assert.match(page,/canEditLoadedData\(rosterQuery, sessionQuery, historyQuery, occurrenceQuery\)/);
  assert.match(page,/replaceMissingRecords: false/);
  assert.match(page,/students\.flatMap/);
  assert.match(page,/value\.status !== historyByStudent\.get\(student\.id\)\?\.status/);
  assert.match(page,/quranProgress: value\.progressTouched \? value\.quranProgress : undefined/);
  assert.match(page,/clearProgress && !window\.confirm/);
  assert.match(page,/useExclusiveAction\(\)/);
});
test('exam replacement waits for roster and saved scores and confirms removal', () => {
  const page=src('features/exams/pages/ExamScores.tsx');
  assert.match(page,/canEditLoadedData\(examsQuery, studentsQuery, scoresQuery\)/);
  assert.match(page,/result\.removedCount && !window\.confirm/);
  assert.match(page,/students\.length < 500/);
  assert.match(page,/useExclusiveAction\(\)/);
});
test('schedule config is initialized only after both requests finish', () => {
  const page=src('features/sessions/pages/Schedule.tsx');
  assert.match(page,/!schoolConfig \|\| !sessions \|\| configQuery\.loading \|\| sessionsQuery\.loading/);
  assert.match(page,/canEditLoadedData\(configQuery, sessionsQuery\)/);
});
