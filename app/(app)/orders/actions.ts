"use server";

import { z } from "zod";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db/client";
import {
  categories,
  customers,
  orderItems,
  orderReturnItems,
  orderReturns,
  orders,
  productPacks,
  products,
} from "@/lib/db/schema";
import { getDictionary } from "@/lib/i18n";
import { parseOptions, sizeLabel, stockAsPacks } from "@/lib/catalog";
import { hasErrors, type FieldErrors, type FormResult } from "@/lib/form";
import { formatMoney } from "@/lib/money";
import { canCancelOrder, orderBalance, PAYMENT_METHODS } from "@/lib/orders";
import { returnLineValue, settleReturn, splitAmount } from "@/lib/returns";
import { applyStockChange } from "@/lib/stock";

export type OrderResult = FormResult & { orderId?: number };

const orderSchema = z.object({
  lines: z
    .array(
      z.object({
        packId: z.number().int().positive(),
        quantity: z.number().int().positive(),
        option: z.string().nullable(),
      })
    )
    .min(1),
  fulfillment: z.enum(["delivery", "pickup"]),
  customerId: z.number().int().positive().nullable(),
  customerName: z.string().trim(),
  customerPhone: z.string().trim(),
  address: z.string().trim(),
  courier: z.string().trim().max(100),
  note: z.string().trim(),
  handledBy: z.string().trim(),
  deliveryFee: z.number().int().min(0),
  discount: z.number().int().min(0),
  payment: z.enum(["full", "advance", "none"]),
  advance: z.number().int().min(0),
  paymentMethod: z.enum(PAYMENT_METHODS),
});

export type OrderInput = z.infer<typeof orderSchema>;

class OutOfStockError extends Error {}

function refreshSalesPages() {
  revalidatePath("/orders");
  revalidatePath("/products", "layout");
  revalidatePath("/sell");
  revalidatePath("/customers", "layout");
  revalidatePath("/reports");
  revalidatePath("/");
}

export async function createOrder(input: OrderInput): Promise<OrderResult> {
  const { dict } = await getDictionary();

  const parsed = orderSchema.safeParse(input);
  if (!parsed.success) return { error: dict.orders.errorAddProduct };
  const data = parsed.data;

  const isDelivery = data.fulfillment === "delivery";

  const db = getDb();

  // Prices, costs and names always come from the DB — only ids and quantities are
  // taken from the client.
  const packRows = await db
    .select({
      packId: productPacks.id,
      packLabel: productPacks.label,
      unitsPerPack: productPacks.unitsPerPack,
      price: productPacks.price,
      costPrice: productPacks.costPrice,
      productId: products.id,
      sizeName: products.name,
      stock: products.stock,
      isActive: products.isActive,
      lineName: categories.name,
      lineOptions: categories.options,
      stockUnit: categories.stockUnit,
    })
    .from(productPacks)
    .innerJoin(products, eq(productPacks.productId, products.id))
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .where(
      inArray(
        productPacks.id,
        data.lines.map((line) => line.packId)
      )
    );
  const packsById = new Map(packRows.map((row) => [row.packId, row]));

  const unitsByProduct = new Map<number, number>();
  const items: Omit<typeof orderItems.$inferInsert, "orderId">[] = [];
  for (const line of data.lines) {
    const pack = packsById.get(line.packId);
    if (!pack || !pack.isActive) return { error: dict.orders.errorProductUnavailable };

    const units = line.quantity * pack.unitsPerPack;
    unitsByProduct.set(pack.productId, (unitsByProduct.get(pack.productId) ?? 0) + units);

    items.push({
      productId: pack.productId,
      productName: sizeLabel(pack.lineName, pack.sizeName),
      packId: pack.packId,
      packLabel: pack.packLabel,
      unitsPerPack: pack.unitsPerPack,
      optionLabel:
        line.option && parseOptions(pack.lineOptions).includes(line.option) ? line.option : null,
      unitPrice: pack.price,
      unitCost: pack.costPrice,
      quantity: line.quantity,
      subtotal: pack.price * line.quantity,
    });
  }

  const itemsSubtotal = items.reduce((sum, item) => sum + item.subtotal, 0);
  const deliveryFee = isDelivery ? data.deliveryFee : 0;
  const discount = data.discount;
  const total = itemsSubtotal + deliveryFee - discount;

  const fieldErrors: FieldErrors = {};
  if (isDelivery && !data.customerName) fieldErrors.customerName = dict.orders.errorCustomerName;
  if (discount > itemsSubtotal) fieldErrors.discount = dict.checkout.errorDiscountTooMuch;
  if (data.payment === "advance") {
    if (data.advance === 0) fieldErrors.advance = dict.checkout.errorAdvance;
    else if (data.advance > total) fieldErrors.advance = dict.checkout.errorAdvanceTooMuch;
  }
  if (hasErrors(fieldErrors)) return { fieldErrors };

  const paidAmount =
    data.payment === "full" ? total : data.payment === "advance" ? data.advance : 0;

  const customerPhone = data.customerPhone || undefined;
  const address = data.address || undefined;

  try {
    const orderId = await db.transaction(async (tx) => {
      let customerId = data.customerId ?? undefined;
      if (customerId) {
        await tx
          .update(customers)
          .set({ name: data.customerName, phone: customerPhone, address })
          .where(eq(customers.id, customerId));
      } else if (data.customerName) {
        const existing = customerPhone
          ? await tx.query.customers.findFirst({ where: eq(customers.phone, customerPhone) })
          : undefined;
        if (existing) {
          customerId = existing.id;
        } else {
          const [created] = await tx
            .insert(customers)
            .values({ name: data.customerName, phone: customerPhone, address })
            .returning({ id: customers.id });
          customerId = created.id;
        }
      }

      const [order] = await tx
        .insert(orders)
        .values({
          customerId,
          customerName: data.customerName || dict.checkout.walkIn,
          customerPhone,
          address,
          courier: (isDelivery && data.courier) || undefined,
          note: data.note || undefined,
          status: isDelivery ? "pending" : "delivered",
          fulfillment: data.fulfillment,
          paymentMethod: data.paymentMethod,
          paidAmount,
          handledBy: data.handledBy || undefined,
          itemsSubtotal,
          deliveryFee,
          discount,
          total,
        })
        .returning({ id: orders.id });

      await tx.insert(orderItems).values(items.map((item) => ({ orderId: order.id, ...item })));

      for (const [productId, units] of unitsByProduct) {
        const updated = await tx
          .update(products)
          .set({ stock: sql`${products.stock} - ${units}` })
          .where(and(eq(products.id, productId), gte(products.stock, units)))
          .returning({ id: products.id });
        if (updated.length === 0) {
          const pack = packRows.find((row) => row.productId === productId)!;
          const [size] = await tx
            .select({ stock: products.stock })
            .from(products)
            .where(eq(products.id, productId));
          const packs = await tx
            .select({ label: productPacks.label, unitsPerPack: productPacks.unitsPerPack })
            .from(productPacks)
            .where(eq(productPacks.productId, productId));
          throw new OutOfStockError(
            `${dict.orders.errorNotEnoughStock}: ${sizeLabel(pack.lineName, pack.sizeName)} (${stockAsPacks(size.stock, packs, pack.stockUnit)})`
          );
        }
      }

      return order.id;
    });

    refreshSalesPages();
    return { orderId };
  } catch (error) {
    if (error instanceof OutOfStockError) return { error: error.message };
    throw error;
  }
}

