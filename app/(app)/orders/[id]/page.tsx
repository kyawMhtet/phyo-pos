import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  categories,
  orderItems,
  orderReturnItems,
  orderReturns,
  orders,
  products,
} from "@/lib/db/schema";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import {
  canCancelOrder,
  orderBalance,
  paymentMethodLabels,
  paymentState,
  paymentStateLabels,
  statusLabels,
} from "@/lib/orders";
import { fill } from "@/lib/text";
import { getDictionary } from "@/lib/i18n";
import { CheckIcon, ReturnIcon, TagIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PaymentBadge, StatusBadge } from "@/components/ui/order-badges";
import { PageHelp } from "@/components/page-help";
import { Page, PageHeader, SectionTitle } from "@/components/ui/page";
import { OrderActions } from "./order-actions";
import { Voucher } from "./voucher";

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const { dict } = await getDictionary();
  const { id } = await params;
  const { done } = await searchParams;
  const orderId = Number(id);
  if (!Number.isInteger(orderId)) notFound();

  const db = getDb();
  const [order, items, returns, returnedLines] = await Promise.all([
    db.query.orders.findFirst({ where: eq(orders.id, orderId) }),
    db
      .select({ item: orderItems, stockUnit: categories.stockUnit })
      .from(orderItems)
      .leftJoin(products, eq(orderItems.productId, products.id))
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(eq(orderItems.orderId, orderId))
      .orderBy(asc(orderItems.id)),
    db
      .select()
      .from(orderReturns)
      .where(eq(orderReturns.orderId, orderId))
      .orderBy(asc(orderReturns.createdAt), asc(orderReturns.id)),
    db
      .select({ line: orderReturnItems })
      .from(orderReturnItems)
      .innerJoin(orderReturns, eq(orderReturnItems.returnId, orderReturns.id))
      .where(eq(orderReturns.orderId, orderId)),
  ]);

  if (!order) notFound();

  const state = paymentState(order);
  const balance = orderBalance(order);
  const cancelled = order.status === "cancelled";
  const methods = paymentMethodLabels(dict);
  const t = dict.returns;

  const packsReturned = new Map<number, number>();
  for (const { line } of returnedLines) {
    packsReturned.set(line.orderItemId, (packsReturned.get(line.orderItemId) ?? 0) + line.quantity);
  }
  const itemDetail = (item: (typeof items)[number]["item"]) =>
    [item.packLabel, item.optionLabel].filter(Boolean).join(" · ");
  const returnable = items
    .map(({ item, stockUnit }) => ({
      id: item.id,
      name: item.productName,
      detail: itemDetail(item),
      unitPrice: item.unitPrice,
      sold: item.quantity,
      left: item.quantity - (packsReturned.get(item.id) ?? 0),
      unitsPerPack: item.unitsPerPack,
      stockUnit: stockUnit ?? "",
    }))
    .filter((line) => line.left > 0);

  return (
    <>
      <div className="print:hidden">
        <Page>
          <PageHeader
            title={`${dict.orders.order} #${order.id}`}
            help={<PageHelp topic="orderDetail" dict={dict} />}
            subtitle={formatDateTime(order.createdAt)}
            backHref="/orders"
            backLabel={dict.common.back}
            actions={
              <div className="flex flex-wrap justify-end gap-1">
                {returns.length > 0 && (
                  <Badge tone="info">
                    <ReturnIcon className="h-3 w-3" />
                    {returnable.length === 0 ? t.badgeAll : t.badgeSome}
                  </Badge>
                )}
                {!cancelled && (
                  <PaymentBadge state={state} label={paymentStateLabels(dict)[state]} />
                )}
                <StatusBadge status={order.status} label={statusLabels(dict)[order.status]} />
              </div>
            }
          />

          {done && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-good/12 px-4 py-3">
              <p className="flex items-center gap-2 font-semibold text-good">
                <CheckIcon className="h-5 w-5" />
                {dict.orders.saleComplete}
              </p>
              <Link href="/sell" className={buttonClass({ size: "sm" })}>
                {dict.orders.newSale}
              </Link>
            </div>
          )}

          <OrderActions
            orderId={order.id}
            status={order.status}
            balance={balance}
            paymentMethod={order.paymentMethod}
            canCancel={canCancelOrder(order, returns.length > 0)}
            returnable={returnable}
            returnBill={{
              itemsSubtotal: order.itemsSubtotal,
              discount: order.discount,
              owing: balance,
              maxAmount: order.total - order.returnedAmount,
              paymentMethod: order.paymentMethod,
            }}
            dict={dict}
          />

          <div className="grid gap-4 md:grid-cols-[1fr_20rem] md:items-start">
            <div className="space-y-4">
            <Card flush>
              <ul className="divide-y divide-border">
                {items.map(({ item }) => {
                  const back = packsReturned.get(item.id) ?? 0;
                  return (
                    <li key={item.id} className="flex justify-between gap-4 px-4 py-3">
                      <div className="min-w-0">
                        <p className="font-medium">{item.productName}</p>
                        <p className="money text-sm text-muted">
                          {itemDetail(item)}
                          {(item.packLabel || item.optionLabel) && " · "}
                          {item.quantity} × {formatMoney(item.unitPrice)}
                        </p>
                        {back > 0 && (
                          <p className="money mt-0.5 flex items-center gap-1 text-sm font-medium text-info">
                            <ReturnIcon className="h-3.5 w-3.5" />
                            {fill(t.packsReturned, { n: back })}
                          </p>
                        )}
                      </div>
                      <p className="money shrink-0 font-semibold">{formatMoney(item.subtotal)}</p>
                    </li>
                  );
                })}
              </ul>
            </Card>

            {returns.length > 0 && (
              <section className="space-y-2">
                <SectionTitle>{t.history}</SectionTitle>
                {returns.map((entry) => {
                  const lines = returnedLines.filter(({ line }) => line.returnId === entry.id);
                  const offOwing = entry.amount - entry.refund;
                  return (
                    <Card key={entry.id} className="space-y-3 text-sm">
                      <p className="flex items-center gap-2 font-semibold">
                        <ReturnIcon className="h-4 w-4 text-info" />
                        {formatDateTime(entry.createdAt)}
                      </p>
                      <ul className="space-y-1.5">
                        {lines.map(({ line }) => {
                          const sold = items.find(({ item }) => item.id === line.orderItemId);
                          if (!sold) return null;
                          const all = line.quantity * sold.item.unitsPerPack;
                          return (
                            <li key={line.id}>
                              <p className="font-medium">
                                {line.quantity} × {sold.item.productName}
                              </p>
                              <p className="money text-muted">
                                {[
                                  itemDetail(sold.item),
                                  line.restockedUnits === 0
                                    ? t.notRestocked
                                    : line.restockedUnits === all
                                      ? fill(t.restockedAll, {
                                          n: formatMoney(line.restockedUnits),
                                          unit: sold.stockUnit ?? "",
                                        })
                                      : fill(t.restockedSome, {
                                          n: formatMoney(line.restockedUnits),
                                          unit: sold.stockUnit ?? "",
                                        }),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </li>
                          );
                        })}
                      </ul>
                      <div className="space-y-1 border-t border-dashed border-border pt-2">
                        <Row label={t.worth} value={formatMoney(entry.amount)} />
                        {offOwing > 0 && (
                          <Row label={t.tookOffOwing} value={formatMoney(offOwing)} />
                        )}
                        <div className="flex justify-between font-semibold">
                          <span>
                            {t.gaveBack}
                            {entry.refundMethod && entry.refund > 0 && (
                              <span className="font-normal text-muted">
                                {" "}
                                · {methods[entry.refundMethod]}
                              </span>
                            )}
                          </span>
                          <span className="money">{formatMoney(entry.refund)}</span>
                        </div>
                      </div>
                      {entry.note && (
                        <p className="text-muted">
                          {t.reason}: {entry.note}
                        </p>
                      )}
                    </Card>
                  );
                })}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sunken px-4 py-3 text-sm">
                  <p className="text-muted">{t.swapPrompt}</p>
                  <Link href="/sell" className={buttonClass({ variant: "secondary", size: "sm" })}>
                    <TagIcon className="h-4 w-4" />
                    {dict.orders.newSale}
                  </Link>
                </div>
              </section>
            )}
            </div>

            <div className="space-y-4">
              <div className="receipt space-y-1.5 bg-surface p-4 text-sm">
                <Row label={dict.orders.subtotal} value={formatMoney(order.itemsSubtotal)} />
                {order.deliveryFee > 0 && (
                  <Row label={dict.orders.deliveryFee} value={formatMoney(order.deliveryFee)} />
                )}
                {order.discount > 0 && (
                  <Row label={dict.orders.discount} value={`-${formatMoney(order.discount)}`} />
                )}
                <div className="flex items-baseline justify-between border-t border-dashed border-border pt-2">
                  <span className="font-semibold">{dict.orders.total}</span>
                  <span className="money font-display text-2xl font-semibold tracking-tight">
                    {formatMoney(order.total)}
                  </span>
                </div>
                {order.returnedAmount > 0 && (
                  <>
                    <Row label={t.returnedItems} value={`-${formatMoney(order.returnedAmount)}`} />
                    <Row
                      label={t.billAfter}
                      value={formatMoney(order.total - order.returnedAmount)}
                    />
                  </>
                )}
                <Row label={dict.orders.advance} value={formatMoney(order.paidAmount)} />
                <div className="flex justify-between font-semibold">
                  <span>{dict.orders.balance}</span>
                  <span className={`money ${balance > 0 && !cancelled ? "text-bad" : ""}`}>
                    {formatMoney(balance)}
                  </span>
                </div>
                {order.paidAmount > 0 && (
                  <p className="pt-1 text-xs text-muted">{methods[order.paymentMethod]}</p>
                )}
                {returns.some((entry) => entry.refund > 0) && (
                  <p className="text-xs text-muted">{t.paidAfterRefund}</p>
                )}
              </div>

              <Card className="space-y-1 text-sm">
                <div className="flex items-center justify-between gap-2">
                  {order.customerId ? (
                    <Link
                      href={`/customers/${order.customerId}`}
                      className="font-semibold hover:text-accent"
                    >
                      {order.customerName}
                    </Link>
                  ) : (
                    <p className="font-semibold">{order.customerName}</p>
                  )}
                  <Badge>
                    {order.fulfillment === "delivery"
                      ? dict.checkout.delivery
                      : dict.checkout.pickup}
                  </Badge>
                </div>
                {order.customerPhone && (
                  <a href={`tel:${order.customerPhone}`} className="block text-accent">
                    {order.customerPhone}
                  </a>
                )}
                {order.address && <p className="whitespace-pre-line text-muted">{order.address}</p>}
                {order.courier && (
                  <p className="text-muted">
                    {dict.orders.courier}: {order.courier}
                  </p>
                )}
                {order.note && (
                  <p className="text-muted">
                    {dict.orders.note}: {order.note}
                  </p>
                )}
                {order.handledBy && (
                  <p className="text-muted">
                    {dict.orders.handledBy}: {order.handledBy}
                  </p>
                )}
              </Card>
            </div>
          </div>
        </Page>
      </div>

      <Voucher order={order} items={items.map(({ item }) => item)} dict={dict} />
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-muted">
      <span>{label}</span>
      <span className="money">{value}</span>
    </div>
  );
}
