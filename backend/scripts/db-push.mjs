// Applies any new supabase/migrations/*.sql to the live Supabase database.
// Run: npm run db:push            (reads SUPABASE_DB_PASSWORD from backend/.env)
//      npm run db:push -- --dry   (only show what would run)
//
// Applied versions are recorded in supabase_migrations.schema_migrations (the same table the
// Supabase CLI uses), so each migration runs once. Each migration runs in its own transaction.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = fileURLToPath(new URL("..", import.meta.url));
const dry = process.argv.includes("--dry");

// backend/.env (never committed)
const envFile = path.join(root, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const password = process.env.SUPABASE_DB_PASSWORD;
if (!password) { console.error("Put your database password in backend/.env as SUPABASE_DB_PASSWORD=..."); process.exit(1); }

const PROJECT = process.env.SUPABASE_PROJECT_REF ?? "hifysazqszselmaztipi";
const HOST = process.env.SUPABASE_POOLER_HOST ?? "aws-0-eu-west-1.pooler.supabase.com";

// Databases set up by pasting 01_database.sql have no migration history yet. A migration counts as
// already installed when the object it creates exists.
const MARKERS = {
  "20261216100000": "public.employees",
  "20261216100100": "public.employees",
  "20261216100150": "public.employees",
  "20261216100200": "public.employees",
  "20261216100300": "public.employees",
  "20261217100000": "public.compensation_requests",
};

const db = new pg.Client({
  host: HOST, port: 5432, database: "postgres", user: `postgres.${PROJECT}`, password,
  ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 15000,
});
await db.connect();
try {
  await db.query(`create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text)`);
  const done = new Set((await db.query("select version from supabase_migrations.schema_migrations")).rows.map((r) => r.version));

  const files = fs.readdirSync(path.join(root, "supabase/migrations")).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  let applied = 0;
  for (const f of files) {
    const [version, ...rest] = f.replace(/\.sql$/, "").split("_");
    const name = rest.join("_");
    if (done.has(version)) continue;

    const marker = MARKERS[version];
    if (marker && (await db.query("select to_regclass($1) r", [marker])).rows[0].r) {
      console.log(`✔ ${f}: already installed, recorded`);
      if (!dry) await db.query("insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)", [version, name]);
      continue;
    }

    if (dry) { console.log(`→ ${f}: would apply`); continue; }
    const sql = fs.readFileSync(path.join(root, "supabase/migrations", f), "utf8");
    try {
      await db.query("begin");
      await db.query(sql);
      await db.query("insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)", [version, name]);
      await db.query("commit");
      applied++;
      console.log(`✔ ${f}: applied`);
    } catch (e) {
      await db.query("rollback");
      console.error(`✘ ${f}: ${e.message}\nNothing from this migration was changed.`);
      process.exit(1);
    }
  }
  console.log(dry ? "Dry run: nothing changed." : applied ? `Done: ${applied} migration(s) applied.` : "Database is up to date.");
} finally {
  await db.end();
}
