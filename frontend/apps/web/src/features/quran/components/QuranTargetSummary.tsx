import type { QuranProgress, QuranTarget } from "../../../shared/contracts/index";

const activityLabels: Record<string, string> = {
  memorization: "حفظ",
  revision: "مراجعة",
  matn: "متون",
};

const outcomeLabels: Record<string, string> = {
  completed: "مكتمل",
  partial: "جزئي",
  notCompleted: "لم يتم",
};

export function QuranTargetSummary({
  items,
  showOutcome = false,
  emptyText = "لا توجد أهداف قرآنية",
}: {
  items: Array<QuranTarget | QuranProgress>;
  showOutcome?: boolean;
  emptyText?: string;
}) {
  if (!items.length) return <span className="quran-summary-empty">{emptyText}</span>;

  return (
    <div className="quran-summary-list">
      {items.map((item) => {
        const outcome = "outcome" in item ? item.outcome : null;
        return (
          <span
            className={`quran-summary-chip is-${item.activityType}${outcome ? ` outcome-${outcome}` : ""}`}
            key={item.id || `${item.activityType}-${item.targetType}-${item.sortOrder}`}
            title={item.notes || undefined}
          >
            <b>{activityLabels[item.activityType] || item.activityType}</b>
            <span>{item.displayReference}</span>
            {showOutcome && outcome && <em>{outcomeLabels[outcome] || outcome}</em>}
          </span>
        );
      })}
    </div>
  );
}