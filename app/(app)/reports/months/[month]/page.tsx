import Link from "next/link";
import { notFound } from "next/navigation";
import { getProductLines } from "@/lib/db/queries";
import { getDictionary } from "@/lib/i18n";
import { sizeLabel, stockAsPacks, stockCostValue } from "@/lib/catalog";
import { formatMoney } from "@/lib/money";
import {
  before,
  bestSellers,
  byMonth,
  comparisonCutoff,
  customerBreakdown,
  firstSaleMonth,
  getSalesData,
  paymentsByMethod,
  percentChange,
  summarize,
  type SalesData,
} from "@/lib/monthly";
import { paymentMethodLabels } from "@/lib/orders";
import { fill } from "@/lib/text";
import {
  addDays,
  addMonths,
  dayOfMonth,
  daysInMonth,
  formatMonth,
  formatShortDate,
  formatShortMonth,
  monthKey,
  parseMonthKey,
  startOfMonth,
} from "@/lib/time";
import { BackIcon, ChartIcon, ChevronIcon } from "@/components/icons";
import { PageHelp } from "@/components/page-help";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DailyBars } from "@/components/ui/daily-bars";
import { Delta } from "@/components/ui/delta";
import { Empty, Page, PageHeader, SectionTitle, Stat } from "@/components/ui/page";

const TOP = 5;
const EMPTY: SalesData = { orders: [], items: [], returns: [], expenses: [] };

