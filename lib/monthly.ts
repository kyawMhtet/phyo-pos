import "server-only";
import { and, eq, gte, isNotNull, lt, min, ne } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  expenses,
  orderItems,
  orderReturnItems,
  orderReturns,
  orders,
} from "@/lib/db/schema";
import type { PaymentMethod } from "@/lib/orders";
import { monthKey, startOfMonth } from "@/lib/time";

// Everything a month's report is built from, for one date range. Orders count in
// the month they were made; returns and expenses in the month they happened, as in
// the rest of Reports.
export async function getSalesData(start?: Date, end?: Date) {
  const db = getDb();
  const within = (
    column: typeof orders.createdAt | typeof orderReturns.createdAt | typeof expenses.createdAt
  ) =>
    and(start ? gte(column, start) : undefined, end ? lt(column, end) : undefined);

  const [orderRows, itemRows, returnRows, expenseRows] = await Promise.all([
    db
      .select({
        id: orders.id,
        customerId: orders.customerId,
        customerName: orders.customerName,
        itemsSubtotal: orders.itemsSubtotal,
        discount: orders.discount,
        deliveryFee: orders.deliveryFee,
        total: orders.total,
        returnedAmount: orders.returnedAmount,
        paidAmount: orders.paidAmount,
        paymentMethod: orders.paymentMethod,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(and(ne(orders.status, "cancelled"), within(orders.createdAt))),
    db
      .select({
        productId: orderItems.productId,
        productName: orderItems.productName,
        packLabel: orderItems.packLabel,
        quantity: orderItems.quantity,
        unitCost: orderItems.unitCost,
        subtotal: orderItems.subtotal,
        createdAt: orders.createdAt,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(ne(orders.status, "cancelled"), within(orders.createdAt))),
    db
      .select({
        returnId: orderReturns.id,
        refund: orderReturns.refund,
        productName: orderItems.productName,
        packLabel: orderItems.packLabel,
        quantity: orderReturnItems.quantity,
        amount: orderReturnItems.amount,
        restockedCost: orderReturnItems.restockedCost,
        createdAt: orderReturns.createdAt,
      })
      .from(orderReturnItems)
      .innerJoin(orderReturns, eq(orderReturnItems.returnId, orderReturns.id))
      .innerJoin(orderItems, eq(orderReturnItems.orderItemId, orderItems.id))
      .where(within(orderReturns.createdAt)),
    db
      .select({ amount: expenses.amount, createdAt: expenses.createdAt })
      .from(expenses)
      .where(within(expenses.createdAt)),
  ]);

  return { orders: orderRows, items: itemRows, returns: returnRows, expenses: expenseRows };
}

export type SalesData = Awaited<ReturnType<typeof getSalesData>>;

// The month of the first order ever, or null before the first sale.
export async function firstSaleMonth(): Promise<Date | null> {
  const [row] = await getDb()
    .select({ first: min(orders.createdAt) })
    .from(orders)
    .where(ne(orders.status, "cancelled"));
  return row?.first ? startOfMonth(row.first) : null;
}

// Splits data into months, keyed "2026-12".
export function byMonth(data: SalesData): Map<string, SalesData> {
  const months = new Map<string, SalesData>();
  const bucket = (date: Date) => {
    const key = monthKey(date);
    let month = months.get(key);
    if (!month) {
      month = { orders: [], items: [], returns: [], expenses: [] };
      months.set(key, month);
    }
    return month;
  };
  for (const row of data.orders) bucket(row.createdAt).orders.push(row);
  for (const row of data.items) bucket(row.createdAt).items.push(row);
  for (const row of data.returns) bucket(row.createdAt).returns.push(row);
  for (const row of data.expenses) bucket(row.createdAt).expenses.push(row);
  return months;
}

// Only what happened before `cutoff`. Used to compare a month that isn't over with
// the same days of the month before.
export function before(data: SalesData, cutoff: Date): SalesData {
  const keep = (row: { createdAt: Date }) => row.createdAt < cutoff;
  return {
    orders: data.orders.filter(keep),
    items: data.items.filter(keep),
    returns: data.returns.filter(keep),
    expenses: data.expenses.filter(keep),
  };
}

// What to compare the month starting at `start` with: the whole previous month, or,
// while `start` is the current month, the previous month up to the same moment.
export function comparisonCutoff(start: Date, previousStart: Date, now = new Date()): Date {
  return new Date(Math.min(start.getTime(), previousStart.getTime() + (now.getTime() - start.getTime())));
}

const sum = <T>(rows: T[], value: (row: T) => number) =>
  rows.reduce((total, row) => total + value(row), 0);

// The money chain, read like a voucher:
// items sold - discounts + delivery fees - returns = revenue
// revenue - cost of goods = gross profit, minus expenses = net profit.
export function summarize(data: SalesData) {
  const itemsSold = sum(data.orders, (o) => o.itemsSubtotal);
  const discounts = sum(data.orders, (o) => o.discount);
  const deliveryFees = sum(data.orders, (o) => o.deliveryFee);
  const returns = sum(data.returns, (r) => r.amount);
  const revenue = itemsSold - discounts + deliveryFees - returns;
  const cogs =
    sum(data.items, (i) => i.unitCost * i.quantity) - sum(data.returns, (r) => r.restockedCost);
  const grossProfit = revenue - cogs;
  const expensesTotal = sum(data.expenses, (e) => e.amount);
  const orderCount = data.orders.length;
  const customers = new Set(data.orders.map((o) => o.customerId).filter((id) => id !== null));

  return {
    itemsSold,
    discounts,
    deliveryFees,
    returns,
    revenue,
    cogs,
    grossProfit,
    expenses: expensesTotal,
    netProfit: grossProfit - expensesTotal,
    orderCount,
    averageOrder: orderCount > 0 ? Math.round(sum(data.orders, (o) => o.total) / orderCount) : 0,
    customerCount: customers.size,
  };
}

export type MonthSummary = ReturnType<typeof summarize>;

// Sizes ranked by what they brought in, after returns.
export function bestSellers(data: SalesData) {
  const rows = new Map<
    string,
    { productId: number | null; name: string; pack: string | null; packs: number; returned: number; revenue: number; cost: number }
  >();
  const entry = (name: string, pack: string | null, productId: number | null) => {
    const key = `${name}|${pack ?? ""}`;
    let row = rows.get(key);
    if (!row) {
      row = { productId, name, pack, packs: 0, returned: 0, revenue: 0, cost: 0 };
      rows.set(key, row);
    }
    return row;
  };
  for (const item of data.items) {
    const row = entry(item.productName, item.packLabel, item.productId);
    row.packs += item.quantity;
    row.revenue += item.subtotal;
    row.cost += item.unitCost * item.quantity;
  }
  for (const line of data.returns) {
    const row = entry(line.productName, line.packLabel, null);
    row.returned += line.quantity;
    row.revenue -= line.amount;
    row.cost -= line.restockedCost;
  }
  return Array.from(rows.values()).sort((a, b) => b.revenue - a.revenue);
}

// Money received on the month's orders by method, and what's still owed on them.
// paidAmount is the running total on each order, so a payment made later counts in
// the order's month. Unpaid orders still carry the default "cash" method.
export function paymentsByMethod(data: SalesData) {
  const methods = new Map<PaymentMethod, { amount: number; count: number }>();
  let notPaidYet = 0;
  for (const order of data.orders) {
    notPaidYet += order.total - order.returnedAmount - order.paidAmount;
    if (order.paidAmount <= 0) continue;
    const row = methods.get(order.paymentMethod) ?? { amount: 0, count: 0 };
    row.amount += order.paidAmount;
    row.count += 1;
    methods.set(order.paymentMethod, row);
  }
  return {
    methods: Array.from(methods, ([method, row]) => ({ method, ...row })).sort(
      (a, b) => b.amount - a.amount
    ),
    notPaidYet,
  };
}

// The month's customers: who's new (first ever order this month), who came back, and
// who spent most. Walk-in orders have no customer, so they're counted on their own.
export async function customerBreakdown(data: SalesData, monthStart: Date) {
  const ids = Array.from(
    new Set(data.orders.map((o) => o.customerId).filter((id): id is number => id !== null))
  );
  const firstOrders =
    ids.length === 0
      ? []
      : await getDb()
          .select({ customerId: orders.customerId, first: min(orders.createdAt) })
          .from(orders)
          .where(and(ne(orders.status, "cancelled"), isNotNull(orders.customerId)))
          .groupBy(orders.customerId);
  const firstById = new Map(firstOrders.map((row) => [row.customerId, row.first]));

  const spend = new Map<number, { id: number; name: string; orders: number; spent: number }>();
  let walkIns = 0;
  for (const order of data.orders) {
    if (order.customerId === null) {
      walkIns += 1;
      continue;
    }
    const row = spend.get(order.customerId) ?? {
      id: order.customerId,
      name: order.customerName,
      orders: 0,
      spent: 0,
    };
    row.orders += 1;
    row.spent += order.total - order.returnedAmount;
    spend.set(order.customerId, row);
  }

  const isNew = (id: number) => {
    const first = firstById.get(id);
    return first !== undefined && first !== null && first >= monthStart;
  };
  return {
    newCount: ids.filter(isNew).length,
    returningCount: ids.filter((id) => !isNew(id)).length,
    walkIns,
    top: Array.from(spend.values()).sort((a, b) => b.spent - a.spent),
  };
}

// Percent change from `previous` to `current`, or null when there's nothing to
// compare against.
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}
