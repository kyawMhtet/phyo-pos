// "▲ 12% vs Nov": how a number moved against an earlier period. Up is good for
// everything it's used on (sales, orders, profit, customers).
export function Delta({
  change,
  against,
  className = "",
}: {
  /** Percent change, or null when there's nothing to compare against. */
  change: number | null;
  against: string;
  className?: string;
}) {
  if (change === null) return null;
  const tone = change > 0 ? "text-good" : change < 0 ? "text-bad" : "text-muted";
  const arrow = change > 0 ? "▲" : change < 0 ? "▼" : "•";
  return (
    <span className={`money inline-flex items-center gap-1 text-xs font-semibold ${tone} ${className}`}>
      <span aria-hidden>{arrow}</span>
      {Math.abs(change)}%
      <span className="font-normal text-muted">{against}</span>
    </span>
  );
}
