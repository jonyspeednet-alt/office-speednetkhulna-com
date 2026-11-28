const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const load = (file, mocks) => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    module,
    require: (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name.startsWith('.')) throw new Error(`Unexpected dependency ${name}`);
      return require(name); // third-party packages are real, local modules must be mocked
    },
    __dirname: path.dirname(path.join(__dirname, '..', file)),
    process: { env: {} },
    console: { log() {}, error() {}, warn() {} },
    setInterval: () => ({ unref() {} }),
  });
  return module.exports;
};

const PIN = 'PIN-SECRET-4242';
const row = {
  id: 7, employee_id: 'SNKHL-A2B3', full_name: 'Test Employee', email: 'a@b.c', phone: '01700000000',
  role: 'staff', role_id: null, role_name: null, status: 'active', password: '$2b$10$hash',
  token_version: 3, biometric_pin: PIN, nid_number: null,
};
const authMocks = (captured) => ({
  '../utilities/db': {
    query: async (sql) => { captured.push(sql); return { rows: [row] }; },
  },
  '../utilities/authSecret': { getAuthSecret: () => 'test-only-secret' },
  '../utilities/permissionRegistry': {
    getEffectivePermissions: async () => ({ permissions: {}, isSuperAdmin: false }),
    isMasterAdminUser: () => false, resolvePermission: () => false,
  },
  '../middleware/auth': { evictAuthCache() {} },
  '../utilities/sensitiveUserFields': require('../utilities/sensitiveUserFields'),
});

test('auth query text never uses SELECT * or SELECT u.*', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'controllers/authController.js'), 'utf8');
  assert.equal(/SELECT\s+\*/i.test(src), false, 'authController must not use SELECT *');
  assert.equal(/SELECT\s+u\.\*/i.test(src), false, 'authController must not use SELECT u.*');
});

test('/auth/me issues an explicit column list that includes required profile fields and excludes secrets', async () => {
  const sqls = [];
  const controller = load('controllers/authController.js', authMocks(sqls));
  const res = { locals: {}, status() { return this; }, json(b) { this.body = b; return this; } };
  await controller.getMe({ user: { id: 7, role: 'staff', token_version: 3 } }, res);
  const body = res.body.user;
  const sql = sqls.find((s) => /FROM users WHERE id/.test(s));
  assert.ok(sql, 'getMe must query users by id');
  for (const col of ['id', 'employee_id', 'full_name', 'role_id', 'role_name', 'status', 'profile_pic']) {
    assert.match(sql, new RegExp(`\\b${col}\\b`), `getMe projection must include ${col}`);
  }
  assert.doesNotMatch(sql, /\bbiometric_pin\b/);
  assert.doesNotMatch(sql, /\bpassword\b/);
  assert.doesNotMatch(sql, /\btoken_version\b/);
  assert.equal(JSON.stringify(res.body).includes(PIN), false);
  assert.equal(Object.hasOwn(body, 'password'), false);
  assert.equal(Object.hasOwn(body, 'token_version'), false);
  assert.equal(body.full_name, 'Test Employee', 'required field must still be returned');
});

test('login query selects password and token_version for server-side use only, with no PIN', () => {
  const { LOGIN_INTERNAL_COLUMNS, USER_PUBLIC_COLUMNS } = require('../utilities/sensitiveUserFields');
  assert.deepEqual([...LOGIN_INTERNAL_COLUMNS], ['password', 'token_version']);
  assert.equal(USER_PUBLIC_COLUMNS.includes('biometric_pin'), false);
  assert.equal(USER_PUBLIC_COLUMNS.includes('password'), false);
  assert.equal(USER_PUBLIC_COLUMNS.includes('token_version'), false);
});
