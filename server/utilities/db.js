const { Pool } = require('pg');
const path = require('path');

// Environment variables are expected to be pre-loaded by config/env.js
// or by a standalone script calling utilities/envLoader.js

function extractDatabaseNameFromUrl(urlString) {
  if (!urlString) return '';
  try {
    const parsed = new URL(urlString);
    return decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  } catch {
    return '';
  }
}

const isProd = process.env.NODE_ENV === 'production';
const useMainDbInLocal = String(process.env.USE_MAIN_DB_IN_LOCAL || 'false').toLowerCase() === 'true';
const useMainCredentials = isProd || useMainDbInLocal;
const urlDatabaseName = extractDatabaseNameFromUrl(process.env.DATABASE_URL);
const expectedDatabase =
  process.env.EXPECTED_DB_NAME ||
  process.env.MAIN_DB_NAME ||
  process.env.DB_NAME ||
  urlDatabaseName ||
  'office_db';
const isContainerDeployment = String(process.env.PORT || '') === '3000' || String(process.env.PORT || '') === '8080';
const strictTargetCheck = String(
  process.env.STRICT_DB_TARGET ?? (isProd && !isContainerDeployment ? 'true' : 'false')
).toLowerCase() === 'true';
const strictTargetConnectivityExit = String(process.env.STRICT_DB_CONNECTIVITY_EXIT ?? 'false').toLowerCase() === 'true';
const keepAlivePingIntervalMs = Math.max(
  0,
  Number(process.env.DB_KEEPALIVE_PING_INTERVAL_MS || (isProd ? 30000 : 0))
);

const hasExplicitDbConfig = Boolean(
  process.env.DATABASE_URL ||
  process.env.PGHOST ||
  process.env.PGDATABASE ||
  process.env.DB_HOST ||
  process.env.DB_PASSWORD ||
  process.env.MAIN_DB_HOST ||
  process.env.MAIN_DB_PASSWORD
);
const useMockDb =
  process.env.NODE_ENV !== 'test' &&
  (String(process.env.USE_MOCK_DB || '').toLowerCase() === 'true' ||
    (String(process.env.USE_MOCK_DB || '').toLowerCase() !== 'false' && !hasExplicitDbConfig));

