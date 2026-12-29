import { downloadReportWorkbook, type ReportSheet } from "./reportWorkbook";
import { authStorage } from "../../shared/session/authStorage";
import type { PrintBranding, QuranProgress } from "../../shared/contracts/index";

export type ReportFormat = "pdf" | "excel";

export interface PrintColumn<T> {
  label: string;
  value: (row: T, index: number) => unknown;
  className?: string;
}

export interface PrintDocumentOptions<T> {
  title: string;
  format?: ReportFormat;
  branding: PrintBranding;
  fallbackTenantName?: string | null;
  printedBy: string;
  rows: T[];
  columns: PrintColumn<T>[];
  summaryHtml?: string;
  groupBy?: (row: T) => string;
  landscape?: boolean;
  emptyText?: string;
  notice?: string | null;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function formatPrintDate(value: string | null | undefined): string {
  if (!value) return "—";
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("ar-DZ");
}

export function formatQuranProgress(items: QuranProgress[]): string {
  if (!items?.length) return "—";
  return items
    .map((item) => {
      const outcome = item.outcome === "completed"
        ? "✓"
        : item.outcome === "partial"
          ? "◐"
          : "✗";
      return `${outcome} ${item.displayReference}${item.notes ? ` (${item.notes})` : ""}`;
    })
    .join("، ");
}

function renderRows<T>(rows: T[], columns: PrintColumn<T>[]): string {
  return rows.map((row, index) => `
    <tr>
      ${columns.map((column) => `<td class="${escapeHtml(column.className || "")}">${escapeHtml(column.value(row, index))}</td>`).join("")}
    </tr>`).join("");
}

function renderTable<T>(options: PrintDocumentOptions<T>): string {
  const head = `<thead><tr>${options.columns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join("")}</tr></thead>`;
  if (!options.rows.length) {
    return `<table>${head}<tbody><tr><td colspan="${options.columns.length}" class="empty">${escapeHtml(options.emptyText || "لا توجد بيانات")}</td></tr></tbody></table>`;
  }

  if (!options.groupBy) {
    return `<table>${head}<tbody>${renderRows(options.rows, options.columns)}</tbody></table>`;
  }

  const grouped = new Map<string, T[]>();
  options.rows.forEach((row) => {
    const key = options.groupBy!(row);
    const group = grouped.get(key);
    if (group) group.push(row);
    else grouped.set(key, [row]);
  });

  return [...grouped.entries()].map(([label, rows]) => `
    <section class="print-group">
      <h2>${escapeHtml(label)}</h2>
      <table>${head}<tbody>${renderRows(rows, options.columns)}</tbody></table>
    </section>`).join("");
}
function printWhenImagesReady(popup: Window): void {
  const viewer = authStorage.viewerKey();
  const images = Array.from(popup.document.images);
  const cleanups: Array<() => void> = [];
  const pending = images.map(image => new Promise<void>(resolve => {
    if (image.complete) { resolve(); return; }
    const finish = () => { cleanup(); resolve(); };
    const cleanup = () => { image.removeEventListener("load", finish); image.removeEventListener("error", finish); };
    cleanups.push(cleanup);
    image.addEventListener("load", finish, { once: true });
    image.addEventListener("error", finish, { once: true });
    if (image.complete) finish();
  }));
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<void>(resolve => { timer = setTimeout(resolve, 8000); });
  void Promise.race([Promise.all(pending), timeout]).then(() => {
    clearTimeout(timer);
    cleanups.forEach(cleanup => cleanup());
    if (popup.closed) return;
    if (viewer !== authStorage.viewerKey()) { popup.close(); return; }
    // Do not leave the print workflow waiting indefinitely for a broken logo.
    for (const image of images) if (!image.complete || !image.naturalWidth) image.remove();
    popup.focus();
    popup.print();
  }).catch(() => { /* The browser may close the print window at any time. */ });
}
export function preparePrintWindow(): Window {
  const popup = window.open("", "_blank", "width=1200,height=800");
  if (!popup) throw new Error("تعذر فتح نافذة الطباعة. اسمح بالنوافذ المنبثقة لهذا الموقع.");

  try { popup.opener = null; } catch { /* browser-managed */ }

  popup.document.open();
  popup.document.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8" /><title>جاري تجهيز التقرير...</title></head>
<body style="font-family:Arial,Tahoma,sans-serif;direction:rtl;padding:32px;color:#163c2c">
  جاري تجهيز التقرير للطباعة...
</body>
</html>`);
  popup.document.close();

  return popup;
}

export function openPrintDocument<T>(options: PrintDocumentOptions<T>, preparedWindow?: Window): void {
  if (options.format === "excel") {
    const metadata = new DOMParser().parseFromString(options.summaryHtml || "", "text/html").body.textContent || "";
    const columns = options.columns.map(column => column.label);
    const rows = options.rows.map((row, index) => options.columns.map(column => column.value(row, index)));
    downloadReportWorkbook(options.title, [
      { name: "التقرير", rows: [options.groupBy ? ["المجموعة", ...columns] : columns,
        ...rows.map((row, i) => options.groupBy ? [options.groupBy(options.rows[i]), ...row] : row)] },
      { name: "معلومات التقرير", rows: [["التقرير", options.title], ["المؤسسة", options.branding.tenantName || options.fallbackTenantName],
        ["أعد بواسطة", options.printedBy], ["عدد السجلات", rows.length], ["الملخص", metadata], ["ملاحظة", options.notice]] },
    ]);
    return;
  }
  const popup = preparedWindow || window.open("", "_blank", "width=1200,height=800");
  if (!popup || popup.closed) throw new Error("تعذر فتح نافذة الطباعة. اسمح بالنوافذ المنبثقة لهذا الموقع.");

  try { popup.opener = null; } catch { /* browser-managed */ }

  const tenantName = options.branding.tenantName || options.fallbackTenantName || "المؤسسة";
  const printedAt = new Date().toLocaleString("ar-DZ");
  const logo = options.branding.tenantLogoUrl
    ? `<img src="${escapeHtml(options.branding.tenantLogoUrl)}" alt="شعار ${escapeHtml(tenantName)}" />`
    : "";

  popup.document.open();
  popup.document.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(options.title)} - ${escapeHtml(tenantName)}</title>
  <style>
    @page { size: A4 ${options.landscape === false ? "portrait" : "landscape"}; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Tahoma, sans-serif; color: #163c2c; background: #fff; font-size: 10px; }
    .doc-header { display: grid; grid-template-columns: 84px 1fr 260px; gap: 14px; align-items: center; border: 1.5px solid #c69a34; border-radius: 10px; padding: 10px 14px; margin-bottom: 12px; background: #fffdf7; }
    .doc-header img { width: 70px; height: 70px; object-fit: contain; border-radius: 50%; }
    .doc-title h1 { margin: 0 0 5px; font-size: 20px; color: #0c4931; }
    .doc-title strong { font-size: 14px; }
    .meta { display: grid; gap: 4px; border-right: 1px solid #e4d6ae; padding-right: 12px; }
    .meta div { display: flex; justify-content: space-between; gap: 10px; }
    .summary { margin: 0 0 10px; padding: 8px 12px; border: 1px solid #d9e5df; border-radius: 8px; background: #f7fbf9; line-height: 1.7; }
    .notice { margin: 0 0 10px; padding: 7px 10px; border: 1px solid #d6a32f; background: #fff7d8; border-radius: 7px; }
    table { width: 100%; border-collapse: collapse; table-layout: auto; margin-bottom: 10px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td { border: 1px solid #9fb7ab; padding: 5px 4px; text-align: center; vertical-align: middle; }
    th { background: #0c4931; color: #fff; font-weight: 700; white-space: nowrap; }
    tbody tr:nth-child(even) { background: #f5faf7; }
    td.numeric { direction: ltr; font-variant-numeric: tabular-nums; }
    td.wide { text-align: right; min-width: 130px; }
    .empty { padding: 30px; color: #667; }
    .print-group { break-before: auto; margin-top: 12px; }
    .print-group h2 { margin: 0 0 6px; padding: 7px 10px; background: #eaf4ef; border-right: 4px solid #c69a34; font-size: 14px; }
    .footer { margin-top: 10px; text-align: center; color: #6c7d74; font-size: 9px; }
    @media print { .no-print { display: none !important; } }
  </style>
</head>
<body>
  <header class="doc-header">
    <div>${logo}</div>
    <div class="doc-title"><strong>${escapeHtml(tenantName)}</strong><h1>${escapeHtml(options.title)}</h1></div>
    <div class="meta">
      <div><span>تاريخ الطباعة</span><b>${escapeHtml(printedAt)}</b></div>
      <div><span>طبع بواسطة</span><b>${escapeHtml(options.printedBy)}</b></div>
      <div><span>عدد السجلات</span><b>${options.rows.length.toLocaleString("ar-DZ")}</b></div>
    </div>
  </header>
  ${options.summaryHtml ? `<div class="summary">${options.summaryHtml}</div>` : ""}
  ${options.notice ? `<div class="notice">${escapeHtml(options.notice)}</div>` : ""}
  ${renderTable(options)}
  <div class="footer">تم إنشاء هذا المستند من نظام منارة القرآن.</div>
</body>
</html>`);
  popup.document.close();
  printWhenImagesReady(popup);
}

