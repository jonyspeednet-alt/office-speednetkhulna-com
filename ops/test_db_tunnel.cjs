const fs = require('fs');
const path = require('path');
const dotenv = require('../server/node_modules/dotenv');
const { Client } = require('../server/node_modules/pg');

const envPath = path.resolve(__dirname, '../secrets/.env.local');
if (!fs.existsSync(envPath)) throw new Error('Missing secrets/.env.local');
const env = dotenv.parse(fs.readFileSync(envPath));
const client = new Client({ host: '127.0.0.1', port: 5433, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME, connectionTimeoutMillis: 5000, statement_timeout: 5000 });

(async () => {
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const result = await client.query(`SELECT current_database() AS database, current_user AS database_user, current_setting('transaction_read_only') AS transaction_read_only`);
    const row = result.rows[0];
    if (row.database !== 'office_db' || row.transaction_read_only !== 'on') throw new Error('Unexpected database target or transaction mode');
    console.log(`[OK] ${row.database} reachable through 127.0.0.1:5433 as ${row.database_user}; read-only transaction verified`);
  } finally {
    try { await client.query('ROLLBACK'); } catch (_) {}
    await client.end();
  }
})().catch((error) => { console.error(`[FAIL] ${error.message}`); process.exitCode = 1; });
