import { Component, Suspense, type ReactNode } from "react";

export function PageLoading() {
  return <div className="card empty-state" role="status" aria-live="polite">جارٍ تحميل الصفحة...</div>;
}

class PageErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(previous: Readonly<{ children: ReactNode; resetKey: string }>) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="card empty-state" role="alert">
      <p>تعذر عرض الصفحة. حاول تحديثها.</p>
      <button type="button" className="btn btn-p" onClick={() => window.location.reload()}>تحديث الصفحة</button>
    </div>;
  }
}

export function RouteBoundary({ children, resetKey }: { children: ReactNode; resetKey: string }) {
  return <PageErrorBoundary resetKey={resetKey}>
    <Suspense fallback={<PageLoading />}>{children}</Suspense>
  </PageErrorBoundary>;
}
