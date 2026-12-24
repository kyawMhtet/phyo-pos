import "server-only";
import { asc, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  categories,
  orderItems,
  orderReturnItems,
  orderReturns,
  orders,
  productPacks,
  products,
} from "@/lib/db/schema";
import { parseOptions, type Pack, type ProductLine, type Size } from "@/lib/catalog";

export async function getProductLines(): Promise<ProductLine[]> {
  const db = getDb();
  const [lineRows, sizeRows, packRows] = await Promise.all([
    db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.id)),
    db.select().from(products).orderBy(asc(products.sortOrder), asc(products.id)),
    db.select().from(productPacks).orderBy(asc(productPacks.sortOrder), asc(productPacks.id)),
  ]);

  const packsBySize = new Map<number, Pack[]>();
  for (const pack of packRows) {
    const list = packsBySize.get(pack.productId) ?? [];
    list.push({
      id: pack.id,
      label: pack.label,
      unitsPerPack: pack.unitsPerPack,
      price: pack.price,
      costPrice: pack.costPrice,
      wholesalePrice: pack.wholesalePrice,
    });
    packsBySize.set(pack.productId, list);
  }

  const sizesByLine = new Map<number, Size[]>();
  for (const size of sizeRows) {
    if (size.categoryId === null) continue;
    const list = sizesByLine.get(size.categoryId) ?? [];
    list.push({
      id: size.id,
      name: size.name,
      note: size.variant,
      stock: size.stock,
      supplierPackSize: size.supplierPackSize,
      isActive: size.isActive,
      packs: packsBySize.get(size.id) ?? [],
    });
    sizesByLine.set(size.categoryId, list);
  }

  return lineRows.map((line) => ({
    id: line.id,
    name: line.name,
    stockUnit: line.stockUnit,
    options: parseOptions(line.options),
    lowStockAt: line.lowStockAt,
    sizes: sizesByLine.get(line.id) ?? [],
  }));
}

// What a customer still owes on an order, in SQL. Matches lib/orders.ts#orderBalance.
export const orderOwing = sql<number>`${orders.total} - ${orders.returnedAmount} - ${orders.paidAmount}`;

// Returned lines since `start`, dated by the return, not the order: a return comes
// off the day it happened and never changes an earlier day.
export async function getReturnedLines(start?: Date) {
  return getDb()
    .select({
      returnId: orderReturns.id,
      createdAt: orderReturns.createdAt,
      refund: orderReturns.refund,
      refundMethod: orderReturns.refundMethod,
      productName: orderItems.productName,
      packLabel: orderItems.packLabel,
      quantity: orderReturnItems.quantity,
      amount: orderReturnItems.amount,
      restockedCost: orderReturnItems.restockedCost,
    })
    .from(orderReturnItems)
    .innerJoin(orderReturns, eq(orderReturnItems.returnId, orderReturns.id))
    .innerJoin(orderItems, eq(orderReturnItems.orderItemId, orderItems.id))
    .where(start ? gte(orderReturns.createdAt, start) : undefined);
}
