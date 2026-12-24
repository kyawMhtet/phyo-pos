import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

// A product line — one flyer's worth of goods, e.g. "China Made Deli Bag". The UI
// calls this a "product"; each size under it is a `products` row.
export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  // What `products.stock` is counted in: pcs, kg, yard...
  stockUnit: text("stock_unit").notNull().default("pcs"),
  // Comma-separated colours/designs the customer picks from. Not stock-tracked.
  options: text("options"),
  // Warn when a size's stock is at or below this. 0 turns the warning off.
  lowStockAt: integer("low_stock_at").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
});

// One size within a product line. `name` is the size ("15 x 25 cm"), `variant` an
// optional extra line under it ('5.9"x9.8"'). Stock is held here, in the line's
// stockUnit, and shared by all of the size's packs.
export const products = sqliteTable("products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  categoryId: integer("category_id").references(() => categories.id),
  name: text("name").notNull(),
  variant: text("variant"),
  // Superseded by product_packs; only kept in step with the first pack so the
  // migration stays additive. Read prices from product_packs.
  price: integer("price").notNull(),
  costPrice: integer("cost_price").notNull().default(0),
  stock: integer("stock").notNull().default(0),
  // How many stock units one pack from the supplier holds. Only for entering and
  // showing stock; selling always goes through product_packs.
  supplierPackSize: integer("supplier_pack_size"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// How a size is sold: "100 pcs", "1 kg", "1 roll". Selling one pack takes
// unitsPerPack off products.stock.
export const productPacks = sqliteTable("product_packs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  unitsPerPack: integer("units_per_pack").notNull().default(1),
  price: integer("price").notNull(),
  costPrice: integer("cost_price").notNull().default(0),
  // Price for wholesale buyers (လက်ကားစျေး). Null means not set. Not used by Sell yet.
  wholesalePrice: integer("wholesale_price"),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const customers = sqliteTable("customers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone"),
  address: text("address"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerId: integer("customer_id").references(() => customers.id),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone"),
  address: text("address"),
  // Who takes the parcel (DHL, Royal Express...), typed at checkout. Delivery only.
  courier: text("courier"),
  note: text("note"),
  status: text("status", {
    enum: ["pending", "packed", "delivered", "cancelled"],
  })
    .notNull()
    .default("pending"),
  fulfillment: text("fulfillment", { enum: ["delivery", "pickup"] })
    .notNull()
    .default("delivery"),
  paymentMethod: text("payment_method", {
    enum: ["cash", "kpay", "wave", "ayapay", "transfer", "other"],
  })
    .notNull()
    .default("cash"),
  // Money kept from the customer so far: received, minus anything given back on a
  // return. Balance is total - returnedAmount - paidAmount (lib/orders.ts#orderBalance).
  paidAmount: integer("paid_amount").notNull().default(0),
  // What the goods taken back on returns were worth. `total` stays as sold; the bill
  // the customer owes is total - returnedAmount.
  returnedAmount: integer("returned_amount").notNull().default(0),
  handledBy: text("handled_by"),
  itemsSubtotal: integer("items_subtotal").notNull(),
  deliveryFee: integer("delivery_fee").notNull().default(0),
  discount: integer("discount").notNull().default(0),
  total: integer("total").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const orderItems = sqliteTable("order_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  productId: integer("product_id")
    .notNull()
    .references(() => products.id),
  // No FK: packs can be deleted, the snapshot fields below keep the history.
  packId: integer("pack_id"),
  packLabel: text("pack_label"),
  unitsPerPack: integer("units_per_pack").notNull().default(1),
  optionLabel: text("option_label"),
  productName: text("product_name").notNull(),
  unitPrice: integer("unit_price").notNull(),
  unitCost: integer("unit_cost").notNull().default(0),
  quantity: integer("quantity").notNull(),
  subtotal: integer("subtotal").notNull(),
});

// Goods a customer brought back after delivery. The original order and its items are
// never changed; the return sits on top of it, dated the day it happened.
export const orderReturns = sqliteTable("order_returns", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  // What the returned goods are worth. Clears what the customer still owes first;
  // the rest is `refund`.
  amount: integer("amount").notNull(),
  // Money handed back to the customer.
  refund: integer("refund").notNull().default(0),
  refundMethod: text("refund_method", {
    enum: ["cash", "kpay", "wave", "ayapay", "transfer", "other"],
  }),
  note: text("note"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const orderReturnItems = sqliteTable("order_return_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  returnId: integer("return_id")
    .notNull()
    .references(() => orderReturns.id, { onDelete: "cascade" }),
  orderItemId: integer("order_item_id")
    .notNull()
    .references(() => orderItems.id),
  // Packs brought back, in the order item's pack.
  quantity: integer("quantity").notNull(),
  // Stock units put back on the shelf: all of them for unopened packs, fewer for
  // opened ones, 0 for used bags.
  restockedUnits: integer("restocked_units").notNull().default(0),
  // This line's share of the return's amount.
  amount: integer("amount").notNull(),
  // What the restocked units cost, from the order item's unitCost. Comes off cost of
  // goods in reports; used bags that aren't restocked stay a cost.
  restockedCost: integer("restocked_cost").notNull().default(0),
});

export const stockAdjustments = sqliteTable("stock_adjustments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id")
    .notNull()
    .references(() => products.id),
  change: integer("change").notNull(),
  reason: text("reason").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const expenses = sqliteTable("expenses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  description: text("description").notNull(),
  amount: integer("amount").notNull(),
  category: text("category"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});
