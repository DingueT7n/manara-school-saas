import { strToU8, zipSync } from "fflate";
import { download } from "./download.ts";

export type ReportSheet = {name: string; rows: unknown[][]};
const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006";
const media = "application/vnd.openxmlformats-officedocument.spreadsheetml";
function escapeXml(value: unknown) {
  return String(value ?? "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,"")
    .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
}

// Inline strings keep user-entered text, including leading '=', out of formula cells.
function cell(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? `<c><v>${value}</v></c>`
    : `<c t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

export function buildWorkbook(sheets: ReportSheet[]) {
  const files: Record<string, Uint8Array> = {};
  const types = [], names = [], links = [];
  for (const [index, sheet] of sheets.entries()) {
    const id = index + 1;
    const path = `worksheets/sheet${id}.xml`;
    types.push(`<Override PartName="/xl/${path}" ContentType="${media}.worksheet+xml"/>`);
    names.push(`<sheet name="${escapeXml(sheet.name)}" sheetId="${id}" r:id="rId${id}"/>`);
    links.push(`<Relationship Id="rId${id}" Type="${rel}/worksheet" Target="${path}"/>`);
    const rows = sheet.rows.map(row => `<row>${row.map(cell).join("")}</row>`).join("");
    files["xl/"+path] = strToU8(`<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"/></sheetViews><sheetFormatPr defaultColWidth="22" defaultRowHeight="18"/><sheetData>${rows}</sheetData></worksheet>`);
  }
  files["[Content_Types].xml"] = strToU8(`<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${media}.sheet.main+xml"/>${types.join("")}</Types>`);
  files["_rels/.rels"] = strToU8(`<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  files["xl/workbook.xml"] = strToU8(`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${names.join("")}</sheets></workbook>`);
  files["xl/_rels/workbook.xml.rels"] = strToU8(`<Relationships xmlns="${pkg}/relationships">${links.join("")}</Relationships>`);
  return zipSync(files, {level: 1});
}

export function downloadReportWorkbook(title: string, sheets: ReportSheet[]) {
  download(new Blob([new Uint8Array(buildWorkbook(sheets))], {type: media + ".sheet"}), title + ".xlsx");
}