function createMockDbPool(expectedDbName) {
  const rateLimits = new Map();

  const executeMockQuery = async (textOrConfig, params = []) => {
    const rawSql = typeof textOrConfig === 'string'
      ? textOrConfig
      : String(textOrConfig?.text || '');
    const values = typeof textOrConfig === 'string'
      ? (Array.isArray(params) ? params : [])
      : (Array.isArray(textOrConfig?.values) ? textOrConfig.values : []);
    const sql = rawSql.replace(/\s+/g, ' ').trim();
    const lower = sql.toLowerCase();

    if (lower.includes('current_database()')) {
      return { rows: [{ current_db: expectedDbName }], rowCount: 1 };
    }
    if (/^select\s+1\b/.test(lower)) {
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    }
    if (lower.includes('has_profile_settings') && lower.includes('information_schema')) {
      return {
        rows: [{
          has_profile_settings: true,
          has_profit_share_column: true,
          has_channel_user_count_column: true,
        }],
        rowCount: 1,
      };
    }
    if (lower.includes('current_user') && lower.includes('pg_tables')) {
      return { rows: [{ current_user: 'postgres', table_owner: 'postgres' }], rowCount: 1 };
    }
    if (lower.includes('login_rate_limits')) {
      if (lower.startsWith('insert into login_rate_limits')) {
        const key = String(values[0] || '');
        const windowMs = Math.max(1000, Number(values[1] || 60000));
        const now = Date.now();
        const existing = rateLimits.get(key);
        const entry = (!existing || existing.resetAt <= now)
          ? { hits: 1, resetAt: now + windowMs }
          : { hits: existing.hits + 1, resetAt: existing.resetAt };
        rateLimits.set(key, entry);
        return { rows: [{ hits: entry.hits, reset_at: new Date(entry.resetAt) }], rowCount: 1 };
      }
      if (lower.startsWith('update login_rate_limits')) {
        const key = String(values[0] || '');
        const existing = rateLimits.get(key);
        if (existing) {
          if (lower.includes('hits = 0')) {
            rateLimits.delete(key);
          } else {
            existing.hits = Math.max(0, existing.hits - 1);
          }
        }
        return { rows: [], rowCount: existing ? 1 : 0 };
      }
      if (lower.startsWith('delete from login_rate_limits')) {
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        for (const [k, v] of rateLimits.entries()) {
          if (v.resetAt < cutoff) rateLimits.delete(k);
        }
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (/^select\s+count\s*\(/i.test(lower)) {
      return { rows: [{ c: 0, count: '0', total: 0, pending_count: 0 }], rowCount: 1 };
    }
    if (/^insert\s+into\b/i.test(lower) && /\breturning\s+id\b/i.test(lower)) {
      return { rows: [{ id: 1 }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };

  const query = (textOrConfig, params, callback) => {
    const cb = typeof params === 'function' ? params : callback;
    const queryParams = typeof params === 'function' ? [] : params;
    const promise = executeMockQuery(textOrConfig, queryParams);
    if (typeof cb === 'function') {
      promise.then((res) => cb(null, res), (err) => cb(err));
      return;
    }
    return promise;
  };

  const mockPool = {
    isMock: true,
    expectedDatabase: expectedDbName,
    totalCount: 0,
    idleCount: 0,
    waitingCount: 0,
    query,
    connect: async () => ({
      query,
      release: () => {},
      on: () => {},
    }),
    end: async () => {},
    on: () => mockPool,
    once: () => mockPool,
    removeListener: () => mockPool,
  };

  console.warn(
    `[DB] No PostgreSQL connection configured — using in-memory mock pool (target: ${expectedDbName}). Configure DB_* environment variables or Cloud SQL to connect PostgreSQL.`
  );
  return mockPool;
}

if (useMockDb) {
  module.exports = createMockDbPool(expectedDatabase);
} else {
  // Preference: Use MAIN_DB credentials if available in production
  const dbConfig = process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        max: Number(process.env.DB_POOL_MAX || 20),
        idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT_MS || 30000),
        connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS || 10000),
        keepAlive: true,
        keepAliveInitialDelayMillis: Number(process.env.DB_KEEPALIVE_DELAY_MS || 10000),
        query_timeout: Number(process.env.DB_QUERY_TIMEOUT_MS || 15000),
        statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS || 20000),
        maxUses: Number(process.env.DB_POOL_MAX_USES || 7500),
      }
    : {
        user: (useMainCredentials && process.env.MAIN_DB_USER) ? process.env.MAIN_DB_USER : (process.env.DB_USER || 'postgres'),
        host: (useMainCredentials && process.env.MAIN_DB_HOST) ? process.env.MAIN_DB_HOST : (process.env.DB_HOST || 'localhost'),
        database: (useMainCredentials && process.env.MAIN_DB_NAME) ? process.env.MAIN_DB_NAME : (process.env.DB_NAME || 'office_db'),
        password: (useMainCredentials && process.env.MAIN_DB_PASSWORD) ? process.env.MAIN_DB_PASSWORD : (process.env.DB_PASSWORD || ''),
        port: (useMainCredentials && process.env.MAIN_DB_PORT) ? process.env.MAIN_DB_PORT : (process.env.DB_PORT || 5432),

        max: Number(process.env.DB_POOL_MAX || 20),
        idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT_MS || 30000),
        connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS || 10000),
        keepAlive: true,
        keepAliveInitialDelayMillis: Number(process.env.DB_KEEPALIVE_DELAY_MS || 10000),
        query_timeout: Number(process.env.DB_QUERY_TIMEOUT_MS || 15000),
        statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS || 20000),
        maxUses: Number(process.env.DB_POOL_MAX_USES || 7500),
      };

  // Optional SSL for remote DB access (e.g. old server → new VPS over the internet, or Neon).
  // Auto-enabled for *.neon.tech hosts unless DB_SSL=false, or enable explicitly with DB_SSL=true.
  // Verifies server certificate by default; set DB_SSL_REJECT_UNAUTHORIZED=false only for self-signed certs.
  const isNeonUrl = (() => {
    if (!process.env.DATABASE_URL) return false;
    try {
      return new URL(process.env.DATABASE_URL).hostname.endsWith('.neon.tech');
    } catch {
      return false;
    }
  })();
  const sslExplicitlyDisabled = String(process.env.DB_SSL || '').toLowerCase() === 'false';
  const shouldEnableSsl =
    String(process.env.DB_SSL || '').toLowerCase() === 'true' ||
    (isNeonUrl && !sslExplicitlyDisabled);

  if (shouldEnableSsl) {
    const rejectUnauthorized = String(process.env.DB_SSL_REJECT_UNAUTHORIZED ?? 'true').toLowerCase() !== 'false';
    dbConfig.ssl = {
      rejectUnauthorized,
      ...(process.env.DB_SSL_CA ? { ca: process.env.DB_SSL_CA } : {}),
    };
    console.log(`[DB] SSL enabled for DB connection (rejectUnauthorized:${rejectUnauthorized})`);
  }

  // Log the connection target (without password)
  const targetHost = (() => {
    if (dbConfig.host) return dbConfig.host;
    if (process.env.DATABASE_URL) {
      try {
        return new URL(process.env.DATABASE_URL).hostname || 'DATABASE_URL';
      } catch {
        return 'DATABASE_URL';
      }
    }
    return 'DATABASE_URL';
  })();
  console.log(`[DB] Target: ${dbConfig.database || expectedDatabase} on ${targetHost} as ${dbConfig.user || 'env'}`);
  console.log(`[DB] Expected target: ${expectedDatabase} (strict: ${strictTargetCheck})`);

  // Safety: in dedicated production server instances (e.g. PM2 on VPS), refuse to connect without a password.
  // In containerized cloud run deployments where database env vars might not be mounted at startup,
  // warn instead of exiting so TCP readiness probes and static assets continue to function.
  if (isProd && !dbConfig.password && !dbConfig.connectionString) {
    console.warn('[DB] WARNING: No database password configured in environment. Database queries will fail until configured.');
    if (process.env.STRICT_DB_PASSWORD_EXIT === 'true') {
      setTimeout(() => process.exit(1), 50);
    }
  }
  const pool = new Pool(dbConfig);
  pool.expectedDatabase = expectedDatabase;

  pool.on('error', (err) => {
    console.error('Unexpected error on idle client', err);
  });

  pool.on('connect', (client) => {
    client.query("SET timezone TO 'Asia/Dhaka'").catch(err => {
      console.error('Error setting DB timezone:', err);
    });
  });

  async function verifyTargetDatabase() {
    const attempts = Math.max(1, Number(process.env.DB_VERIFY_RETRIES || 3));
    try {
      let lastError = null;
      let currentDb = '';
      for (let i = 1; i <= attempts; i++) {
        try {
          const result = await pool.query('SELECT current_database() AS current_db');
          currentDb = result.rows[0]?.current_db || '';
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          const backoffMs = 250 * i;
          console.warn(`[DB] verify attempt ${i}/${attempts} failed: ${error.message}`);
          await new Promise((resolve) => setTimeout(resolve, backoffMs));
        }
      }

      if (lastError) {
        const message = `[DB] Failed to verify active database after ${attempts} attempts: ${lastError.message}`;
        if (strictTargetConnectivityExit) {
          console.error(message);
          setTimeout(() => process.exit(1), 50);
          return;
        }
        console.warn(message);
        return;
      }

      const mismatch = currentDb !== expectedDatabase;
      if (!mismatch) {
        console.log(`[DB] Active database verified: ${currentDb}`);
        return;
      }
      const message = `[DB] Active database mismatch. current=${currentDb} expected=${expectedDatabase}`;
      if (strictTargetCheck) {
        console.error(message);
        setTimeout(() => process.exit(1), 50);
        return;
      }
      console.warn(message);
    } catch (error) {
      const message = `[DB] Failed to verify active database: ${error.message}`;
      if (strictTargetConnectivityExit) {
        console.error(message);
        setTimeout(() => process.exit(1), 50);
        return;
      }
      console.warn(message);
    }
  }

  // Skip DB connectivity check in test environments — tests mock or supply their own pool.
  if (process.env.NODE_ENV !== 'test') {
    verifyTargetDatabase();
  }

  if (keepAlivePingIntervalMs > 0) {
    const timer = setInterval(async () => {
      try {
        await pool.query('SELECT 1');
      } catch (err) {
        console.warn(`[DB] keepalive ping failed: ${err.message}`);
      }
    }, keepAlivePingIntervalMs);
    if (typeof timer.unref === 'function') timer.unref();
  }

  module.exports = pool;
}
