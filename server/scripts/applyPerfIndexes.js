// One-off: apply performance indexes on production.
// Purely additive (CREATE INDEX IF NOT EXISTS only) — no data is modified.
// Connects exactly like the running app: localhost, credentials from server/.env.
// Usage: node scripts/applyPerfIndexes.js <path-to-sql>
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { Client } = require('pg');

const env = dotenv.parse(fs.readFileSync(path.join(__dirname, '../.env')));
const val = (k, fallback) => String(env[k] ?? fallback ?? '').trim();

const client = new Client({
  host: 'localhost', // same as the running app (server/.env DB_HOST is stale)
  port: Number(val('DB_PORT', 5432)),
  user: val('MAIN_DB_USER') || val('DB_USER'),
  password: val('MAIN_DB_PASSWORD') || val('DB_PASSWORD'),
  database: val('MAIN_DB_NAME') || val('DB_NAME'),
  connectionTimeoutMillis: 10000,
});

const sqlPath = process.argv[2] || path.join(__dirname, '../migrations/20260611_performance_indexes_prod.sql');

(async () => {
  await client.connect();
  const r = await client.query('SELECT current_database() AS db');
  console.log(`Connected to: ${r.rows[0].db}`);

  const raw = fs.readFileSync(sqlPath, 'utf8');
  // Strip comment lines BEFORE splitting so semicolons inside comments don't break statements
  const statements = raw
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  let ok = 0, skipped = 0, failed = 0;
  for (const stmt of statements) {
    const label = stmt.replace(/\s+/g, ' ').slice(0, 80);
    try {
      await client.query(stmt);
      console.log(`OK   ${label}`);
      ok++;
    } catch (err) {
      if (err.code === '42P07') {
        console.log(`SKIP ${label}`);
        skipped++;
      } else {
        console.error(`FAIL ${label} -> ${err.message}`);
        failed++;
      }
    }
  }

  const verify = await client.query(
    `SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname LIKE 'idx_%' ORDER BY indexname`,
  );
  console.log(`\nDone. ok=${ok} skipped=${skipped} failed=${failed}`);
  console.log(`idx_* indexes now in DB (${verify.rows.length}):`);
  verify.rows.forEach((row) => console.log(`  ${row.indexname}`));
  await client.end();
  process.exit(failed > 0 ? 1 : 0);
})().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
