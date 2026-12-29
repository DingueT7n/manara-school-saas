import {test} from "node:test";
import assert from "node:assert/strict";
import {unzipSync, strFromU8} from "fflate";
import {buildWorkbook} from "../src/features/reports/reportWorkbook.ts";

test("Arabic workbooks preserve numeric cells and keep formula-like values as text", () => {
  const files = unzipSync(buildWorkbook([
    {name:"الحضور & الغياب", rows:[["=SUM(A1:A5)", 17, "<طالب>", null]]},
    {name:"ملخص", rows:[[0]]},
  ]));
  const book = strFromU8(files["xl/workbook.xml"]);
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  assert.match(book, /الحضور &amp; الغياب/);
  assert.match(sheet, /rightToLeft="1"/);
  assert.match(sheet, /<v>17<\/v>/);
  assert.match(sheet, /&lt;طالب&gt;/);
  assert.match(sheet, /inlineStr.*=SUM/);
  assert.doesNotMatch(sheet, /<f>/);
  assert.ok(files["xl/worksheets/sheet2.xml"]);
});
