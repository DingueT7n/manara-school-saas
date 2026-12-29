export function StatsCard({ icon, value, label, color = "g" }: { icon: string; value: string | number; label: string; color?: string }) {
  return (
    <div className={`sc ${color}`}>
      <div className="si">{icon}</div>
      <div>
        <div className="sv">{value}</div>
        <div className="sl">{label}</div>
      </div>
    </div>
  );
}