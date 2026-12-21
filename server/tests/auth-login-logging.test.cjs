const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcryptjs');

// Strict loader: local modules must be mocked; third-party packages are real.
const load = (file, mocks, logs) => {
  const module = { exports: {} };
  const sink = (...args) => logs.push(args.map((a) => (a instanceof Error ? `${a.name} ${a.message}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    module,
    require: (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name.startsWith('.')) throw new Error(`Unexpected dependency ${name}`);
      return require(name);
    },
    __dirname: path.dirname(path.join(__dirname, '..', file)),
    process: { env: { NODE_ENV: 'test' } },
    console: { log: sink, error: sink, warn: sink, info: sink },
    setInterval: () => ({ unref() {} }),
    Buffer, Date, JSON, Math, Promise,
  });
  return module.exports;
};

// Fake markers: must never appear in any logger call.
const MARK_PIN = 'MARKPIN-TEST-101';
const MARK_CARD = 'MARKCARD-TEST-202';
const MARK_NAME = 'MARKNAME-TEST-303';
const PASSWORD = 'MARKPASS-TEST-909';
const IDENTIFIER = 'SNKHL-LOGIN-42';
const HASH = bcrypt.hashSync(PASSWORD, 4);

const userRow = {
  id: 42, employee_id: IDENTIFIER, full_name: MARK_NAME, email: 'u@example.test', phone: '01700000042',
  role: 'staff', role_id: null, role_name: null, status: 'active', password: HASH, token_version: 5,
  biometric_pin: MARK_PIN, nid_number: MARK_CARD,
};

const build = ({ rows = [userRow], queries = [] } = {}) => {
  const logs = [];
  const controller = load('controllers/authController.js', {
    '../utilities/db': {
      query: async (sql, params) => {
        queries.push({ sql, params });
        if (/FROM users/i.test(sql) && /LOWER\(TRIM/.test(sql)) return { rows };
        return { rows: [], rowCount: 1 };
      },
    },
    '../utilities/authSecret': { getAuthSecret: () => 'test-only-secret-value' },
    '../utilities/permissionRegistry': {
      getEffectivePermissions: async () => ({ permissions: { 'leave.manage': true }, isSuperAdmin: false }),
      isMasterAdminUser: () => false,
      resolvePermission: () => false,
    },
    '../middleware/auth': { evictAuthCache() {} },
    '../utilities/sensitiveUserFields': require('../utilities/sensitiveUserFields'),
  }, logs);
  return { controller, logs, queries };
};

const response = () => ({
  locals: {}, code: 200, body: undefined, cookies: [],
  status(c) { this.code = c; return this; },
  json(b) { this.body = b; return this; },
  cookie(name, value) { this.cookies.push(name); },
});

const req = (body) => ({ body, headers: {}, ip: '203.0.113.9', get: () => '' });
const assertNoMarkers = (logs) => {
  const joined = logs.join('\n');
  for (const m of [MARK_PIN, MARK_CARD, MARK_NAME, PASSWORD]) {
    assert.equal(joined.includes(m), false, `log leaked ${m}`);
  }
  assert.equal(joined.includes(IDENTIFIER), false, 'raw identifier must not be logged');
  assert.equal(/Request Body/i.test(joined), false, 'request body must not be logged');
};

test('successful login: 200, cookie set, no marker or raw identifier in any log', async () => {
  const { controller, logs } = build();
  const res = response();
  await controller.login(req({ identifier: IDENTIFIER, password: PASSWORD, name: MARK_NAME, card: MARK_CARD, pin: MARK_PIN }), res);
  assert.equal(res.code, 200);
  assert.deepEqual(res.cookies, ['token']);
  assertNoMarkers(logs);
});

test('failed password: 401 with the same generic message, no sensitive logs', async () => {
  const { controller, logs } = build();
  const res = response();
  await controller.login(req({ identifier: IDENTIFIER, password: 'WRONG-' + MARK_CARD, name: MARK_NAME }), res);
  assert.equal(res.code, 401);
  assert.equal(res.body.message, 'Invalid login credentials');
  assertNoMarkers(logs);
});

test('unknown user: 401 generic message, identifier not logged', async () => {
  const { controller, logs } = build({ rows: [] });
  const res = response();
  await controller.login(req({ identifier: IDENTIFIER, password: PASSWORD }), res);
  assert.equal(res.code, 401);
  assert.equal(res.body.message, 'Invalid login credentials');
  assertNoMarkers(logs);
});

test('deactivated account: 401, identifier not logged', async () => {
  const { controller, logs } = build({ rows: [{ ...userRow, status: 'inactive' }] });
  const res = response();
  await controller.login(req({ identifier: IDENTIFIER, password: PASSWORD }), res);
  assert.equal(res.code, 401);
  assertNoMarkers(logs);
});

test('database error: 500 generic body and no SQL parameters in logs', async () => {
  const logs = [];
  const controller = load('controllers/authController.js', {
    '../utilities/db': {
      query: async () => { const e = new Error(`duplicate key ${MARK_PIN}`); e.code = '23505'; throw e; },
    },
    '../utilities/authSecret': { getAuthSecret: () => 'x' },
    '../utilities/permissionRegistry': { getEffectivePermissions: async () => ({}), isMasterAdminUser: () => false, resolvePermission: () => false },
    '../middleware/auth': { evictAuthCache() {} },
    '../utilities/sensitiveUserFields': require('../utilities/sensitiveUserFields'),
  }, logs);
  const res = response();
  await controller.login(req({ identifier: IDENTIFIER, password: PASSWORD }), res);
  assert.equal(res.code, 500);
  assert.equal(res.body.message, 'Server Error. Please try again later.');
  assertNoMarkers(logs);
});

test('audit outcome is still recorded for success and failure', async () => {
  const { controller } = build();
  const ok = response();
  await controller.login(req({ identifier: IDENTIFIER, password: PASSWORD }), ok);
  assert.equal(ok.locals.auditAction, 'LOGIN_SUCCESS');
  const bad = response();
  await controller.login(req({ identifier: IDENTIFIER, password: 'nope' }), bad);
  assert.equal(bad.locals.auditAction, 'LOGIN_FAILED_INVALID_PASSWORD');
});

test('login query uses an explicit allowlist, never SELECT *, and selects no biometric PIN', async () => {
  const { controller, queries } = build();
  await controller.login(req({ identifier: IDENTIFIER, password: PASSWORD }), response());
  const q = queries.find((x) => /LOWER\(TRIM/.test(x.sql));
  assert.ok(q, 'login lookup query must run');
  assert.doesNotMatch(q.sql, /SELECT\s+\*/i);
  assert.doesNotMatch(q.sql, /biometric_pin/);
  assert.match(q.sql, /\bpassword\b/);
  assert.match(q.sql, /\btoken_version\b/);
});

test('login response has no password, token_version or PIN, and keeps profile + permissions', async () => {
  const { controller } = build();
  const res = response();
  await controller.login(req({ identifier: IDENTIFIER, password: PASSWORD }), res);
  const text = JSON.stringify(res.body);
  for (const m of [HASH, PASSWORD, MARK_PIN]) assert.equal(text.includes(m), false);
  assert.equal(Object.hasOwn(res.body.user, 'password'), false);
  assert.equal(Object.hasOwn(res.body.user, 'token_version'), false);
  assert.equal(res.body.user.full_name, MARK_NAME);
  assert.ok(res.body.user.permissions || res.body.user['leave.manage'] !== undefined, 'permission payload must be present');
});
