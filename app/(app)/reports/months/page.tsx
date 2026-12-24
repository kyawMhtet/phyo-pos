import Link from "next/link";
import { getDictionary } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";
import {
  before,
  byMonth,
  comparisonCutoff,
  getSalesData,
  percentChange,
  summarize,
  type SalesData,
} from "@/lib/monthly";
import { fill } from "@/lib/text";
import {
  addMonths,
  dayOfMonth,
  formatMonth,
  formatShortMonth,
  monthKey,
  startOfMonth,
} from "@/lib/time";
import { ChartIcon, ChevronIcon } from "@/components/icons";
import { PageHelp } from "@/components/page-help";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DailyBars } from "@/components/ui/daily-bars";
import { Delta } from "@/components/ui/delta";
import { Empty, FilterTabs, Page, PageHeader, SectionTitle } from "@/components/ui/page";
import { reportTabs } from "../tabs";

const CHART_MONTHS = 12;
const EMPTY: SalesData = { orders: [], items: [], returns: [], expenses: [] };

export default async function MonthsPage() {
  const { dict } = await getDictionary();
  const t = dict.months;
  const data = await getSalesData();
  const buckets = byMonth(data);

  const thisMonth = startOfMonth();
  const firstDates = [...data.orders, ...data.returns, ...data.expenses].map((row) => row.createdAt);
  const first = firstDates.length
    ? startOfMonth(new Date(Math.min(...firstDates.map((date) => date.getTime()))))
    : thisMonth;

  // Every month from the first sale to now, gaps included, newest first. Each is
  // compared with the month before; this month, with the same days of last month.
  const months: {
    start: Date;
    key: string;
    summary: ReturnType<typeof summarize>;
    previousRevenue: number | null;
    previousLabel: string;
  }[] = [];
  for (let start = thisMonth; start >= first; start = addMonths(start, -1)) {
    const key = monthKey(start);
    const previousStart = addMonths(start, -1);
    const previous = buckets.get(monthKey(previousStart)) ?? EMPTY;
    const current = start.getTime() === thisMonth.getTime();
    months.push({
      start,
      key,
      summary: summarize(buckets.get(key) ?? EMPTY),
      previousRevenue:
        previousStart >= first
          ? summarize(before(previous, comparisonCutoff(start, previousStart))).revenue
          : null,
      previousLabel: current
        ? fill(t.vsSameDays, { month: formatShortMonth(previousStart), day: dayOfMonth() })
        : fill(t.vs, { month: formatShortMonth(previousStart) }),
    });
  }

  const chart = months
    .slice(0, CHART_MONTHS)
    .reverse()
    .map((month) => ({ label: formatShortMonth(month.start), value: month.summary.revenue }));

  return (
    <Page>
      <PageHeader title={dict.reports.title} help={<PageHelp topic="months" dict={dict} />} />
      <FilterTabs tabs={reportTabs(dict, "months")} />

      {data.orders.length === 0 ? (
        <Empty icon={<ChartIcon />} title={dict.reports.noData} />
      ) : (
        <>
          {chart.length > 1 && (
            <Card className="space-y-3">
              <SectionTitle>{t.salesByMonth}</SectionTitle>
              <DailyBars data={chart} unit={dict.common.currency} />
            </Card>
          )}

          <section className="space-y-3">
            <SectionTitle>{t.allMonths}</SectionTitle>
            <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
              {months.map((month) => {
                const { summary } = month;
                return (
                  <li key={month.key}>
                    <Link
                      href={`/reports/months/${month.key}`}
                      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-sunken/60"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                          {formatMonth(month.start)}
                          {month.start.getTime() === thisMonth.getTime() && (
                            <Badge tone="info">{t.soFar}</Badge>
                          )}
                        </p>
                        <p className="money text-sm text-muted">
                          {summary.orderCount === 1
                            ? t.orderOne
                            : fill(t.ordersCount, { n: summary.orderCount })}{" "}
                          ·{" "}
                          <span className={summary.netProfit < 0 ? "text-bad" : ""}>
                            {fill(t.profitShort, { amount: formatMoney(summary.netProfit) })}
                          </span>
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="money font-semibold">
                          {formatMoney(summary.revenue)}
                          <span className="ml-1 text-sm font-medium text-muted">
                            {dict.common.currency}
                          </span>
                        </p>
                        {month.previousRevenue !== null && (
                          <Delta
                            change={percentChange(summary.revenue, month.previousRevenue)}
                            against={month.previousLabel}
                          />
                        )}
                      </div>
                      <ChevronIcon className="h-4 w-4 shrink-0 text-muted" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </Page>
  );
}
