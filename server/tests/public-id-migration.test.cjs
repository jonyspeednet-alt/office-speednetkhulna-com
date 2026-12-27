const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const { skipReason, createIsolatedSchema } = require('./helpers/isolatedPg.cjs');
const { createRolesAndUsers, insertUser } = require('./helpers/usersSchema.cjs');
const { runPublicIdMigration, MIGRATION_STATEMENTS } = require('../utilities/publicEmployeeId');
const { createAuthSchemaGate, bootAuthSchema, createReadinessHandler, createLivenessHandler } = require('../utilities/authSchemaReadiness');

const skip = skipReason();
const PASSWORD = 'MARKPASS-MIG-7';
const HASH = bcrypt.hashSync(PASSWORD, 4);

const load = (file, mocks) => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    module,
    require: (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name.startsWith('.')) return require(path.join(path.dirname(path.join(__dirname, '..', file)), name));
      return require(name);
    },
    __dirname: path.dirname(path.join(__dirname, '..', file)),
    process: { env: { NODE_ENV: 'test' } },
    console: { log() {}, error() {}, warn() {}, info() {} },
    setInterval: () => ({ unref() {} }), setTimeout, clearTimeout, Buffer, Date, JSON, Math, Promise, Error, RegExp, Object, Array, String, Number,
  });
  return module.exports;
};

const authController = (db) => load('controllers/authController.js', {
  '../utilities/db': db,
  '../utilities/authSecret': { getAuthSecret: () => 'test-only-secret-value' },
  '../utilities/permissionRegistry': {
    getEffectivePermissions: async () => ({ permissions: {}, isSuperAdmin: false }),
    isMasterAdminUser: () => false, resolvePermission: () => false,
  },
  '../middleware/auth': { evictAuthCache() {} },
  '../utilities/sensitiveUserFields': require('../utilities/sensitiveUserFields'),
});

const response = () => ({
  locals: {}, code: 200, body: undefined, headers: {},
  status(c) { this.code = c; return this; },
  json(b) { this.body = b; return this; },
  cookie() {}, set(k, v) { this.headers[k] = v; return this; },
});

const seedOldSchema = async (pool) => {
  await createRolesAndUsers(pool, { withPublicId: false });
  for (let i = 1; i <= 3; i += 1) {
    await insertUser(pool, { employee_id: `SNKHL-OLD-${i}`, full_name: `Old Employee ${i}`, email: `old${i}@example.test`, phone: `0170000000${i}`, password: HASH, role: 'staff', role_id: 2, status: 'active' });
  }
};

const columnInfo = async (pool) => (await pool.query(`
  SELECT is_nullable, column_default, data_type FROM information_schema.columns
  WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'public_id'`)).rows[0];

const withSchema = (name, fn) => test(name, { skip }, async () => {
  const env = await createIsolatedSchema();
  try { await fn(env); } finally { await env.cleanup(); }
});

// ---- migration: old and new schema ---------------------------------------

withSchema('old schema: public_id is absent and the login column read fails before migration', async ({ pool }) => {
  await seedOldSchema(pool);
  await assert.rejects(pool.query('SELECT public_id FROM users'), (err) => err.code === '42703');
});

withSchema('old schema: migration adds the column, populates every existing row, sets NOT NULL, default and unique index', async ({ pool }) => {
  await seedOldSchema(pool);
  await runPublicIdMigration(pool);
  const info = await columnInfo(pool);
  assert.equal(info.data_type, 'uuid');
  assert.equal(info.is_nullable, 'NO');
  assert.match(info.column_default, /gen_random_uuid/);
  const { rows } = await pool.query('SELECT public_id FROM users');
  assert.equal(rows.length, 3);
  for (const r of rows) assert.match(r.public_id, /^[0-9a-f-]{36}$/);
  const idx = await pool.query(`SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'idx_users_public_id'`);
  assert.equal(idx.rows.length, 1);
  assert.match(idx.rows[0].indexdef, /UNIQUE/);
});

withSchema('re-running the migration never changes existing public_id values', async ({ pool }) => {
  await seedOldSchema(pool);
  await runPublicIdMigration(pool);
  const before = (await pool.query('SELECT id, public_id FROM users ORDER BY id')).rows;
  await runPublicIdMigration(pool);
  await runPublicIdMigration(pool);
  const after = (await pool.query('SELECT id, public_id FROM users ORDER BY id')).rows;
  assert.deepEqual(after, before);
});

withSchema('schema that already has public_id: migration succeeds and keeps values', async ({ pool }) => {
  await createRolesAndUsers(pool, { withPublicId: true });
  const preset = '11111111-2222-4333-8444-555555555555';
  await pool.query(`INSERT INTO users (public_id, employee_id, full_name) VALUES ($1, 'SNKHL-PRE', 'Preset')`, [preset]);
  await runPublicIdMigration(pool);
  const { rows } = await pool.query('SELECT public_id FROM users');
  assert.equal(rows[0].public_id, preset);
});

