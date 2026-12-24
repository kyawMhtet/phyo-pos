import { asc, desc, isNotNull, max } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { customers, orders } from "@/lib/db/schema";
import { getProductLines } from "@/lib/db/queries";
import { getDictionary } from "@/lib/i18n";
import { PageHelp } from "@/components/page-help";
import { Register } from "./register";

export default async function SellPage() {
  const { dict } = await getDictionary();
  const db = getDb();
  const [lines, customerRows, courierRows] = await Promise.all([
    getProductLines(),
    db
      .select({
        id: customers.id,
        name: customers.name,
        phone: customers.phone,
        address: customers.address,
      })
      .from(customers)
      .orderBy(asc(customers.name)),
    // Delivery services typed on past orders, most recently used first.
    db
      .select({ courier: orders.courier })
      .from(orders)
      .where(isNotNull(orders.courier))
      .groupBy(orders.courier)
      .orderBy(desc(max(orders.createdAt)))
      .limit(10),
  ]);

  const sellableLines = lines
    .map((line) => ({
      ...line,
      sizes: line.sizes.filter((size) => size.isActive && size.packs.length > 0),
    }))
    .filter((line) => line.sizes.length > 0);

  return (
    <Register
      lines={sellableLines}
      customers={customerRows}
      couriers={courierRows.map((row) => row.courier!)}
      dict={dict}
      help={<PageHelp topic="sell" dict={dict} />}
    />
  );
}
