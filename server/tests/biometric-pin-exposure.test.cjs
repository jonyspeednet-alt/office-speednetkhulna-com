const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const load = (file, mocks) => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    module, Buffer, require: (name) => Object.hasOwn(mocks, name) ? mocks[name] : require(name),
    __dirname: path.dirname(path.join(__dirname, '..', file)), process: { env: {} },
    console: { error() {}, log() {}, warn() {} }, setInterval: () => ({ unref() {} }),
  });
  return module.exports;
};
const response = () => ({
  locals: {}, code: 200, headers: {},
  status(code) { this.code = code; return this; },
  setHeader(name, value) { this.headers[name] = value; },
  json(body) { this.body = body; return this; },
});

const PIN = 'PIN-SECRET-4242';
const userRow = (overrides = {}) => ({
  id: 7, employee_id: 'SNKHL-A2B3', full_name: 'Test Employee', role: 'staff', role_id: null,
  role_name: null, status: 'active', biometric_pin: PIN, password: '$2b$hash', token_version: 3,
  nid_number: null, present_address: null, permanent_address: null, ...overrides,
});
const assertNoSensitiveKeys = (obj, label) => {
  for (const key of ['biometric_pin', 'password', 'token_version']) {
    assert.equal(Object.hasOwn(obj, key), false, `${label} must not contain ${key} (absent, not null)`);
  }
  assert.equal(JSON.stringify(obj).includes(PIN), false, `${label} must not contain the PIN value`);
};

// ---- shared serializer ---------------------------------------------------

test('stripSensitiveUserFields removes PIN, password and token_version without mutating the input', () => {
  const { stripSensitiveUserFields } = require('../utilities/sensitiveUserFields');
  const input = userRow();
  const out = stripSensitiveUserFields(input);
  assertNoSensitiveKeys(out, 'serialized user');
  assert.equal(out.full_name, 'Test Employee');
  assert.equal(input.biometric_pin, PIN, 'input row must not be mutated');
});

// ---- authentication responses ---------------------------------------------

test('GET /auth/me response never contains biometric PIN, for self or any role', async () => {
  const controller = load('controllers/authController.js', {
    '../utilities/db': { query: async () => ({ rows: [userRow({ role_name: 'Admin' })] }) },
    '../utilities/authSecret': { getAuthSecret: () => 'test-only-secret' },
    '../utilities/permissionRegistry': {
      getEffectivePermissions: async () => ({ permissions: { 'leave.manage': true }, isSuperAdmin: false }),
      isMasterAdminUser: () => false, resolvePermission: () => false,
    },
    '../middleware/auth': { evictAuthCache() {} },
  });
  const res = response();
  await controller.getMe({ user: { id: 7, role: 'Admin' } }, res);
  assert.equal(res.code, 200);
  assertNoSensitiveKeys(res.body.user, '/auth/me user');
  assert.equal(res.body.user.employee_id, 'SNKHL-A2B3');
});

// ---- employee directory / detail ------------------------------------------

const employeeDeps = (rowsFor) => ({
  '../utilities/db': { query: async (sql, params) => rowsFor(sql, params) },
  '../utilities/permissionRegistry': {
    resolvePermission: (_, permission) => permission === 'users.manage',
    isTruthyPermission: Boolean,
    getEffectivePermissions: async () => ({ permissions: {} }),
  },
  '../utilities/publicEmployeeId': { ensurePublicEmployeeIds: async () => {} },
});

test('employee detail response has no biometric PIN for self, manager or non-manager viewers', async () => {
  for (const [viewerId, manage] of [[7, false], [9, true], [9, false]]) {
    const controller = load('controllers/employeeController.js', {
      ...employeeDeps((sql) => (/FROM users/.test(sql) ? { rows: [userRow({ id: 7 })] } : { rows: [] })),
      '../utilities/permissionRegistry': {
        resolvePermission: (_, permission) => manage && (permission === 'users.manage' || permission === 'users.edit.any'),
        isTruthyPermission: Boolean,
        getEffectivePermissions: async () => ({ permissions: {} }),
      },
    });
    const res = response();
    await controller.getEmployeeById({ params: { id: '7' }, user: { id: viewerId, role: 'staff' } }, res);
    if (viewerId === 7 || manage) {
      assert.equal(res.code, 200, `viewer ${viewerId} should reach the detail`);
      assertNoSensitiveKeys(res.body, `employee detail (viewer ${viewerId})`);
    } else {
      assert.equal(res.code, 403);
    }
  }
});