export async function setOrderStatus(orderId: number, status: "packed" | "delivered") {
  const db = getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!order || order.status === "cancelled") return;

  await db.update(orders).set({ status }).where(eq(orders.id, orderId));
  revalidatePath(`/orders/${orderId}`);
  refreshSalesPages();
}

const paymentSchema = z.object({
  amount: z.number().int().min(0),
  method: z.enum(PAYMENT_METHODS),
});

export async function recordPayment(
  orderId: number,
  input: z.infer<typeof paymentSchema>
): Promise<FormResult> {
  const { dict } = await getDictionary();
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success || parsed.data.amount === 0) {
    return { fieldErrors: { amount: dict.orders.errorPaymentAmount } };
  }

  const db = getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!order || order.status === "cancelled") return { error: dict.orders.errorOrderCancelled };

  const balance = orderBalance(order);
  if (parsed.data.amount > balance) {
    return {
      fieldErrors: {
        amount: `${dict.orders.errorPaymentTooMuch} (${formatMoney(balance)})`,
      },
    };
  }

  await db
    .update(orders)
    .set({
      paidAmount: order.paidAmount + parsed.data.amount,
      paymentMethod: parsed.data.method,
    })
    .where(eq(orders.id, orderId));

  revalidatePath(`/orders/${orderId}`);
  refreshSalesPages();
  return {};
}

// Cancelling is final and puts the goods back on the shelf, logged like any other
// stock change. It's for mistakes (see canCancelOrder); goods coming back after
// delivery go through createReturn instead.
export async function cancelOrder(orderId: number): Promise<FormResult> {
  const { dict } = await getDictionary();
  const db = getDb();

  const refused = await db.transaction(async (tx) => {
    const current = await tx.query.orders.findFirst({ where: eq(orders.id, orderId) });
    if (!current) return dict.common.errorGeneric;
    const returned = await tx.query.orderReturns.findFirst({
      where: eq(orderReturns.orderId, orderId),
    });
    if (!canCancelOrder(current, Boolean(returned))) return dict.orders.errorCantCancel;

    const [order] = await tx
      .update(orders)
      .set({ status: "cancelled" })
      .where(and(eq(orders.id, orderId), sql`${orders.status} != 'cancelled'`))
      .returning({ id: orders.id });
    if (!order) return;

    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
    for (const item of items) {
      await applyStockChange(
        tx,
        item.productId,
        item.quantity * item.unitsPerPack,
        `${dict.stock.reasonCancelled} #${orderId}`
      );
    }
  });
  if (refused) return { error: refused };

  revalidatePath(`/orders/${orderId}`);
  refreshSalesPages();
  return {};
}

