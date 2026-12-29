import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const src=fileURLToPath(new URL('../src/',import.meta.url));
const read=(path)=>readFileSync(resolve(src,path),'utf8');
const walk=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(resolve(dir,entry.name)):[resolve(dir,entry.name)]);
const files=walk(src).filter(f=>/\.tsx?$/.test(f));
const dependencies=(source)=>[...source.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["'](\.[^"']+)["']/g)].map(m=>m[1]);
const target=(f,s)=>{const path=resolve(dirname(f),s);return [path,path+'.ts',path+'.tsx',resolve(path,'index.ts')].find(p=>existsSync(p)&&(!existsSync(p+'/')||/\.tsx?$/.test(p)));};
test('local imports resolve and shared modules do not depend on feature pages or app shell', () => {
  for(const f of files) for(const dep of dependencies(readFileSync(f,'utf8'))) {
    const resolved=target(f,dep);assert.ok(resolved,`${relative(src,f)}: ${dep}`);
    if(relative(src,f).startsWith('shared/')) assert.doesNotMatch(relative(src,resolved),/^(features|app)\//);
  }
});
test('existing route paths and exact role guards are preserved; pages load lazily', () => {
  const app=read('app/App.tsx');
  const paths=[...app.matchAll(/<Route path="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(paths,['/','/login','/select-tenant','/forgot-password','/reset-password','dashboard','students','students/:id','teachers','groups','sessions','schedule','attendance','quran','exams','examscores','fees','discipline','my-discipline','my-attendance','audit','settings','*']);
  assert.match(app,/<ProtectedRoute>[\s\S]*?<Layout\s*\/>[\s\S]*?<\/ProtectedRoute>/);
  const expected={teachers:['admin','teacher','viewer'],fees:['admin','teacher','viewer'],discipline:['admin','teacher'],'my-discipline':['student'],'my-attendance':['student'],audit:['admin']};
  for(const [route,roles] of Object.entries(expected)) assert.ok(app.includes(`path="${route}" element={<RoleRoute allowed={${JSON.stringify(roles).replaceAll(',',', ')}}`),route);
  assert.equal([...app.matchAll(/= lazy\(\(\) => import\(/g)].length,21);
});
test('all seven migrated features expose their writes from feature API modules', () => {
  for(const [feature,api,page] of [['students','student','Students'],['teachers','teacher','Teachers'],['groups','group','Groups'],['sessions','session','Sessions'],['exams','exam','Exams'],['fees','fee','Fees'],['discipline','discipline','Discipline']]) {
    assert.ok(existsSync(resolve(src,`features/${feature}/api/${api}Api.ts`)));
    assert.match(read(`features/${feature}/pages/${page}.tsx`),new RegExp(`${api}Api\\.`));
    assert.match(read(`features/${feature}/pages/${page}.tsx`),/useExclusiveAction\(\)/);
  }
});
