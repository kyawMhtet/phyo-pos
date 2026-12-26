import type { orderItems, orders } from "@/lib/db/schema";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import type { Dictionary } from "@/lib/i18n";
import { orderBalance } from "@/lib/orders";
import { groupPhone, SHOP } from "@/lib/shop";
import { PhoneIcon, PinIcon, TruckIcon } from "@/components/icons";

// Print-only. Styled by .voucher in globals.css; sized for the A5 page set there, where
// an order of up to three lines fits on one sheet.
export function Voucher({
  order,
  items,
  dict,
}: {
  order: typeof orders.$inferSelect;
  items: (typeof orderItems.$inferSelect)[];
  dict: Dictionary;
}) {
  const balance = orderBalance(order);
  const cancelled = order.status === "cancelled";
  // Advance and Balance only matter while money is still owed. A settled or cancelled
  // order gets the PAID / CANCELLED stamp instead.
  const owing = balance > 0 && !cancelled;
  const currency = dict.common.currency;

  return (
    <div className="voucher hidden text-sm print:block">
      <header className="flex items-end gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-full.png" alt={dict.common.appName} className="h-[3.75rem] w-auto" />
        {/* The shop's own contact details sit beside the logo, like a letterhead. */}
        <div className="min-w-0 flex-1 space-y-0.5 border-l border-(--v-accent)/40 pl-4 text-xs text-(--v-muted)">
          <p className="flex items-start gap-1.5">
            <PinIcon className="mt-px h-3.5 w-3.5 shrink-0 text-(--v-accent)" />
            {SHOP.address}
          </p>
          {SHOP.phones.map((phone) => (
            <p key={phone} className="money flex items-center gap-1.5">
              <PhoneIcon className="h-3.5 w-3.5 shrink-0 text-(--v-accent)" />
              {groupPhone(phone)}
            </p>
          ))}
        </div>
        <div className="shrink-0 text-right">
          <p className="eyebrow">{dict.orders.voucher}</p>
          <p className="money font-display text-[1.9rem] leading-tight font-bold">
            <span className="text-(--v-accent)">#</span>
            {order.id}
          </p>
          <p className="text-[13px] text-(--v-muted)">{formatDateTime(order.createdAt)}</p>
        </div>
      </header>
      <div className="double-rule mt-3" />

      <section className="mt-5 flex items-start justify-between gap-6">
        <div className="min-w-0 space-y-0.5">
          <p className="font-display text-lg leading-snug font-semibold">{order.customerName}</p>
          {order.customerPhone && <IconLine icon={PhoneIcon}>{order.customerPhone}</IconLine>}
          {order.address && (
            <IconLine icon={PinIcon}>
              {/* Addresses pasted from Viber often have blank lines between parts. */}
              <span className="whitespace-pre-line">{order.address.replace(/\n\s*\n/g, "\n")}</span>
            </IconLine>
          )}
        </div>
        <div className="flex max-w-[45%] shrink-0 flex-col items-end gap-4">
          {order.courier && (
            <p className="flex max-w-full items-center gap-1.5 rounded-full border border-(--v-accent) px-3 py-1 font-semibold text-(--v-accent)">
              <TruckIcon className="h-4 w-4 shrink-0" />
              <span className="truncate">{order.courier}</span>
            </p>
          )}
          {!owing && (
            <span
              className={`stamp mt-2 mr-3 ${cancelled ? "text-[#b83227]" : "text-(--v-accent)"}`}
            >
              {cancelled ? dict.orders.statusCancelled : dict.orders.paymentPaid}
            </span>
          )}
        </div>
      </section>

      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr className="bg-(--v-tint) text-left">
            <th className="eyebrow w-9 rounded-l-md py-1.5 pr-2 pl-3">{dict.orders.no}</th>
            <th className="eyebrow px-2 py-1.5">{dict.orders.description}</th>
            <th className="eyebrow px-3 py-1.5 text-center">{dict.orders.qty}</th>
            <th className="eyebrow px-3 py-1.5 text-right">{dict.orders.price}</th>
            <th className="eyebrow rounded-r-md py-1.5 pr-3 pl-3 text-right">
              {dict.orders.amount}
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={item.id} className="break-inside-avoid border-b border-(--v-line) align-top">
              <td className="money py-2.5 pr-2 pl-3 text-(--v-muted)">
                {String(index + 1).padStart(2, "0")}
              </td>
              <td className="px-2 py-2.5">
                <span className="font-medium">{item.productName}</span>
                {(item.packLabel || item.optionLabel) && (
                  <span className="mt-0.5 block text-xs text-(--v-muted)">
                    {[item.packLabel, item.optionLabel].filter(Boolean).join(" · ")}
                  </span>
                )}
              </td>
              <td className="money px-3 py-2.5 text-center whitespace-nowrap">{item.quantity}</td>
              <td className="money px-3 py-2.5 text-right whitespace-nowrap">
                {formatMoney(item.unitPrice)}
              </td>
              <td className="money py-2.5 pr-3 pl-3 text-right font-semibold whitespace-nowrap">
                {formatMoney(item.subtotal)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {order.note && (
        <p className="mt-3 text-(--v-muted)">
          <span className="font-semibold text-(--v-ink)">{dict.orders.remark}:</span> {order.note}
        </p>
      )}

      <section className="mt-4 flex break-inside-avoid items-start justify-between gap-6">
        <div className="max-w-[15.5rem] min-w-0 flex-1">
          <div className="border-l-2 border-(--v-accent)/40 pl-3 text-xs leading-relaxed">
            <p className="font-semibold text-(--v-accent)">{SHOP.wallets.join(" · ")}</p>
            <p className="text-(--v-muted)">
              <span className="money font-semibold text-(--v-ink)">
                {groupPhone(SHOP.payNumber)}
              </span>{" "}
              · {SHOP.payName}
            </p>
          </div>
          <p className="mt-4 font-display text-[15px] font-semibold text-(--v-accent)">
            {dict.orders.thankYou}
          </p>
        </div>

        <div className="w-56 shrink-0">
          <dl className="money">
            <TotalRow label={dict.orders.subtotal} value={order.itemsSubtotal} />
            {order.discount > 0 && (
              <TotalRow label={dict.orders.discount} value={-order.discount} />
            )}
            <TotalRow label={dict.orders.deliveryFee} value={order.deliveryFee} />
            <div className="mt-1.5 flex items-baseline justify-between border-t-2 border-(--v-accent) pt-1.5 pb-0.5">
              <dt className="font-semibold">{dict.orders.total}</dt>
              <dd className="font-display text-xl font-bold">
                {formatMoney(order.total)}{" "}
                <span className="text-xs font-semibold text-(--v-muted)">{currency}</span>
              </dd>
            </div>
            {order.returnedAmount > 0 && (
              <TotalRow label={dict.returns.returnedItems} value={-order.returnedAmount} />
            )}
            {owing && (
              <>
                <TotalRow label={dict.orders.advance} value={order.paidAmount} />
                <div className="mt-1.5 flex items-baseline justify-between rounded-md bg-(--v-accent) px-3 py-1 text-white">
                  <dt className="font-semibold">{dict.orders.balance}</dt>
                  <dd className="font-display text-lg font-bold">
                    {formatMoney(balance)} <span className="text-xs font-semibold">{currency}</span>
                  </dd>
                </div>
              </>
            )}
          </dl>
        </div>
      </section>
    </div>
  );
}

function IconLine({
  icon: Icon,
  children,
}: {
  icon: (props: { className?: string }) => React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <p className="flex items-start gap-2">
      <Icon className="mt-[3px] h-3.5 w-3.5 shrink-0 text-(--v-accent)" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

function TotalRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between py-px">
      <dt className="text-(--v-muted)">{label}</dt>
      <dd>{formatMoney(value)}</dd>
    </div>
  );
}