const returnSchema = z.object({
  lines: z
    .array(
      z.object({
        orderItemId: z.number().int().positive(),
        quantity: z.number().int().positive(),
        restockedUnits: z.number().int().min(0),
      })
    )
    .min(1),
  amount: z.number().int().min(0),
  refundMethod: z.enum(PAYMENT_METHODS),
  note: z.string().trim(),
});

export type ReturnInput = z.infer<typeof returnSchema>;

class ReturnRefused extends Error {}

// Goods brought back after delivery. The order and its items stay exactly as sold;
// the return is its own dated record. Its worth clears what the customer still owes
// first, and the rest is handed back. Prices, costs and what's left to return all
// come from the DB, never from the client.
export async function createReturn(orderId: number, input: ReturnInput): Promise<FormResult> {
  const { dict } = await getDictionary();
  const parsed = returnSchema.safeParse(input);
  if (!parsed.success) return { error: dict.returns.errorNothing };
  const data = parsed.data;

  const db = getDb();
  try {
    await db.transaction(async (tx) => {
      const order = await tx.query.orders.findFirst({ where: eq(orders.id, orderId) });
      if (!order) throw new ReturnRefused(dict.common.errorGeneric);
      if (order.status !== "delivered") throw new ReturnRefused(dict.returns.errorNotDelivered);

      const sold = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      const already = await tx
        .select({
          orderItemId: orderReturnItems.orderItemId,
          quantity: sql<number>`sum(${orderReturnItems.quantity})`,
        })
        .from(orderReturnItems)
        .innerJoin(orderReturns, eq(orderReturnItems.returnId, orderReturns.id))
        .where(eq(orderReturns.orderId, orderId))
        .groupBy(orderReturnItems.orderItemId);
      const alreadyById = new Map(already.map((row) => [row.orderItemId, Number(row.quantity)]));

      const lines = data.lines.map((line) => {
        const item = sold.find((row) => row.id === line.orderItemId);
        if (!item) throw new ReturnRefused(dict.common.errorGeneric);
        const left = item.quantity - (alreadyById.get(item.id) ?? 0);
        if (line.quantity > left) throw new ReturnRefused(dict.returns.errorTooMany);
        if (line.restockedUnits > line.quantity * item.unitsPerPack) {
          throw new ReturnRefused(dict.returns.errorTooManyUnits);
        }
        return { ...line, item };
      });
      if (new Set(lines.map((line) => line.orderItemId)).size !== lines.length) {
        throw new ReturnRefused(dict.common.errorGeneric);
      }

      const maxAmount = order.total - order.returnedAmount;
      if (data.amount > maxAmount) {
        throw new ReturnRefused(`${dict.returns.errorAmountTooMuch} (${formatMoney(maxAmount)})`);
      }

      const { refund } = settleReturn(data.amount, orderBalance(order));
      const shares = splitAmount(
        data.amount,
        lines.map((line) => returnLineValue(line.item, order, line.quantity))
      );

      const [created] = await tx
        .insert(orderReturns)
        .values({
          orderId,
          amount: data.amount,
          refund,
          refundMethod: refund > 0 ? data.refundMethod : null,
          note: data.note || undefined,
        })
        .returning({ id: orderReturns.id });

      await tx.insert(orderReturnItems).values(
        lines.map((line, index) => ({
          returnId: created.id,
          orderItemId: line.orderItemId,
          quantity: line.quantity,
          restockedUnits: line.restockedUnits,
          amount: shares[index],
          restockedCost: Math.round(
            (line.item.unitCost * line.restockedUnits) / line.item.unitsPerPack
          ),
        }))
      );

      await tx
        .update(orders)
        .set({
          returnedAmount: sql`${orders.returnedAmount} + ${data.amount}`,
          paidAmount: sql`${orders.paidAmount} - ${refund}`,
        })
        .where(eq(orders.id, orderId));

      for (const line of lines) {
        if (line.restockedUnits === 0) continue;
        await applyStockChange(
          tx,
          line.item.productId,
          line.restockedUnits,
          `${dict.stock.reasonReturn} #${orderId}`
        );
      }
    });
  } catch (error) {
    if (error instanceof ReturnRefused) return { error: error.message };
    throw error;
  }

  revalidatePath(`/orders/${orderId}`);
  refreshSalesPages();
  return {};
}
