const { Pool } = require('pg');
const pool = new Pool({
  user: '${DB_USER}',
  host: '127.0.0.1',
  database: '${DB_NAME}',
  password: '${DB_PASS}',
  port: 5433,
  connectionTimeoutMillis: 5000,
  ssl: false,
});
pool.query('SELECT 1 AS connected').then(r => {
  console.log('SUCCESS:', JSON.stringify(r.rows));
  process.exit(0);
}).catch(e => {
  console.log('FAILED:', e.code, '-', e.message);
  console.log('Detail:', e);
  process.exit(1);
});
