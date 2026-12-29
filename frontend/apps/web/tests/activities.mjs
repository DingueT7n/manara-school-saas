import { buildSync } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const temp = mkdtempSync(join(tmpdir(), 'school-activities-'));
try {
  buildSync({
    stdin: { resolveDir: root, loader: 'tsx', contents: `
      import assert from 'node:assert/strict';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { QuranTargetEditor, createQuranProgress, validateQuranTargets } from './src/features/quran/components/QuranTargetEditor';
      const catalog = { surahs: [
        {number: 2, nameArabic: 'البقرة', nameEnglish: 'Al-Baqarah', ayahCount: 286},
        {number: 3, nameArabic: 'آل عمران', nameEnglish: 'Ali Imran', ayahCount: 200}
      ], hizbs: [{number: 1}] };
      const range = {...createQuranProgress(), surahNumber: 2, endSurahNumber: 3, fromAyah: 280, toAyah: 5};
      const matn = {...createQuranProgress('matn'), matnName: 'تحفة الأطفال', fromVerse: 2, toVerse: 5};
      assert.equal(validateQuranTargets([range, {...range, activityType: 'revision'}, matn], catalog), null);
      assert.ok(validateQuranTargets([{...range, endSurahNumber: 2}], catalog));
      assert.ok(validateQuranTargets([{...range, toAyah: 201}], catalog));
      assert.equal(validateQuranTargets([{...range, endSurahNumber: undefined, fromAyah: 1, toAyah: 5}], catalog), null);
      assert.ok(validateQuranTargets([{...matn, fromVerse: 6}], catalog));
      assert.ok(validateQuranTargets([matn, {...matn}], catalog));
      assert.equal(validateQuranTargets([matn, {...matn, matnName: 'الأجرومية'}], catalog), null);
      const matnHtml = renderToStaticMarkup(<QuranTargetEditor value={[matn]} onChange={() => {}} catalog={catalog} withOutcome />);
      assert.ok(matnHtml.includes('اسم المتن') && matnHtml.includes('من البيت') && matnHtml.includes('إلى البيت'));
      assert.ok(!matnHtml.includes('نوع الهدف'));
      const rangeHtml = renderToStaticMarkup(<QuranTargetEditor value={[range]} onChange={() => {}} catalog={catalog} withOutcome />);
      assert.ok(rangeHtml.includes('من سورة') && rangeHtml.includes('إلى سورة'));
      assert.ok(rangeHtml.includes('max="286"') && rangeHtml.includes('max="200"'));
      const multiHtml = renderToStaticMarkup(<QuranTargetEditor value={[range, {...range, activityType: 'revision'}, matn]} onChange={() => {}} catalog={catalog} withOutcome />);
      assert.equal((multiHtml.match(/quran-target-row-head/g) || []).length, 3);
      console.log('Web: 12 activity validation/render checks passed.');
    ` },
    bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', outfile: join(temp, 'checks.mjs'),
    banner: {js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"},
  });
  await import(pathToFileURL(join(temp, 'checks.mjs')).href);
} finally { rmSync(temp, { recursive: true, force: true }); }
