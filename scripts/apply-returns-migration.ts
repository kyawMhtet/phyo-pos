// Adds returns: two new tables and orders.returned_amount (0 on every existing order,
// so no balance changes). Nothing existing is rewritten or deleted.
//
// Applied from the reviewed SQL for the same reasons as apply-migration.ts: this
// database has no drizzle migration history, and `drizzle-kit push` can't be trusted.
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";

const MIGRATION = "drizzle/0004_order_returns.sql";

async function main() {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("TURSO_DATABASE_URL is not set");
  const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });

  const { rows } = await client.execute(
    "select 1 from sqlite_master where type = 'table' and name = 'order_returns'"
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
