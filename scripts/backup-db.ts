// Copies every table of the database in .env.local into backups/ (git-ignored):
// a readable JSON file and a SQLite file with the same schema and rows. It only
// reads from the database: run it before any migration.
//
//   npm run db:backup -- before-returns
import { mkdirSync, writeFileSync } from "node:fs";
import { createClient, type InValue } from "@libsql/client";

async function main() {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("TURSO_DATABASE_URL is not set");
  const live = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });

  const label = (process.argv[2] ?? "backup").replace(/[^a-z0-9-]/gi, "-");
  // Myanmar time, like the rest of the app: 2026-12-24-1449.
  const stamp = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Yangon",
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(new Date())
    .replace(" ", "-")
    .replace(":", "");
  const base = `backups/${stamp}-${label}`;
  mkdirSync("backups", { recursive: true });

  const { rows: tableRows } = await live.execute(
    "select name, sql from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '_litestream%' order by name"
  );

  const tables: Record<string, { sql: string; columns: string[]; rows: unknown[][] }> = {};
  for (const table of tableRows) {
    const name = String(table.name);
    const result = await live.execute(`select * from "${name}"`);
    tables[name] = {
      sql: String(table.sql),
      columns: result.columns,
      rows: result.rows.map((row) => result.columns.map((_, index) => row[index])),
    };
  }

  writeFileSync(
    `${base}.json`,
    JSON.stringify({ takenAt: new Date().toISOString(), source: new URL(url).host, tables }, null, 1)
  );

  // The same data as a SQLite file, so it can be opened or restored directly.
  // All tables first, and no foreign key checks while copying, so rows can go in
  // in any order.
  const copy = createClient({ url: `file:${base}.db` });
  await copy.execute("pragma foreign_keys = off");
  for (const table of Object.values(tables)) await copy.execute(table.sql);
  for (const [name, table] of Object.entries(tables)) {
    if (table.rows.length === 0) continue;
    const placeholders = table.columns.map(() => "?").join(", ");
    const columns = table.columns.map((column) => `"${column}"`).join(", ");
    await copy.batch(
      table.rows.map((row) => ({
        sql: `insert into "${name}" (${columns}) values (${placeholders})`,
        args: row as InValue[],
      })),
      "write"
    );
  }

  // Check the copy holds exactly what was read.
  let ok = true;
  for (const [name, table] of Object.entries(tables)) {
    const { rows } = await copy.execute(`select count(*) as n from "${name}"`);
    const copied = Number(rows[0].n);
    if (copied !== table.rows.length) ok = false;
    console.log(`${name.padEnd(20)} ${String(table.rows.length).padStart(6)} rows${copied === table.rows.length ? "" : `  ✗ copy has ${copied}`}`);
  }
  copy.close();
  live.close();

  if (!ok) throw new Error("backup copy doesn't match the database");
  console.log(`\nsaved ${base}.json and ${base}.db`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
