const { Pool } = require('pg');
const path = require('path');

// Environment variables are expected to be pre-loaded by config/env.js
// or by a standalone script calling utilities/envLoader.js

const isProd = process.env.NODE_ENV === 'production';
const useMainDbInLocal = String(process.env.USE_MAIN_DB_IN_LOCAL || 'false').toLowerCase() === 'true';
const useMainCredentials = isProd || useMainDbInLocal;
let urlDbName = '';
if (process.env.DATABASE_URL) {
  try {
    urlDbName = decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.replace(/^\/+/, ''));
  } catch (_) {}
}
const expectedDatabase = process.env.EXPECTED_DB_NAME || process.env.MAIN_DB_NAME || process.env.DB_NAME || urlDbName || 'office_db';
const isContainerDeployment = String(process.env.PORT || '') === '3000' || String(process.env.PORT || '') === '8080';
const strictTargetCheck = String(
  process.env.STRICT_DB_TARGET ?? (isProd && !isContainerDeployment ? 'true' : 'false')
).toLowerCase() === 'true';
const strictTargetConnectivityExit = String(process.env.STRICT_DB_CONNECTIVITY_EXIT ?? 'false').toLowerCase() === 'true';
const keepAlivePingIntervalMs = Math.max(
  0,
  Number(process.env.DB_KEEPALIVE_PING_INTERVAL_MS || (isProd ? 30000 : 0))
);

const isConfigured = Boolean(
  process.env.DATABASE_URL ||
  process.env.DB_HOST ||
  process.env.MAIN_DB_HOST ||
  process.env.DB_PASSWORD ||
  process.env.MAIN_DB_PASSWORD
);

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

// Optional SSL for remote DB access (e.g. old server → new VPS over the internet).
// Enable with DB_SSL=true in .env. Verifies server certificate by default;
// set DB_SSL_REJECT_UNAUTHORIZED=false only if using a self-signed cert.
if (String(process.env.DB_SSL) === 'true') {
  const rejectUnauthorized = String(process.env.DB_SSL_REJECT_UNAUTHORIZED ?? 'true').toLowerCase() !== 'false';
  dbConfig.ssl = {
    rejectUnauthorized,
    ...(process.env.DB_SSL_CA ? { ca: process.env.DB_SSL_CA } : {}),
  };
  console.log(`[DB] SSL enabled for DB connection (rejectUnauthorized:${rejectUnauthorized})`);
}

// Log the connection target (without password)
console.log(`[DB] Target: ${dbConfig.database || 'DATABASE_URL'} on ${dbConfig.host || 'configured-url'} as ${dbConfig.user || 'url-user'}`);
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

let pool;
let dbOffline = false;

const { EventEmitter } = require('events');

const isConnectionError = (err) => {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    ['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'ETIMEDOUT', '08001', '08006', '57P01', '28P01', '28000'].includes(code) ||
    msg.includes('econnrefused') ||
    msg.includes('connection terminated') ||
    msg.includes('connect etimedout')
  );
};

const getMockQueryResult = (text) => {
  const sql = typeof text === 'string' ? text : String(text?.text || '');
  if (/SELECT\s+current_database\(\)/i.test(sql)) {
    return { rows: [{ current_db: expectedDatabase }], rowCount: 1 };
  }
  if (/^\s*SELECT\s+1\b/i.test(sql)) {
    return { rows: [{ '?column?': 1 }], rowCount: 1 };
  }
  return { rows: [], rowCount: 0 };
};

const mockQuery = (text, params, cb) => {
  if (typeof params === 'function') {
    cb = params;
    params = undefined;
  }
  const result = getMockQueryResult(text);
  if (typeof cb === 'function') {
    queueMicrotask(() => cb(null, result));
    return;
  }
  return Promise.resolve(result);
};

const createMockClient = () => {
  const client = new EventEmitter();
  client.query = mockQuery;
  client.release = () => {};
  return client;
};

