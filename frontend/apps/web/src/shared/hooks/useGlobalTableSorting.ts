import { useEffect } from "react";

function parseComparable(value: string): string | number {
  const normalized = value.trim().replaceAll("٬", "").replaceAll(",", "");
  const number = Number(normalized.replace(/[^0-9.+-]/g, ""));
  if (normalized && Number.isFinite(number) && /\d/.test(normalized)) return number;
  const date = Date.parse(normalized);
  if (/\d{1,4}[\/-]\d{1,2}[\/-]\d{1,4}/.test(normalized) && Number.isFinite(date)) return date;
  return normalized;
}

export function useGlobalTableSorting(): void {
  useEffect(() => {
    const collator = new Intl.Collator("ar", { numeric: true, sensitivity: "base" });

    const decorateTable = (table: HTMLTableElement) => {
      if (table.dataset.reactSortable !== undefined || table.dataset.sortable === "false") return;
      table.querySelectorAll<HTMLTableCellElement>("thead th").forEach((header) => {
        const label = header.textContent?.trim() || "";
        if (/إجراءات|actions?/i.test(label) || header.colSpan > 1) return;
        header.classList.add("globally-sortable-header");
        header.tabIndex = 0;
        header.setAttribute("role", "button");
        if (!header.hasAttribute("aria-sort")) header.setAttribute("aria-sort", "none");
      });
    };

    const decorate = (root: ParentNode = document) => {
      if (root instanceof HTMLTableElement) decorateTable(root);
      root.querySelectorAll<HTMLTableElement>("table:not([data-react-sortable]):not([data-sortable='false'])")
        .forEach(decorateTable);
    };

    const sortFromHeader = (header: HTMLTableCellElement) => {
      const table = header.closest("table");
      if (!table || table.dataset.reactSortable !== undefined || table.dataset.sortable === "false") return;
      const headers = Array.from(header.parentElement?.children || []);
      const column = headers.indexOf(header);
      const body = table.tBodies.item(0);
      if (column < 0 || !body) return;

      const direction = header.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
      headers.forEach((cell) => cell.setAttribute("aria-sort", cell === header ? direction : "none"));

      const rows = Array.from(body.rows);
      if (rows.some((row) => row.cells.length <= column || row.cells[column].colSpan > 1)) return;
      rows.sort((left, right) => {
        const a = parseComparable(left.cells[column].textContent || "");
        const b = parseComparable(right.cells[column].textContent || "");
        const comparison = typeof a === "number" && typeof b === "number"
          ? a - b
          : collator.compare(String(a), String(b));
        return direction === "ascending" ? comparison : -comparison;
      });
      rows.forEach((row) => body.appendChild(row));
    };

    const click = (event: MouseEvent) => {
      if ((event.target as Element).closest(".table-sort-button")) return;
      const header = (event.target as Element).closest<HTMLTableCellElement>("th.globally-sortable-header");
      if (header) sortFromHeader(header);
    };
    const keydown = (event: KeyboardEvent) => {
      const header = (event.target as Element).closest<HTMLTableCellElement>("th.globally-sortable-header");
      if (!header || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      sortFromHeader(header);
    };

    decorate();
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => mutation.addedNodes.forEach((node) => {
        if (node instanceof Element) decorate(node);
      }));
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", click);
    document.addEventListener("keydown", keydown);
    return () => {
      observer.disconnect();
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", keydown);
    };
  }, []);
}
