import type { Dictionary } from "@/lib/i18n";
import { startOfDay } from "@/lib/time";

export const PAYMENT_METHODS = ["cash", "kpay", "wave", "ayapay", "transfer", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type OrderStatus = "pending" | "packed" | "delivered" | "cancelled";
export type PaymentState = "paid" | "partial" | "unpaid";

type Bill = { total: number; paidAmount: number; returnedAmount: number };

// What the customer still owes. Returned goods come off the bill.
export function orderBalance(order: Bill): number {
  return order.total - order.returnedAmount - order.paidAmount;
}

export function paymentState(order: Bill): PaymentState {
  if (orderBalance(order) <= 0) return "paid";
  return order.paidAmount > 0 ? "partial" : "unpaid";
}

// Cancelling takes the whole sale out of the reports and puts everything back on the
// shelf, so it's only for mistakes: orders not delivered yet, or delivered today.
// Anything older, or anything already partly returned, goes through a return.
export function canCancelOrder(
  order: { status: OrderStatus; createdAt: Date },
  hasReturns: boolean
): boolean {
  if (order.status === "cancelled" || hasReturns) return false;
  return order.status !== "delivered" || order.createdAt >= startOfDay();
}

export function statusLabels(dict: Dictionary): Record<OrderStatus, string> {
  return {
    pending: dict.orders.statusPending,
    packed: dict.orders.statusPacked,
    delivered: dict.orders.statusDelivered,
    cancelled: dict.orders.statusCancelled,
  };
}

export function paymentStateLabels(dict: Dictionary): Record<PaymentState, string> {
  return {
    paid: dict.orders.paymentPaid,
    partial: dict.orders.paymentPartial,
    unpaid: dict.orders.paymentUnpaid,
  };
}

export function paymentMethodLabels(dict: Dictionary): Record<PaymentMethod, string> {
  return {
    cash: dict.orders.cash,
    kpay: dict.orders.kpay,
    wave: dict.orders.wave,
    ayapay: dict.orders.ayapay,
    transfer: dict.orders.transfer,
    other: dict.orders.other,
  };
}
