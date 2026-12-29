import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canRestore, validateBackupFile } from '../src/features/settings/backupSafety.ts';
import { validDisciplinePeriod, disciplineTextValid } from '../src/features/discipline/disciplineValidation.ts';
const src = path => readFileSync(new URL(`../src/${path}`,import.meta.url),'utf8');
const settings = src('features/settings/pages/Settings.tsx');
test('a dry run authorizes only the identical File and mode, never a file with matching metadata', () => {
  const a = new File(['a'],'school.json',{lastModified:42});
  const b = new File(['b'],'school.json',{lastModified:42});
  assert.equal(a.size,b.size);
  assert.equal(canRestore({file:a,mode:'merge'},a,'merge'),true);
  assert.equal(canRestore({file:a,mode:'merge'},b,'merge'),false);
  assert.equal(canRestore({file:a,mode:'merge'},a,'replace'),false);
  assert.equal(canRestore(null,a,'merge'),false);
  assert.equal(canRestore({file:a,mode:'merge'},null,'merge'),false);
});
test('backup file validation matches the server extension and byte limit', () => {
  assert.equal(validateBackupFile({name:'backup.JSON',size:1}),null);
  assert.equal(validateBackupFile({name:'backup.json',size:25*1024*1024}),null);
  for(const file of [{name:'backup.txt',size:1},{name:'backup.json',size:0},{name:'backup.json',size:25*1024*1024+1}]) assert.ok(validateBackupFile(file));
});
test('restore clears approval before network request and does not report post-commit config failure as restore failure',()=>{
  const body=settings.split('const restoreBackup =')[1].split('  return (')[0];
  assert.match(body,/setRestoreApproval\(null\);[\s\S]*await api.post/);
  assert.match(body,/response.data.dryRun !== dryRun \|\| response.data.mode !== restoreMode/);
  assert.doesNotMatch(body,/loadConfig|configQuery\.refetch/);
  assert.match(body,/setRestoreFile\(null\)/);
});
test('settings configuration is only editable after successful read and actions are serialized',()=>{
  assert.match(settings,/configReady = Boolean\(configQuery.data && !configQuery.loading && !configQuery.error\)/);
  assert.match(settings,/if \(!isAdmin \|\| !configReady\) return/);
  assert.match(settings,/fieldset className="settings-fields modal-fields" disabled=\{settingsBusy\}/);
  assert.match(settings,/runSettingsAction\(\(\) => restoreBackup\(false\)\)/);
});
test('account linking is bound to original viewer and does not hide successful registration',()=>{
  const body=settings.split('const createAccount =')[1].split('const changePassword =')[0];
  assert.match(body,/const viewer = captureViewer\(\)/);
  assert.match(body,/if \(!createdMember\) throw new Error/);
  assert.match(body,/identityUserId: createdMember.userId \}, viewer/);
  assert.match(body,/catch \(linkError\)/);
  assert.match(settings,/normalized === "admin" \? "Admin" : ""/);
});
test('discipline accepts optional date bounds and rejects inverted period',()=>{
  for(const [a,b] of [['',''],['2026-11-26',''],['','2026-11-26'],['2026-11-26','2026-11-26']]) assert.equal(validDisciplinePeriod(a,b),true);
  assert.equal(validDisciplinePeriod('2026-11-26','2026-11-25'),false);
  const page=src('features/discipline/pages/Discipline.tsx');
  assert.equal([...page.matchAll(/if \(!validPeriod\) return null/g)].length,2);
  assert.match(page,/busy=\{saving\}/);
});
test('discipline text bounds match backend validators',()=>{
  const form={punishment:'a'.repeat(500),method:'m'.repeat(200),reason:'r'.repeat(1000),notes:'n'.repeat(2000)};
  assert.equal(disciplineTextValid(form),true);
  for (const key of Object.keys(form)) assert.equal(disciplineTextValid({...form,[key]:form[key]+'x'}),false);
});
test('printing does not wait indefinitely and groups rows without copying prior arrays',()=>{
  const page=src('features/reports/printDocument.ts');
  assert.match(page,/Promise.race\(\[Promise.all\(pending\), timeout\]\)/);
  assert.match(page,/setTimeout\(resolve, 8000\)/);
  assert.match(page,/viewer !== authStorage.viewerKey\(\)/);
  assert.match(page,/if \(group\) group.push\(row\)/);
});
test('responsive navigation has focus handling and hides the closed mobile menu',()=>{
  const layout=src('app/layout/Layout.tsx');
  assert.match(layout,/main.inert = true/);
  assert.match(layout,/main.inert = false/);
  assert.match(layout,/event.key === "Escape"/);
  assert.match(src('app/layout/Topbar.tsx'),/aria-expanded=\{menuOpen\}/);
  assert.match(src('assets/styles.css'),/#sb:not\(\.is-open\) \{ visibility:hidden; \}/);
});
