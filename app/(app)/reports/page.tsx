import { and, eq, gte, ne, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { expenses, orderItems, orders } from "@/lib/db/schema";
import { getReturnedLines, orderOwing } from "@/lib/db/queries";
import { formatMoney } from "@/lib/money";
import { paymentMethodLabels, type PaymentMethod } from "@/lib/orders";
import { fill } from "@/lib/text";
import { addDays, formatShortDate, startOfDay } from "@/lib/time";
import { getDictionary } from "@/lib/i18n";
import { ChartIcon, ReturnIcon } from "@/components/icons";
import { PageHelp } from "@/components/page-help";
import { Card } from "@/components/ui/card";
import { DailyBars } from "@/components/ui/daily-bars";
import { Empty, FilterTabs, Page, PageHeader, SectionTitle, Stat } from "@/components/ui/page";
import { reportTabs, type ReportRange } from "./tabs";

type Range = ReportRange;

function rangeStart(range: Range): Date | undefined {
  if (range === "today") return startOfDay();
  if (range === "7d") return addDays(startOfDay(), -6);
  if (range === "30d") return addDays(startOfDay(), -29);
  return undefined;
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const { dict } = await getDictionary();
  const { range: rawRange } = await searchParams;
  const range: Range =
    rawRange === "7d" || rawRange === "30d" || rawRange === "all" ? rawRange : "today";

  const start = rangeStart(range);
  const db = getDb();

  const orderWhere = start
    ? and(gte(orders.createdAt, start), ne(orders.status, "cancelled"))
    : ne(orders.status, "cancelled");

  const [items, rangeOrders, rangeExpenses, [outstanding], returnedLines] = await Promise.all([
    db
      .select({
        productName: orderItems.productName,
        packLabel: orderItems.packLabel,
        quantity: orderItems.quantity,
        unitCost: orderItems.unitCost,
        subtotal: orderItems.subtotal,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(orderWhere),
    db
      .select({
        total: orders.total,
        returnedAmount: orders.returnedAmount,
        paidAmount: orders.paidAmount,
        paymentMethod: orders.paymentMethod,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(orderWhere),
    db
      .select({ amount: expenses.amount })
      .from(expenses)
      .where(start ? gte(expenses.createdAt, start) : undefined),
    db
      .select({ amount: sql<number>`coalesce(sum(${orderOwing}), 0)` })
      .from(orders)
      .where(ne(orders.status, "cancelled")),
    getReturnedLines(start),
  ]);

  // Returns are dated by the return, so they come off this range's sales and cost
  // without changing any earlier day.
  const returnsValue = returnedLines.reduce((sum, line) => sum + line.amount, 0);
  const returnsRestockedCost = returnedLines.reduce((sum, line) => sum + line.restockedCost, 0);
  // Lines repeat their return's refund, so count each return once.
  const refunds = new Map<number, { refund: number; method: PaymentMethod | null }>();
  for (const line of returnedLines) {
    refunds.set(line.returnId, { refund: line.refund, method: line.refundMethod });
  }
  const returnsCount = refunds.size;
  const givenBackByMethod = new Map<PaymentMethod, number>();
  for (const { refund, method } of refunds.values()) {
    if (refund > 0 && method) {
      givenBackByMethod.set(method, (givenBackByMethod.get(method) ?? 0) + refund);
    }
  }
  const givenBack = Array.from(givenBackByMethod.values()).reduce((sum, v) => sum + v, 0);

  const revenue = rangeOrders.reduce((sum, o) => sum + o.total, 0) - returnsValue;
  const cogs =
    items.reduce((sum, item) => sum + item.unitCost * item.quantity, 0) - returnsRestockedCost;
  const grossProfit = revenue - cogs;
  const expensesTotal = rangeExpenses.reduce((sum, e) => sum + e.amount, 0);
  const netProfit = grossProfit - expensesTotal;

  const breakdown = new Map<
    string,
    {
      name: string;
      pack: string | null;
      units: number;
      returned: number;
      revenue: number;
      cost: number;
    }
  >();
  const breakdownEntry = (productName: string, packLabel: string | null) => {
    const key = `${productName}|${packLabel ?? ""}`;
    const entry = breakdown.get(key) ?? {
      name: productName,
      pack: packLabel,
      units: 0,
      returned: 0,
      revenue: 0,
      cost: 0,
    };
    breakdown.set(key, entry);
    return entry;
  };
  for (const item of items) {
    const entry = breakdownEntry(item.productName, item.packLabel);
    entry.units += item.quantity;
    entry.revenue += item.subtotal;
    entry.cost += item.unitCost * item.quantity;
  }
  for (const line of returnedLines) {
    const entry = breakdownEntry(line.productName, line.packLabel);
    entry.returned += line.quantity;
    entry.revenue -= line.amount;
    entry.cost -= line.restockedCost;
  }
  const breakdownRows = Array.from(breakdown.values()).sort((a, b) => b.revenue - a.revenue);

  // Money received per method on this range's orders, plus what's still owed on them.
  // paidAmount is already net of money given back on returns. Unpaid orders still
  // carry the default "cash" method, so only paidAmount counts.
  const byMethod = new Map<PaymentMethod, { amount: number; count: number }>();
  let notPaidYet = 0;
  for (const order of rangeOrders) {
    notPaidYet += order.total - order.returnedAmount - order.paidAmount;
    if (order.paidAmount <= 0) continue;
    const entry = byMethod.get(order.paymentMethod) ?? { amount: 0, count: 0 };
    entry.amount += order.paidAmount;
    entry.count += 1;
    byMethod.set(order.paymentMethod, entry);
  }
  const methodRows = Array.from(byMethod, ([method, entry]) => ({ method, ...entry })).sort(
    (a, b) => b.amount - a.amount,
  );
  const methodLabels = paymentMethodLabels(dict);

  const chartDays = range === "7d" ? 7 : range === "30d" ? 30 : 0;
  const daily = Array.from({ length: chartDays }, (_, index) => {
    const dayStart = addDays(startOfDay(), index - chartDays + 1);
    const dayEnd = addDays(dayStart, 1);
    return {
      label: formatShortDate(dayStart),
      value:
        rangeOrders
          .filter((o) => o.createdAt >= dayStart && o.createdAt < dayEnd)
          .reduce((sum, o) => sum + o.total, 0) -
        returnedLines
          .filter((line) => line.createdAt >= dayStart && line.createdAt < dayEnd)
          .reduce((sum, line) => sum + line.amount, 0),
    };
  });

  const currency = dict.common.currency;

  return (
    <Page>
      <PageHeader title={dict.reports.title} help={<PageHelp topic="reports" dict={dict} />} />

      <FilterTabs tabs={reportTabs(dict, range)} />

      <div className="rounded-2xl bg-ink p-5 text-ink-foreground">
        <p className="text-sm text-ink-muted">{dict.reports.netProfit}</p>
        <p className="money mt-1 font-display text-4xl font-semibold tracking-tight">
          {formatMoney(netProfit)}
          <span className="ml-1.5 text-base font-medium text-ink-muted">{currency}</span>
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={dict.reports.revenue} value={formatMoney(revenue)} />
        <Stat label={dict.reports.cogs} value={formatMoney(cogs)} />
        <Stat label={dict.reports.expenses} value={formatMoney(expensesTotal)} />
        <Stat label={dict.reports.outstanding} value={formatMoney(outstanding.amount)} />
      </div>

      {rangeOrders.length > 0 && (
        <section className="space-y-3">
          <SectionTitle>{dict.reports.byPayment}</SectionTitle>
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
            {methodRows.map((row) => (
              <li key={row.method} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{methodLabels[row.method]}</p>
                  <p className="money text-sm text-muted">
                    {row.count} {dict.customers.ordersCount}
                  </p>
                </div>
                <p className="money shrink-0 font-semibold">
                  {formatMoney(row.amount)}
                  <span className="ml-1 text-sm font-medium text-muted">{currency}</span>
                </p>
              </li>
            ))}
            {notPaidYet > 0 && (
              <li className="flex items-center justify-between gap-3 px-4 py-3 text-muted">
                <p className="font-medium">{dict.reports.notPaidYet}</p>
                <p className="money shrink-0 font-semibold">
                  {formatMoney(notPaidYet)}
                  <span className="ml-1 text-sm font-medium">{currency}</span>
                </p>
              </li>
            )}
          </ul>
        </section>
      )}

      {returnsCount > 0 && (
        <section className="space-y-3">
          <SectionTitle>{dict.reports.returns}</SectionTitle>
          <div className="space-y-1.5 rounded-2xl border border-border bg-surface px-4 py-3 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <ReturnIcon className="h-4 w-4 text-info" />
              {fill(dict.reports.returnsCount, { n: returnsCount })}
            </p>
            <div className="flex justify-between text-muted">
              <span>{dict.reports.returnsValue}</span>
              <span className="money">-{formatMoney(returnsValue)}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>{dict.reports.givenBack}</span>
              <span className="money">
                {formatMoney(givenBack)}
                <span className="ml-1 text-sm font-medium text-muted">{currency}</span>
              </span>
            </div>
            {givenBackByMethod.size > 0 && (
              <p className="money text-muted">
                {Array.from(givenBackByMethod, ([method, amount]) =>
                  `${methodLabels[method]} ${formatMoney(amount)}`
                ).join(" · ")}
              </p>
            )}
            <p className="text-xs text-muted">{dict.reports.returnsHint}</p>
          </div>
        </section>
      )}

      {chartDays > 0 && (
        <Card className="space-y-3">
          <SectionTitle>{dict.reports.dailySales}</SectionTitle>
          <DailyBars data={daily} unit={currency} />
        </Card>
      )}

      <section className="space-y-3">
        <SectionTitle>{dict.reports.breakdown}</SectionTitle>
        {breakdownRows.length === 0 ? (
          <Empty icon={<ChartIcon />} title={dict.reports.noData} />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
            {breakdownRows.map((row) => (
              <li
                key={`${row.name}|${row.pack}`}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">{row.name}</p>
                  <p className="money text-sm text-muted">
                    {row.pack ? `${row.pack} · ` : ""}
                    {row.units} {dict.reports.unitsSold}
                    {row.returned > 0 && ` · ${fill(dict.reports.unitsReturned, { n: row.returned })}`}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="money font-semibold">{formatMoney(row.revenue)}</p>
                  {row.revenue - row.cost < 0 ? (
                    <p className="money text-sm text-bad">{formatMoney(row.revenue - row.cost)}</p>
                  ) : (
                    <p className="money text-sm text-good">+{formatMoney(row.revenue - row.cost)}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Page>
  );
}
