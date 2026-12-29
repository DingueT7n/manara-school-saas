import { QueryFeedback } from "../../../shared/ui/QueryFeedback";
import { formatPrintDate } from "../../reports/printDocument";
import { CursorPaginationControls } from "../../../shared/ui/CursorPaginationControls";
import { useCursorPagination } from "../../../shared/hooks/useCursorPagination";
import api from "../../../shared/api/api";
import type { DisciplineRecord } from "../../../shared/contracts/index";

export default function StudentDiscipline() {
  const pagination = useCursorPagination<DisciplineRecord>("/discipline-records", 20, api, true);

  return (
    <div className="page act">
      <div className="card student-discipline-intro">
        <div>
          <strong>⚖️ سجل المتابعة التربوية</strong>
          <p>يمكنك الاطلاع على الإجراءات والملاحظات المسجلة في ملفك فقط.</p>
        </div>
        <span>{pagination.loading || pagination.error ? "—" : pagination.totalCount ?? pagination.items.length} سجل</span>
      </div>

      <QueryFeedback loading={pagination.loading} error={pagination.error} empty={false} onRetry={pagination.refetch} />

      <div className="student-discipline-list">
        {pagination.items.length ? pagination.items.map((record) => (
          <article className="card student-discipline-card" key={record.id}>
            <header>
              <strong>{record.punishment}</strong>
              <time>{formatPrintDate(record.occurredOn)}</time>
            </header>
            <dl>
              <div><dt>طريقة الإجراء</dt><dd><span className="b bo">{record.method}</span></dd></div>
              <div><dt>السبب</dt><dd>{record.reason}</dd></div>
              <div><dt>ملاحظات المتابعة</dt><dd>{record.notes || "لا توجد ملاحظات إضافية."}</dd></div>
            </dl>
          </article>
        )) : !pagination.loading && !pagination.error ? (
          <div className="card empty-state">لا توجد عقوبات أو إجراءات تربوية مسجلة في ملفك.</div>
        ) : null}
      </div>

      <CursorPaginationControls
        page={pagination.page}
        pageSize={pagination.pageSize}
        onPageSizeChange={pagination.setPageSize}
        totalCount={pagination.totalCount}
        canPrevious={pagination.canPrevious}
        hasNextPage={pagination.hasNextPage}
        loading={pagination.loading}
        onPrevious={pagination.previousPage}
        onNext={pagination.nextPage}
      />
    </div>
  );
}
