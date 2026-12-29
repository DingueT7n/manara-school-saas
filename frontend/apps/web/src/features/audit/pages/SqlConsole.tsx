export default function SqlConsole() {
  return (
    <div className="page act">
      <div className="alert aw">
        وحدة SQL المباشر غير متوفرة في backend .NET، ولذلك أزيل الاستدعاء القديم إلى
        <code style={{ marginInline: 4 }}>/api/v1/sql</code>
        لتجنب طلبات 404 ولأسباب أمنية.
      </div>
    </div>
  );
}