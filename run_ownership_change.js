require('dotenv').config({ path: require('path').join(__dirname, 'secrets', '.env') });
require('dotenv').config({ path: require('path').join(__dirname, 'server', '.env') });
const { Pool } = require('pg');

const config = {
  user: process.env.SSH_USER || 'speeuvmq',
  host: 'localhost',
  database: process.env.DB_NAME || '${DB_NAME}',
  password: process.env.SSH_PASSWORD || process.env.DB_PASSWORD,
  port: Number(process.env.DB_PORT || 5432)
};

(async () => {
  const pool = new Pool(config);
  
  console.log("=== GRANTING ROLE MEMBERSHIP ===");
  try {
    await pool.query(`GRANT ${DB_USER} TO speeuvmq`);
    console.log("Successfully granted ${DB_USER} to speeuvmq!");
  } catch (err) {
    console.warn("Failed to grant role membership:", err.message);
  }

  console.log("=== GETTING TABLES OWNED BY speeuvmq ===");
  const res = await pool.query(`
    SELECT tablename 
    FROM pg_tables 
    WHERE schemaname = 'public' AND tableowner = 'speeuvmq'
  `);
  
  const tables = res.rows.map(r => r.tablename);
  console.log(`Found ${tables.length} tables owned by speeuvmq:`, tables);

  if (tables.length === 0) {
    console.log("No tables to transfer ownership of.");
    await pool.end();
    return;
  }

  console.log("=== TRANSFERRING OWNERSHIP TO ${DB_USER} ===");
  for (const table of tables) {
    try {
      await pool.query(`ALTER TABLE "${table}" OWNER TO ${DB_USER}`);
      console.log(`Successfully transferred ownership of table: ${table}`);
    } catch (err) {
      console.error(`Failed to transfer ownership of table: ${table}`, err.message);
    }
  }

  await pool.end();
})().catch(err => {
  console.error("Error running ownership change:", err.message);
  process.exit(1);
});
