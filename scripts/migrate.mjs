// Applies db/migrations/*.sql to the database before a production deploy goes
// live, so new code never runs against a schema that lacks what it needs.
//
// Runs as part of `bun run build`, but only when VERCEL_ENV=production (the
// build Vercel does after a merge to main). Preview and local builds skip it,
// because previews can point at the production database. If a migration fails,
// the build fails and the current deployment stays live.
//
// Each file runs once, in name order, inside a transaction, and is recorded in
// schema_migrations. Files must also be safe to re-run (IF NOT EXISTS etc.),
// since some were applied by hand before this script existed.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { neonConfig, Pool } from "@neondatabase/serverless";

const force = process.argv.includes("--force");
if (process.env.VERCEL_ENV !== "production" && !force) {
  console.log(`[migrate] skipped (VERCEL_ENV=${process.env.VERCEL_ENV ?? "unset"}); runs on production builds only`);
  process.exit(0);
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[migrate] DATABASE_URL is not set; can't apply migrations");
  process.exit(1);
}

if (!globalThis.WebSocket) {
  console.error("[migrate] needs Node 22 or newer (built-in WebSocket)");
  process.exit(1);
}
neonConfig.webSocketConstructor = globalThis.WebSocket;

const dir = join(process.cwd(), "db", "migrations");
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();

const pool = new Pool({ connectionString: url });
const client = await pool.connect();
try {
  await client.query(`
    create table if not exists schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )
  `);
  const { rows } = await client.query("select name from schema_migrations");
  const applied = new Set(rows.map((r) => r.name));

  for (const name of files) {
    if (applied.has(name)) continue;
    const body = await readFile(join(dir, name), "utf8");
    console.log(`[migrate] applying ${name}`);
    await client.query("begin");
    try {
      await client.query(body);
      await client.query("insert into schema_migrations (name) values ($1)", [name]);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw new Error(`${name} failed: ${error.message}`, { cause: error });
    }
  }
  console.log(`[migrate] up to date (${files.length} migration${files.length === 1 ? "" : "s"})`);
} finally {
  client.release();
  await pool.end();
}