export default async function MonthPage({ params }: { params: Promise<{ month: string }> }) {
  const { dict } = await getDictionary();
  const t = dict.months;
  const { month: key } = await params;
  const start = parseMonthKey(key);
  const thisMonth = startOfMonth();
  if (!start || start > thisMonth) notFound();

  const end = addMonths(start, 1);
  const previousStart = addMonths(start, -1);
  const isCurrent = start.getTime() === thisMonth.getTime();

  const [data, lines, firstMonth] = await Promise.all([
    getSalesData(previousStart, end),
    getProductLines(),
    firstSaleMonth(),
  ]);
  const buckets = byMonth(data);
  const month = buckets.get(key) ?? EMPTY;
  const previous = before(
    buckets.get(monthKey(previousStart)) ?? EMPTY,
    comparisonCutoff(start, previousStart)
  );

  const summary = summarize(month);
  const last = summarize(previous);
  const hasLast = previous.orders.length > 0;
  const against = isCurrent
    ? fill(t.vsSameDays, { month: formatShortMonth(previousStart), day: dayOfMonth() })
    : fill(t.vs, { month: formatShortMonth(previousStart) });
  const change = (current: number, earlier: number) =>
    hasLast ? <Delta change={percentChange(current, earlier)} against={against} /> : null;

  const days = isCurrent ? dayOfMonth() : daysInMonth(start);
  const daily = Array.from({ length: days }, (_, index) => {
    const dayStart = addDays(start, index);
    const dayEnd = addDays(dayStart, 1);
    const inDay = (row: { createdAt: Date }) => row.createdAt >= dayStart && row.createdAt < dayEnd;
    return {
      label: formatShortDate(dayStart),
      value:
        month.orders.filter(inDay).reduce((sum, o) => sum + o.total, 0) -
        month.returns.filter(inDay).reduce((sum, r) => sum + r.amount, 0),
    };
  });

  const sellers = bestSellers(month);
  const soldIds = new Set(month.items.map((item) => item.productId));
  const notSold = lines.flatMap((line) =>
    line.sizes
      .filter((size) => size.isActive && size.packs.length > 0 && size.stock > 0)
      .filter((size) => !soldIds.has(size.id))
      .map((size) => ({
        id: size.id,
        lineId: line.id,
        name: sizeLabel(line.name, size.name),
        stock: stockAsPacks(size.stock, size.packs, line.stockUnit),
        value: stockCostValue(size),
      }))
  );
  // The most money sitting on the shelf first.
  notSold.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const people = await customerBreakdown(month, start);
  const payments = paymentsByMethod(month);
  const methodLabels = paymentMethodLabels(dict);
  const currency = dict.common.currency;
  const monthName = formatMonth(start);
  const nothing = month.orders.length === 0 && month.returns.length === 0;
  const ordersCount = (n: number) => (n === 1 ? t.orderOne : fill(t.ordersCount, { n }));

  return (
    <Page>
      <PageHeader
        title={monthName}
        subtitle={isCurrent ? fill(t.inProgress, { day: days, total: daysInMonth(start) }) : undefined}
        help={<PageHelp topic="months" dict={dict} />}
        backHref="/reports/months"
        backLabel={t.allMonths}
      />

      <nav className="flex items-center justify-between gap-2" aria-label={t.allMonths}>
        {firstMonth && previousStart >= firstMonth ? (
          <Link
            href={`/reports/months/${monthKey(previousStart)}`}
            className={buttonClass({ variant: "secondary", size: "sm" })}
          >
            <BackIcon className="h-4 w-4" />
            {formatShortMonth(previousStart)}
          </Link>
        ) : (
          <span />
        )}
        {!isCurrent && (
          <Link
            href={`/reports/months/${monthKey(end)}`}
            className={buttonClass({ variant: "secondary", size: "sm" })}
          >
            {formatShortMonth(end)}
            <ChevronIcon className="h-4 w-4" />
          </Link>
        )}
      </nav>

      {nothing ? (
        <Empty icon={<ChartIcon />} title={t.noSales} />
      ) : (
        <>
          <div className="rounded-2xl bg-ink p-5 text-ink-foreground">
            <p className="text-sm text-ink-muted">{dict.reports.netProfit}</p>
            <p className="money mt-1 font-display text-4xl font-semibold tracking-tight">
              {formatMoney(summary.netProfit)}
              <span className="ml-1.5 text-base font-medium text-ink-muted">{currency}</span>
            </p>
            {change(summary.netProfit, last.netProfit)}
          </div>

          <section className="space-y-3">
            <SectionTitle>{t.chainTitle}</SectionTitle>
            <div className="receipt space-y-1.5 bg-surface p-4 text-sm">
              <ChainRow label={t.itemsSold} value={summary.itemsSold} />
              {summary.discounts > 0 && <ChainRow label={t.discounts} value={-summary.discounts} />}
              {summary.deliveryFees > 0 && (
                <ChainRow label={t.deliveryFees} value={summary.deliveryFees} plus />
              )}
              {summary.returns > 0 && <ChainRow label={t.returns} value={-summary.returns} />}
              <ChainTotal label={dict.reports.revenue} value={summary.revenue} />
              <ChainRow label={dict.reports.cogs} value={-summary.cogs} />
              <ChainTotal
                label={t.grossProfit}
                value={summary.grossProfit}
                note={
                  summary.revenue > 0
                    ? fill(t.margin, {
                        pct: Math.round((summary.grossProfit / summary.revenue) * 100),
                      })
                    : undefined
                }
              />
              <ChainRow label={dict.reports.expenses} value={-summary.expenses} />
              <ChainTotal label={dict.reports.netProfit} value={summary.netProfit} strong />
            </div>
          </section>

          <section className="space-y-3">
            <SectionTitle>{hasLast ? fill(t.compareTitle, { against }) : t.thisMonth}</SectionTitle>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat
                label={dict.reports.revenue}
                value={formatMoney(summary.revenue)}
                note={change(summary.revenue, last.revenue)}
              />
              <Stat
                label={t.orders}
                value={formatMoney(summary.orderCount)}
                note={change(summary.orderCount, last.orderCount)}
              />
              <Stat
                label={t.averageOrder}
                value={formatMoney(summary.averageOrder)}
                note={change(summary.averageOrder, last.averageOrder)}
              />
              <Stat
                label={t.customers}
                value={formatMoney(summary.customerCount)}
                note={change(summary.customerCount, last.customerCount)}
              />
            </div>
          </section>

          <Card className="space-y-3">
            <SectionTitle>{dict.reports.dailySales}</SectionTitle>
            <DailyBars data={daily} unit={currency} />
          </Card>

          <section className="space-y-3">
            <SectionTitle>{t.bestSellers}</SectionTitle>
            <RankedList
              rows={sellers.map((row) => ({
                key: `${row.name}|${row.pack}`,
                title: row.name,
                detail: [
                  row.pack,
                  `${row.packs} ${dict.reports.unitsSold}`,
                  row.returned > 0 ? fill(dict.reports.unitsReturned, { n: row.returned }) : null,
                ]
                  .filter(Boolean)
                  .join(" · "),
                value: formatMoney(row.revenue),
                sub: row.revenue - row.cost,
              }))}
              seeAll={t.seeAll}
            />
          </section>

          <section className="space-y-3">
            <div>
              <SectionTitle>{fill(t.notSold, { month: formatShortMonth(start) })}</SectionTitle>
              <p className="mt-0.5 text-sm text-muted">{t.notSoldHint}</p>
            </div>
            {notSold.length === 0 ? (
              <Card className="text-sm text-muted">{t.allSold}</Card>
            ) : (
              <RankedList
                rows={notSold.map((row) => ({
                  key: String(row.id),
                  title: row.name,
                  detail: fill(t.inStock, { stock: row.stock }),
                  value: row.value ? formatMoney(row.value) : undefined,
                  href: `/products/${row.lineId}`,
                }))}
                seeAll={t.seeAll}
              />
            )}
          </section>

          <section className="space-y-3">
            <SectionTitle>{t.customers}</SectionTitle>
            <div className="grid grid-cols-3 gap-3">
              <Stat label={t.newCustomers} value={formatMoney(people.newCount)} />
              <Stat label={t.returningCustomers} value={formatMoney(people.returningCount)} />
              <Stat label={t.walkIns} value={formatMoney(people.walkIns)} />
            </div>
            {people.top.length > 0 && (
              <RankedList
                rows={people.top.map((row) => ({
                  key: String(row.id),
                  title: row.name,
                  detail: ordersCount(row.orders),
                  value: formatMoney(row.spent),
                  href: `/customers/${row.id}`,
                }))}
                seeAll={t.seeAll}
              />
            )}
          </section>

          {month.orders.length > 0 && (
            <section className="space-y-3">
              <SectionTitle>{dict.reports.byPayment}</SectionTitle>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
                {payments.methods.map((row) => (
                  <li key={row.method} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-medium">{methodLabels[row.method]}</p>
                      <p className="money text-sm text-muted">{ordersCount(row.count)}</p>
                    </div>
                    <p className="money shrink-0 font-semibold">
                      {formatMoney(row.amount)}
                      <span className="ml-1 text-sm font-medium text-muted">{currency}</span>
                    </p>
                  </li>
                ))}
                {payments.notPaidYet > 0 && (
                  <li className="flex items-center justify-between gap-3 px-4 py-3 text-muted">
                    <p className="font-medium">{dict.reports.notPaidYet}</p>
                    <p className="money shrink-0 font-semibold">
                      {formatMoney(payments.notPaidYet)}
                      <span className="ml-1 text-sm font-medium">{currency}</span>
                    </p>
                  </li>
                )}
              </ul>
              <p className="text-xs text-muted">{t.paymentsHint}</p>
            </section>
          )}
        </>
      )}
    </Page>
  );
}

