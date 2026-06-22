require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { Pool } = require('pg');
const pool = new Pool({
  user: process.env.DB_USER || '${DB_USER}',
  host: process.env.DB_HOST || '127.0.0.1',
  database: process.env.DB_NAME || '${DB_NAME}',
  password: process.env.DB_PASSWORD,
  port: Number(process.env.DB_PORT || 5433),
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