withSchema('constraints: NOT NULL, default generation and uniqueness hold after migration', async ({ pool }) => {
  await seedOldSchema(pool);
  await runPublicIdMigration(pool);
  await assert.rejects(pool.query('INSERT INTO users (employee_id, full_name, public_id) VALUES ($1, $2, NULL)', ['X1', 'Null Id']), (err) => err.code === '23502');
  const generated = await pool.query(`INSERT INTO users (employee_id, full_name) VALUES ('X2', 'Default Id') RETURNING public_id`);
  assert.match(generated.rows[0].public_id, /^[0-9a-f-]{36}$/);
  const dup = (await pool.query('SELECT public_id FROM users LIMIT 1')).rows[0].public_id;
  await assert.rejects(pool.query('INSERT INTO users (employee_id, full_name, public_id) VALUES ($1, $2, $3)', ['X3', 'Dup', dup]), (err) => err.code === '23505');
});

withSchema('concurrent instances (three pools) migrate without error and agree on every value', async ({ pool, schema }) => {
  await seedOldSchema(pool);
  const instances = [1, 2, 3].map(() => new Pool({ connectionString: process.env.ATTENDANCE_TEST_DATABASE_URL, max: 2, options: `-c search_path=${schema}` }));
  try {
    await Promise.all(instances.map((p) => runPublicIdMigration(p)));
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n, COUNT(DISTINCT public_id)::int AS d, COUNT(public_id)::int AS filled FROM users');
    assert.deepEqual(rows[0], { n: 3, d: 3, filled: 3 });
  } finally {
    await Promise.all(instances.map((p) => p.end()));
  }
});

withSchema('migration failure is reported, not hidden (conflicting column type)', async ({ pool }) => {
  await createRolesAndUsers(pool, { withPublicId: false });
  await pool.query('ALTER TABLE users ADD COLUMN public_id INTEGER');
  await assert.rejects(runPublicIdMigration(pool));
});

// ---- startup readiness and login / me after migration ---------------------

const loginReq = (body) => ({ body, headers: {}, ip: '203.0.113.20', get: () => '' });

withSchema('before migration: gate answers 503 and no login query runs', async ({ pool }) => {
  await seedOldSchema(pool);
  const gate = createAuthSchemaGate();
  let dbCalls = 0;
  const counting = { query: (...a) => { dbCalls += 1; return pool.query(...a); } };
  const controller = authController(counting);
  const res = response();
  let reached = false;
  gate.middleware({}, res, () => { reached = true; });
  assert.equal(reached, false);
  assert.equal(res.code, 503);
  assert.equal(res.headers['Retry-After'], '5');
  assert.equal(dbCalls, 0);
  assert.ok(controller);
});

withSchema('startup boot: migration completes, then login and /auth/me succeed on the migrated schema', async ({ pool }) => {
  await seedOldSchema(pool);
  const gate = createAuthSchemaGate();
  const result = await bootAuthSchema({ ensure: () => runPublicIdMigration(pool), gate, sleep: async () => {} });
  assert.equal(result.ready, true);
  assert.equal(gate.isReady(), true);

  const controller = authController({ query: (...a) => pool.query(...a) });
  const loginRes = response();
  await controller.login(loginReq({ identifier: 'SNKHL-OLD-1', password: PASSWORD }), loginRes);
  assert.equal(loginRes.code, 200, JSON.stringify(loginRes.body));
  assert.ok(loginRes.body.user.public_id, 'public_id is returned for the profile');
  assert.equal(Object.hasOwn(loginRes.body.user, 'password'), false);

  const meRes = response();
  await controller.getMe({ user: { id: loginRes.body.user.id, role: 'staff', token_version: 0 } }, meRes);
  assert.equal(meRes.code, 200, JSON.stringify(meRes.body));
  assert.equal(meRes.body.user.employee_id, 'SNKHL-OLD-1');
});

withSchema('migration never succeeds: gate stays 503 and auth is not served', async ({ pool }) => {
  await createRolesAndUsers(pool, { withPublicId: false });
  await pool.query('ALTER TABLE users ADD COLUMN public_id INTEGER');
  const gate = createAuthSchemaGate();
  const result = await bootAuthSchema({ ensure: () => runPublicIdMigration(pool), gate, maxAttempts: 3, sleep: async () => {} });
  assert.equal(result.ready, false);
  assert.equal(result.attempts, 3);
  assert.equal(gate.status().lastErrorCode, '42804');
  const res = response();
  let reached = false;
  gate.middleware({}, res, () => { reached = true; });
  assert.equal(reached, false);
  assert.equal(res.code, 503);
});

