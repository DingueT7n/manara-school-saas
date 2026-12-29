import type { ReactNode } from 'react';
export function PlatformTable({ headers, rows }: {
    headers: string[];
    rows: ReactNode[][];
}) {
    if (!rows.length)
        return <p className="pf-muted" role="status">لا توجد بيانات.</p>;
    return <div className="pf-table" tabIndex={0} role="region" aria-label="جدول البيانات"><table><thead><tr>{headers.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v ?? '—'}</td>)}</tr>)}</tbody></table></div>;
}
export function Metric({ label, value }: {
    label: string;
    value: ReactNode;
}) { return <div className="pf-metric"><span>{label}</span><strong>{value ?? '—'}</strong></div>; }
export const fmt = (n: number | null | undefined) => n == null ? '—' : new Intl.NumberFormat('ar').format(n);
export const date = (s: string | null | undefined) => s && Number.isFinite(Date.parse(s)) ? new Date(s).toLocaleString('ar') : '—';
export const bytes = (n: number) => { const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']; let i = 0; while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
} return `${n.toLocaleString('ar', { maximumFractionDigits: 1 })} ${units[i]}`; };
