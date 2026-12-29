import { TABLE_PAGE_SIZE_OPTIONS } from "../hooks/useCursorPagination";

interface CursorPaginationControlsProps {
  page: number;
  pageSize: number;
  totalCount: number | null;
  canPrevious: boolean;
  hasNextPage: boolean;
  loading?: boolean;
  onPageSizeChange: (pageSize: number) => void;
  onPrevious: () => void;
  onNext: () => void;
}

export function CursorPaginationControls({
  page,
  pageSize,
  totalCount,
  canPrevious,
  hasNextPage,
  loading,
  onPageSizeChange,
  onPrevious,
  onNext,
}: CursorPaginationControlsProps) {
  return (
    <nav aria-label="التنقل بين صفحات النتائج" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 12, flexWrap: "wrap" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ color: "var(--muted)", fontSize: 12 }}>
          الصفحة {page}{typeof totalCount === "number" ? ` · إجمالي النتائج ${totalCount.toLocaleString("ar-DZ")}` : ""}
        </span>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--muted)", fontSize: 12 }}>
          عدد الصفوف
          <select
            aria-label="عدد الصفوف في الصفحة"
            value={pageSize}
            disabled={loading}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
            style={{ minWidth: 82 }}
          >
            {TABLE_PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn btn-o" disabled={!canPrevious || loading} onClick={onPrevious}>
          السابق
        </button>
        <button type="button" className="btn btn-o" disabled={!hasNextPage || loading} onClick={onNext}>
          التالي
        </button>
      </div>
    </nav>
  );
}