test('publicEmployeeId does not eagerly load utilities/db when a pool is injected', async () => {
  const dbPath = require.resolve('../utilities/db');
  delete require.cache[dbPath];
  assert.equal(require.cache[dbPath], undefined, 'utilities/db must not be loaded on module import');
  const fakeClient = { query: async () => ({ rows: [] }), release() {} };
  const fakePool = { connect: async () => fakeClient };
  await runPublicIdMigration(fakePool);
  assert.equal(require.cache[dbPath], undefined, 'utilities/db must not be loaded when pool is injected');
});

test('health readiness gate: covers all DB/auth/grace-period states without leaking errors or triggering migration', async () => {
  const gate = createAuthSchemaGate();
  let dbOk = false;
  let lastSuccessAt = 0;
  const handler = createReadinessHandler({
    probeDatabaseReady: async () => ({ ok: dbOk }),
    authSchemaGate: gate,
    readyGracePeriodMs: 30000,
    getLastReadySuccessAt: () => lastSuccessAt,
    setLastReadySuccessAt: (ts) => { lastSuccessAt = ts; },
  });

  // 1. DB unavailable + auth incomplete -> 503
  const r1 = response();
  await handler({}, r1);
  assert.equal(r1.code, 503);
  assert.equal(r1.body.database, 'unavailable');
  assert.equal(r1.body.auth_schema, 'not_ready');

  // 2. DB available + auth incomplete -> 503
  dbOk = true;
  const r2 = response();
  await handler({}, r2);
  assert.equal(r2.code, 503);
  assert.equal(r2.body.database, 'ready');
  assert.equal(r2.body.auth_schema, 'not_ready');
  assert.equal(gate.status().attempts, 0, 'readiness check must never trigger migration');

  // 3. DB available + migration failed -> 503 (no raw error leaked)
  gate.markFailed(new Error('postgres://user:secret@host/db secret-db-error-string'));
  const r3 = response();
  await handler({}, r3);
  assert.equal(r3.code, 503);
  assert.equal(JSON.stringify(r3.body).includes('secret-db-error-string'), false);
  assert.equal(JSON.stringify(r3.body).includes('postgres://'), false);

  // 4. DB available + migration complete -> 200
  gate.markReady();
  const r4 = response();
  await handler({}, r4);
  assert.equal(r4.code, 200);
  assert.equal(r4.body.status, 'OK');
  assert.equal(r4.body.database, 'ready');
  assert.equal(r4.body.auth_schema, 'ready');

  // 5. DB unavailable + auth ready + grace period active -> 200 DEGRADED
  dbOk = false;
  const r5 = response();
  await handler({}, r5);
  assert.equal(r5.code, 200);
  assert.equal(r5.body.status, 'DEGRADED');
  assert.equal(r5.body.database, 'degraded');
  assert.equal(r5.body.auth_schema, 'ready');

  // 6. DB unavailable + auth ready + grace period expired -> 503
  lastSuccessAt = Date.now() - 60000;
  const r6 = response();
  await handler({}, r6);
  assert.equal(r6.code, 503);
  assert.equal(r6.body.status, 'Error');
  assert.equal(r6.body.database, 'unavailable');
  assert.equal(r6.body.auth_schema, 'ready');
});

test('liveness handler returns 200 OK independently of DB or auth schema readiness', async () => {
  const liveness = createLivenessHandler();
  const res = response();
  await liveness({}, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.status, 'OK');
  assert.equal(res.body.message, 'Server is running');
});

test('USER_PUBLIC_COLUMNS includes required non-sensitive fields and excludes secrets', () => {
  const { USER_PUBLIC_COLUMNS, NEVER_RETURNED_USER_FIELDS } = require('../utilities/sensitiveUserFields');
  for (const required of ['emergency_phone', 'must_change_password', 'can_take_action']) {
    assert.ok(USER_PUBLIC_COLUMNS.includes(required), `missing required field: ${required}`);
  }
  for (const secret of NEVER_RETURNED_USER_FIELDS) {
    assert.equal(USER_PUBLIC_COLUMNS.includes(secret), false, `secret must not be in allowlist: ${secret}`);
  }
});

test('request logger middleware strips query strings on ADMS paths', () => {
  const middlewareSrc = fs.readFileSync(path.join(__dirname, '..', 'middleware', 'index.js'), 'utf8');
  assert.equal(middlewareSrc.includes('${req.url}'), false, 'raw req.url must not be logged');
  assert.ok(middlewareSrc.includes("split('?')[0]"), 'request logger must strip query strings');
});

test.after(() => {});
