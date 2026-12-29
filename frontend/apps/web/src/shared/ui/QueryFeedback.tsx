type Props = { loading: boolean; error: string; empty?: boolean; onRetry: () => unknown };

export function QueryFeedback({ loading, error, empty, onRetry }: Props) {
  if (loading) return <div className="query-feedback" role="status">جارٍ تحميل البيانات...</div>;
  if (error) return <div className="alert aw query-feedback" role="alert">
    <span>{error}</span><button type="button" className="btn btn-o btn-sm" onClick={() => void onRetry()}>إعادة المحاولة</button>
  </div>;
  if (empty) return <div className="query-feedback" role="status">لا توجد نتائج مطابقة.</div>;
  return null;
}