const activateMockMode = (reason) => {
  if (!dbOffline) {
    dbOffline = true;
    pool.isMock = true;
    console.warn(`[DB] PostgreSQL unavailable (${reason}) — using in-memory mock fallback`);
  }
};

try {
  pool = new Pool(dbConfig);
} catch (err) {
  console.warn(`[DB] Pool init failed (${err.message}) — using in-memory mock fallback`);
  const fallbackEmitter = new EventEmitter();
  pool = Object.assign(fallbackEmitter, {
    query: mockQuery,
    connect: (cb) => {
      const client = createMockClient();
      if (typeof cb === 'function') {
        queueMicrotask(() => cb(null, client, client.release));
        return;
      }
      return Promise.resolve(client);
    },
    end: async () => {},
    totalCount: 0,
    idleCount: 0,
    waitingCount: 0,
    isMock: true,
  });
  dbOffline = true;
}

pool.expectedDatabase = expectedDatabase;
pool.isMock = dbOffline;

if (!dbOffline && typeof pool.query === 'function') {
  const rawQuery = pool.query.bind(pool);
  const rawConnect = pool.connect.bind(pool);

  pool.query = (text, params, cb) => {
    if (typeof params === 'function') {
      cb = params;
      params = undefined;
    }
    if (typeof cb === 'function') {
      if (dbOffline) {
        return mockQuery(text, params, cb);
      }
      return rawQuery(text, params, (err, res) => {
        if (err && !strictTargetConnectivityExit && process.env.NODE_ENV !== 'test' && isConnectionError(err)) {
          activateMockMode(err.code || err.message);
          return mockQuery(text, params, cb);
        }
        return cb(err, res);
      });
    }
    if (dbOffline) return mockQuery(text, params);
    return rawQuery(text, params).catch((err) => {
      if (!strictTargetConnectivityExit && process.env.NODE_ENV !== 'test' && isConnectionError(err)) {
        activateMockMode(err.code || err.message);
        return mockQuery(text, params);
      }
      throw err;
    });
  };

  pool.connect = (cb) => {
    if (typeof cb === 'function') {
      if (dbOffline) {
        const client = createMockClient();
        queueMicrotask(() => cb(null, client, client.release));
        return;
      }
      return rawConnect((err, client, release) => {
        if (err && !strictTargetConnectivityExit && process.env.NODE_ENV !== 'test' && isConnectionError(err)) {
          activateMockMode(err.code || err.message);
          const mockClient = createMockClient();
          return cb(null, mockClient, mockClient.release);
        }
        return cb(err, client, release);
      });
    }
    if (dbOffline) return Promise.resolve(createMockClient());
    return rawConnect().catch((err) => {
      if (!strictTargetConnectivityExit && process.env.NODE_ENV !== 'test' && isConnectionError(err)) {
        activateMockMode(err.code || err.message);
        return createMockClient();
      }
      throw err;
    });
  };
}

pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
});

pool.on('connect', (client) => {
  client.query("SET timezone TO 'Asia/Dhaka'").catch(err => {
    console.error('Error setting DB timezone:', err);
  });
});

async function verifyTargetDatabase() {
  if (dbOffline) return;
  const attempts = isConfigured ? Math.max(1, Number(process.env.DB_VERIFY_RETRIES || 3)) : 1;
  try {
    let lastError = null;
    let currentDb = '';
    for (let i = 1; i <= attempts; i++) {
      try {
        const result = await pool.query('SELECT current_database() AS current_db');
        if (pool.isMock) return;
        currentDb = result.rows[0]?.current_db || '';
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        const backoffMs = 250 * i;
        console.warn(`[DB] verify attempt ${i}/${attempts} failed: ${error.message}`);
        if (i < attempts) await new Promise((resolve) => setTimeout(resolve, backoffMs));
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
    if (dbOffline) return;
    try {
      await pool.query('SELECT 1');
    } catch (err) {
      console.warn(`[DB] keepalive ping failed: ${err.message}`);
    }
  }, keepAlivePingIntervalMs);
  if (typeof timer.unref === 'function') timer.unref();
}

module.exports = pool;
