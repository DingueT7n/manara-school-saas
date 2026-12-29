import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {attendanceRevision} from '../src/features/attendance/attendanceRevision.ts';
const row={id:'r',studentId:'a',status:'p',quranProgress:[],createdAtUtc:'t',lastModifiedUtc:null};
test('revision detects affected records inserted, changed or removed',()=>{assert.notEqual(attendanceRevision([],['a']),attendanceRevision([row],['a']));assert.notEqual(attendanceRevision([row],['a']),attendanceRevision([{...row,status:'a'}],['a']));assert.notEqual(attendanceRevision([row],['a']),attendanceRevision([{...row,quranProgress:[{id:'p',activityType:'matn'}]}],['a']));assert.equal(attendanceRevision([row],['a']),attendanceRevision([row,{...row,id:'r2',studentId:'b'}],['a']))});
test('web attendance does not mark planned targets completed and checks before mutation',()=>{const s=readFileSync(new URL('../src/features/attendance/pages/Attendance.tsx',import.meta.url),'utf8');assert.match(s,/outcome: "notCompleted"/);assert.match(s,/attendanceRevision\(latest.data, ids\) !== attendanceRevision\(history, ids\)/);assert.match(s,/}, viewer\);\s*draft.reset/);assert.match(s,/onClick=\{\(\) => void retry\(\)\}>تحديث البيانات/);assert.match(s,/replaceMissingRecords: false/)});
