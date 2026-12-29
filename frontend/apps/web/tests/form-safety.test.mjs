import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wholeNumber, nonNegativeAmount, validOptionalAgeRange, keepSelectedOption } from '../src/shared/utils/formValidation.ts';
const src = p => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
test('integer fields reject fractional, negative and non-finite values', () => {
  for (const value of [-1, 1.5, NaN, Infinity, 721]) assert.equal(wholeNumber(value, 0, 720), false);
  assert.equal(wholeNumber(0, 0, 720), true);
  assert.equal(wholeNumber(720, 1, 720), true);
});
test('monetary fields accept zero but reject invalid and out-of-range values', () => {
  for (const value of [-1, NaN, Infinity, 1e16]) assert.equal(nonNegativeAmount(value), false);
  for (const value of [0, 1.5, 30000]) assert.equal(nonNegativeAmount(value), true);
});
test('age filters allow optional endpoints but reject inverted or invalid ranges', () => {
  for (const [min,max] of [['',''],['0',''],['','120'],['8','12'],['12','12']]) assert.equal(validOptionalAgeRange(min,max),true);
  for (const [min,max] of [['12','8'],['-1',''],['','121'],['1.5',''],['NaN','']]) assert.equal(validOptionalAgeRange(min,max),false);
});
test('selected lookup survives a new search without duplicate options', () => {
  const selected = {id:'a',fullName:'A'};
  const latest = [{id:'b',fullName:'B'}];
  assert.deepEqual(keepSelectedOption(latest,selected),[selected,...latest]);
  assert.equal(keepSelectedOption(latest,null),latest);
  const refreshed = [{id:'a',fullName:'A updated'}];
  assert.equal(keepSelectedOption(refreshed,selected),refreshed);
});
test('all five management dialogs disable controls during mutations', () => {
  const modal = src('shared/ui/Modal.tsx');
  assert.match(modal, /<fieldset className="modal-fields" disabled=\{busy\}/);
  for (const page of ['students/pages/Students','teachers/pages/Teachers','groups/pages/Groups','sessions/pages/Sessions','fees/pages/Fees']) {
    assert.match(src(`features/${page}.tsx`), /open=\{open\}\s+busy=\{saving\}/);
  }
});
test('student filter blocks invalid queries and printing while a search is unsettled', () => {
  const page = src('features/students/pages/Students.tsx');
  assert.match(page,/if \(!validAges\) return null/);
  assert.equal([...page.matchAll(/if \(!validAges \|\| !searchSettled\) return;/g)].length,2);
  assert.match(page,/useSchoolReferenceData\(true\)/);
  assert.match(page,/edit\?\.quranLevelId === form.quranLevelId \? null/);
});
test('session group change cannot carry teacher from previous group', () => {
  const page = src('features/sessions/pages/Sessions.tsx');
  assert.match(page,/teacherId: group\?\.teacherId \|\| ""/);
  assert.match(page,/wholeNumber\(form.durationMin, 1, 720\)/);
  assert.match(page,/form.quranTargets.length && !window.confirm/);
});
test('fee lookup only loads when dialog is open and saves the selected student', () => {
  const page = src('features/fees/pages/Fees.tsx');
  assert.match(page,/useApi<StudentLookup\[\]>\(open \? studentLookupUrl : null/);
  assert.match(page,/keepSelectedOption\(lookup.data \|\| \[\], selectedStudent\)/);
  assert.match(page,/selectedStudent\?\.id !== form.studentId/);
  assert.match(page,/nextStatus === "paid" \? localDate\(\) : null/);
  assert.match(page,/pagination.loading \|\| pagination.error \? "—"/);
});
test('teacher editing preserves nullable salary and custom degree', () => {
  const page = src('features/teachers/pages/Teachers.tsx');
  assert.match(page,/salary: teacher.salary,/);
  assert.match(page,/degree: teacher.degree \|\| "",/);
  assert.match(page,/list="teacher-degrees"/);
  assert.match(page,/\?status=\$\{encodeURIComponent\(statusFilter\)\}/);
});
