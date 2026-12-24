// Adds orders.courier, the optional delivery service typed at checkout (DHL, Royal
// Express...). It starts empty on every existing order; nothing else changes.
//
// Applied from the reviewed SQL for the same reasons as apply-migration.ts: this
// database has no drizzle migration history, and `drizzle-kit push` can't be trusted.
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";

const MIGRATION = "drizzle/0005_order_courier.sql";

async function main() {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("TURSO_DATABASE_URL is not set");
  const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });

  const { rows } = await client.execute(
    "select 1 from pragma_table_info('orders') where name = 'courier'"
  );
  if (rows.length > 0) {
    console.log("migration already applied");
    return;
  }

  const statements = readFileSync(MIGRATION, "utf8")
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);

  // A batch is one transaction: it all applies or none of it does.
  await client.batch(statements, "write");
  console.log(`applied ${statements.length} statements from ${MIGRATION}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