function ChainRow({ label, value, plus = false }: { label: string; value: number; plus?: boolean }) {
  return (
    <div className="flex justify-between text-muted">
      <span>{label}</span>
      <span className="money">
        {plus && value > 0 ? "+" : ""}
        {formatMoney(value || 0)}
      </span>
    </div>
  );
}

function ChainTotal({
  label,
  value,
  note,
  strong = false,
}: {
  label: string;
  value: number;
  note?: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-dashed border-border pt-1.5">
      <span className="font-semibold">
        {label}
        {note && <span className="ml-1.5 text-xs font-normal text-muted">{note}</span>}
      </span>
      <span
        className={`money font-semibold ${strong ? "font-display text-xl tracking-tight" : ""} ${value < 0 ? "text-bad" : ""}`}
      >
        {formatMoney(value)}
      </span>
    </div>
  );
}

// The first few rows, with the rest one tap away.
function RankedList({
  rows,
  seeAll,
}: {
  rows: {
    key: string;
    title: string;
    detail: string;
    value?: string;
    sub?: number;
    href?: string;
  }[];
  seeAll: string;
}) {
  const row = (r: (typeof rows)[number]) => {
    const body = (
      <>
        <div className="min-w-0">
          <p className="font-medium">{r.title}</p>
          <p className="money text-sm text-muted">{r.detail}</p>
        </div>
        {r.value !== undefined && (
          <div className="shrink-0 text-right">
            <p className="money font-semibold">{r.value}</p>
            {r.sub !== undefined && (
              <p className={`money text-sm ${r.sub < 0 ? "text-bad" : "text-good"}`}>
                {r.sub < 0 ? "" : "+"}
                {formatMoney(r.sub)}
              </p>
            )}
          </div>
        )}
      </>
    );
    const className = "flex items-center justify-between gap-3 px-4 py-3";
    return (
      <li key={r.key}>
        {r.href ? (
          <Link href={r.href} className={`${className} transition-colors hover:bg-sunken/60`}>
            {body}
          </Link>
        ) : (
          <div className={className}>{body}</div>
        )}
      </li>
    );
  };

  const rest = rows.slice(TOP);
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface">
      <ul className="divide-y divide-border">{rows.slice(0, TOP).map(row)}</ul>
      {rest.length > 0 && (
        <details className="group border-t border-border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1 text-sm font-medium text-accent group-open:hidden">
            {fill(seeAll, { n: rows.length })}
          </summary>
          <ul className="divide-y divide-border">{rest.map(row)}</ul>
        </details>
      )}
    </div>
  );
}