export interface CustomPrintDocumentOptions {
  title: string;
  format?: ReportFormat;
  branding: PrintBranding;
  fallbackTenantName?: string | null;
  printedBy: string;
  bodyHtml: string;
  excelSheets?: ReportSheet[];
  landscape?: boolean;
  recordCount?: number;
  extraCss?: string;
}

/**
 * Opens a print document with the same tenant branding/header used by tabular reports.
 * bodyHtml must be assembled from escaped values (use escapeHtml) by the caller.
 */
export function openCustomPrintDocument(options: CustomPrintDocumentOptions, preparedWindow?: Window): void {
  if (options.format === "excel") {
    if (!options.excelSheets) throw new Error("صيغة Excel غير متاحة لهذا التقرير.");
    downloadReportWorkbook(options.title, options.excelSheets);
    return;
  }
  const popup = preparedWindow || window.open("", "_blank", "width=1200,height=800");
  if (!popup || popup.closed) throw new Error("تعذر فتح نافذة الطباعة. اسمح بالنوافذ المنبثقة لهذا الموقع.");

  try { popup.opener = null; } catch { /* browser-managed */ }

  const tenantName = options.branding.tenantName || options.fallbackTenantName || "المؤسسة";
  const printedAt = new Date().toLocaleString("ar-DZ");
  const logo = options.branding.tenantLogoUrl
    ? `<img src="${escapeHtml(options.branding.tenantLogoUrl)}" alt="شعار ${escapeHtml(tenantName)}" />`
    : "";

  popup.document.open();
  popup.document.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(options.title)} - ${escapeHtml(tenantName)}</title>
  <style>
    @page { size: A4 ${options.landscape === false ? "portrait" : "landscape"}; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Tahoma, sans-serif; color: #163c2c; background: #fff; font-size: 10px; }
    .doc-header { display: grid; grid-template-columns: 84px 1fr 260px; gap: 14px; align-items: center; border: 1.5px solid #c69a34; border-radius: 10px; padding: 10px 14px; margin-bottom: 12px; background: #fffdf7; }
    .doc-header img { width: 70px; height: 70px; object-fit: contain; border-radius: 50%; }
    .doc-title h1 { margin: 0 0 5px; font-size: 20px; color: #0c4931; }
    .doc-title strong { font-size: 14px; }
    .meta { display: grid; gap: 4px; border-right: 1px solid #e4d6ae; padding-right: 12px; }
    .meta div { display: flex; justify-content: space-between; gap: 10px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td { border: 1px solid #9fb7ab; padding: 5px 4px; text-align: center; vertical-align: middle; }
    th { background: #0c4931; color: #fff; font-weight: 700; }
    tbody tr:nth-child(even) { background: #f5faf7; }
    .summary { margin: 0 0 10px; padding: 8px 12px; border: 1px solid #d9e5df; border-radius: 8px; background: #f7fbf9; line-height: 1.7; }
    .student-report { break-before: page; }
    .student-report:first-child { break-before: auto; }
    .student-heading { margin: 12px 0 7px; padding: 7px 10px; background: #eaf4ef; border-right: 4px solid #c69a34; }
    .footer { margin-top: 10px; text-align: center; color: #6c7d74; font-size: 9px; }
    ${options.extraCss || ""}
  </style>
</head>
<body>
  <header class="doc-header">
    <div>${logo}</div>
    <div class="doc-title"><strong>${escapeHtml(tenantName)}</strong><h1>${escapeHtml(options.title)}</h1></div>
    <div class="meta">
      <div><span>تاريخ الطباعة</span><b>${escapeHtml(printedAt)}</b></div>
      <div><span>طبع بواسطة</span><b>${escapeHtml(options.printedBy)}</b></div>
      ${typeof options.recordCount === "number" ? `<div><span>عدد السجلات</span><b>${options.recordCount.toLocaleString("ar-DZ")}</b></div>` : ""}
    </div>
  </header>
  ${options.bodyHtml}
  <div class="footer">تم إنشاء هذا المستند من نظام منارة القرآن.</div>
</body>
</html>`);
  popup.document.close();
  printWhenImagesReady(popup);
}