test('employee list queries never select biometric_pin and never return it, even if the DB row carries it', async () => {
  const seen = [];
  const controller = load('controllers/employeeController.js', employeeDeps((sql) => {
    seen.push(sql);
    if (/COUNT\(\*\)/.test(sql)) return { rows: [{ total: 1 }] };
    if (/FROM users/.test(sql)) return { rows: [userRow({ id: 9 })] }; // other employee row
    return { rows: [] };
  }));
  const res = response();
  await controller.getEmployees({ user: { id: 9, role: 'staff' }, query: { page: '1', limit: '10' } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.rows.length, 1);
  assertNoSensitiveKeys(res.body.rows[0], 'employee list row');
  for (const sql of seen.filter((q) => /FROM users/.test(q))) {
    assert.equal(/biometric_pin/.test(sql), false, `employee list SQL must not project biometric_pin: ${sql.slice(0, 80)}`);
  }
});

// ---- profile ----------------------------------------------------------------

test('profile returns only a PIN status boolean for Super Admin', async () => {
  for (const [viewerId, manage, superAdmin] of [[7, false, false], [9, true, false], [9, false, false], [9, true, true]]) {
    const queries = [];
    const controller = load('controllers/profileController.js', {
      '../utilities/db': { query: async (sql) => {
        queries.push(sql);
        if (/FROM users WHERE id/.test(sql)) return { rows: [userRow({ id: 7, ...(superAdmin && { device_pin_set: true }) })] };
        return { rows: [] };
      } },
      '../utilities/permissionRegistry': {
        // directory viewers can see others' profiles (employees.view), but only managers are 'managers'
        isSuperAdmin: () => superAdmin,
        resolvePermission: (_, permission) => (permission === 'users.manage' && manage) || permission === 'employees.view',
      },
      '../utilities/publicEmployeeId': { ensurePublicEmployeeIds: async () => {} },
    });
    const res = response();
    await controller.getUserProfile({ user: { id: viewerId }, params: { id: '7' }, query: {} }, res);
    assert.equal(res.code, 200);
    assertNoSensitiveKeys(res.body.user, `profile (viewer ${viewerId}, manage=${manage})`);
    const userSql = queries.find((q) => /FROM users WHERE id/.test(q));
    assert.equal(res.body.user.device_pin_set, superAdmin ? true : undefined);
    assert.equal(/biometric_pin/.test(userSql), superAdmin);
    if (superAdmin) assert.match(userSql, /IS NOT NULL AS device_pin_set/);
  }
});

// ---- attendance -------------------------------------------------------------

test('attendance daily-summary and raw-log SELECT lists do not project biometric PIN', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'controllers/attendanceController.js'), 'utf8');
  assert.equal(/\bu\.biometric_pin\s*,/.test(source), false, 'daily summary must not select u.biometric_pin');
  assert.equal(/\bl\.biometric_pin\s*,/.test(source), false, 'raw logs must not select l.biometric_pin');
});

// ---- guard against reintroducing sensitive fields --------------------------

test('PIN references are confined to enrollment, privileged reveal, status and redaction', () => {
  // Allowed occurrences: internal device-sync matching, server-side enrollment
  // writes, the RBAC-safe PIN search filter, and the strip helper itself.
  const allowed = new Set([
    'controllers/biometricPushController.js',
    'controllers/employeeController.js',
    'controllers/attendanceController.js',
    'controllers/profileController.js',
    'utilities/auditLogger.js',
    'utilities/sensitiveUserFields.js',
    'utilities/biometricPinPolicy.js', // write-value policy only; builds no response
  ]);
  const root = path.join(__dirname, '..');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.name === 'node_modules' || e.name === 'tests') return [];
    return e.isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : [];
  });
  for (const file of walk(root)) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    const text = fs.readFileSync(file, 'utf8');
    if (/biometric_pin/.test(text)) {
      assert.ok(allowed.has(rel), `${rel} references biometric_pin outside the allowed server-side paths`);
    }
  }
});

test('PIN reveal requires Super Admin and redacts the response from audit storage', async () => {
  const registry = require('../utilities/permissionRegistry');
  let reads = 0;
  const controller = load('controllers/employeeController.js', {
    ...employeeDeps(async () => { reads++; return { rows: [{ biometric_pin: PIN }] }; }),
    '../utilities/permissionRegistry': registry,
  });
  for (const user of [{ role: 'Admin' }, { role_name: 'Super Admin', role_id: 8 }, { permissions: { 'users.manage': true } }]) {
    const res = response();
    await controller.revealBiometricPin({ user, params: { id: '7' } }, res);
    assert.equal(res.code, 403);
  }
  assert.equal(reads, 0);
  const res = response();
  await controller.revealBiometricPin({ user: { role: 'Super Admin' }, params: { id: '7' } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.body.biometric_pin, PIN);
  const audit = load('utilities/auditLogger.js', { './db': {} });
  assert.equal(audit.sanitizeValue(res.body).biometric_pin, '[REDACTED]');
});

// ---- ADMS debug logging -----------------------------------------------------

test('ADMS push controller writes no raw request data to disk or logs', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'controllers/biometricPushController.js'), 'utf8');
  assert.equal(/zkteco_debug/.test(source), false, 'debug file writer must be removed');
  assert.equal(/appendFileSync/.test(source), false);
  // No console call may interpolate PIN, name, card or the raw body.
  const logLines = source.split('\n').filter((l) => /console\.(log|error|warn)/.test(l));
  for (const line of logLines) {
    assert.equal(/\$\{(pin|name|card|rawBody|body)\}/.test(line), false, `log line leaks sensitive data: ${line.trim()}`);
  }
});

// PIN preservation on update is covered by execution in biometric-pin-update-policy.test.cjs
