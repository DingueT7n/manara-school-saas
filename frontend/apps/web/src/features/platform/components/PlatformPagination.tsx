type Props = {
  page: number;
  pageSize: number;
  total: number;
  disabled?: boolean;
  onPage(page: number): void;
  onSize(size: number): void;
};

export function PlatformPagination({page, pageSize, total, disabled, onPage, onSize}: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return <nav className="pf-actions" aria-label="صفحات النتائج">
    <button type="button" disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>السابق</button>
    <span aria-live="polite">صفحة {page} من {pages}</span>
    <button type="button" disabled={disabled || page >= pages} onClick={() => onPage(page + 1)}>التالي</button>
    <label>عدد النتائج <select disabled={disabled} value={pageSize} onChange={e => onSize(Number(e.target.value))}>
      {[...new Set([10, 20, 25, 50, pageSize])].sort((a,b) => a-b).map(n => <option key={n}>{n}</option>)}
    </select></label>
  </nav>;
}
