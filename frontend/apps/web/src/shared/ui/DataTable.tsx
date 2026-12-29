import { ReactNode } from "react";

export function DataTable({ headers, children }: { headers: ReactNode[]; children: ReactNode }) {
  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="tw" tabIndex={0} role="region" aria-label="جدول البيانات، قابل للتمرير">
        <table>
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th scope="col" key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </div>
  );
}