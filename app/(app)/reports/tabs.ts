import type { Dictionary } from "@/lib/i18n";

export type ReportRange = "today" | "7d" | "30d" | "all";

// The tabs across the top of every Reports screen.
export function reportTabs(dict: Dictionary, active: ReportRange | "months") {
  const ranges: { value: ReportRange; label: string }[] = [
    { value: "today", label: dict.reports.today },
    { value: "7d", label: dict.reports.last7 },
    { value: "30d", label: dict.reports.last30 },
    { value: "all", label: dict.reports.allTime },
  ];
  return [
    ...ranges.map((range) => ({
      href: `/reports?range=${range.value}`,
      label: range.label,
      active: active === range.value,
    })),
    { href: "/reports/months", label: dict.months.tab, active: active === "months" },
  ];
}
