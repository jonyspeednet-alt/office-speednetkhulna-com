const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const load = (file, mocks) => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    module, require: (name) => Object.hasOwn(mocks, name) ? mocks[name] : require(name),
    __dirname: path.dirname(path.join(__dirname, '..', file)), process: { env: {} },
    console: { error() {} }, setInterval: () => ({ unref() {} }),
  });
  return module.exports;
};
const response = () => ({
  locals: {}, code: 200, headers: {},
  status(code) { this.code = code; return this; },
  setHeader(name, value) { this.headers[name] = value; },
  json(body) { this.body = body; return this; },
});

test('public employee IDs get a UUID default, existing-row backfill, and unique index', async () => {
  // Statement order on one dedicated client: advisory lock, the 5 idempotent
  // statements, unlock. Real-database behaviour is covered by public-id-migration.test.cjs.
  const queries = [];
  const client = { query: async (sql) => { queries.push(sql); return { rows: [] }; }, release() {} };
  const migration = load('utilities/publicEmployeeId.js', {
    './db': { connect: async () => client },
  });
  await Promise.all([migration.ensurePublicEmployeeIds(), migration.ensurePublicEmployeeIds()]);
  assert.equal(queries.length, 8, 'pre-check + lock + 5 statements + unlock, once per process');
  assert.match(queries[0], /information_schema\.columns/);
  assert.match(queries[1], /pg_advisory_lock/);
  assert.match(queries[2], /ADD COLUMN IF NOT EXISTS public_id UUID/);
  assert.match(queries[3], /SET DEFAULT gen_random_uuid\(\)/);
  assert.match(queries[4], /WHERE public_id IS NULL/);
  assert.match(queries[5], /SET NOT NULL/);
  assert.match(queries[6], /CREATE UNIQUE INDEX IF NOT EXISTS idx_users_public_id/);
  assert.match(queries[7], /pg_advisory_unlock/);
});

test('public employee profile resolves a stable UUID, not a mutable employee ID', async () => {
  const queries = [];
  const controller = load('controllers/publicController.js', {
    '../utilities/db': { query: async (sql, params) => {
      queries.push({ sql, params });
      return { rows: [{ public_id: 'a7fb5eb9-2cb1-4ca4-b2b7-7ad62830fc3a', employee_id: 'CURRENT-ID' }] };
    } },
    '../utilities/publicEmployeeId': { ensurePublicEmployeeIds: async () => {} },
  });
  const res = response();
  await controller.getPublicEmployeeProfileByPublicId(
    { params: { public_id: 'a7fb5eb9-2cb1-4ca4-b2b7-7ad62830fc3a' } },
    res
  );
  assert.equal(res.code, 200);
  assert.match(queries[0].sql, /FROM users WHERE public_id = \$1/);
  assert.equal(Array.from(queries[0].params)[0], 'a7fb5eb9-2cb1-4ca4-b2b7-7ad62830fc3a');
  assert.equal(res.body.employee_id, 'CURRENT-ID');
});

test('profile leave history is limited to the employee, assigned approvers, and Super Admin', async () => {
  const cases = [
    { viewer: 'directory viewer', allowed: false },
    { viewer: 'unassigned leave manager', manage: true, primaryId: 9, finalId: 10, allowed: false },
    { viewer: 'primary approver', primaryId: 7, allowed: true },
    { viewer: 'final approver', finalId: 7, allowed: true },
    { viewer: 'employee', own: true, allowed: true },
    { viewer: 'Super Admin', superAdmin: true, allowed: true },
  ];
  for (const { viewer, allowed, own, manage, primaryId, finalId, superAdmin } of cases) {
    let historyQueries = 0;
    const controller = load('controllers/profileController.js', {
      '../utilities/db': { query: async (sql) => {
        if (sql.includes('FROM leave_requests')) {
          historyQueries += 1;
          return { rows: [{ id: 3, reason: 'private medical reason', status: 'Pending' }] };
        }
        return { rows: [{ id: own ? 7 : 8, full_name: 'Target', leave_approver_id: primaryId, final_leave_approver_id: finalId, nid_number: 'private-nid', nid_pic: 'private-scan', present_address: 'private-address' }] };
      } },
      '../utilities/permissionRegistry': { isSuperAdmin: () => Boolean(superAdmin), resolvePermission: (_, permission) => permission === 'employees.view' || (permission === 'leave.manage' && manage) },
      '../utilities/publicEmployeeId': { ensurePublicEmployeeIds: async () => {} },
    });
    const res = response(); await controller.getUserProfile({ user: { id: 7 }, params: { id: own ? '7' : '8' }, query: {} }, res);
    assert.equal(res.code, 200, viewer);
    assert.equal(historyQueries, allowed ? 1 : 0, viewer);
    assert.equal(res.body.leaves.length, allowed ? 1 : 0, viewer);
    if (!own) { assert.equal(res.body.user.nid_number, null); assert.equal(res.body.user.nid_pic, null); }
  }
});

const employee = (targetPrivileged, actorPrivileged, events, concurrentReset = false) => load('controllers/employeeController.js', {
  '../utilities/db': { query: async (sql, params) => {
    events.push(sql);
    if (sql.startsWith('SELECT id, employee_id') || sql.startsWith('SELECT id, full_name')) {
      return { rows: [{ id: 8, employee_id: 'E8', full_name: 'Target', role: 'Staff', status: 'Active', password: '$2b$test', token_version: 0 }] };
    }
    if (concurrentReset && sql.startsWith('UPDATE')) {
      assert.match(sql, /AND COALESCE\(token_version, 0\) = \$\d+$/);
      assert.equal(params.at(-1), 0);
      return { rows: [], rowCount: 0 };
    }
    return { rows: [], rowCount: 1 };
  } },
  bcrypt: { hash: async () => '$2b$replacement' },
  '../utilities/permissionRegistry': {
    resolvePermission: (_, permission) => permission === 'system.all_access' ? actorPrivileged : true,
    isTruthyPermission: (value) => value === true || value === 1 || value === '1',
    getEffectivePermissions: async () => ({ permissions: { all_access: targetPrivileged }, isSuperAdmin: false }),
  },
  '../middleware/auth': { evictAuthCache() {} },
});

test('employee directory orders active employees before inactive across both list modes', async () => {
  const queries = [];
  const controller = load('controllers/employeeController.js', {
    '../utilities/db': { query: async (sql) => {
      queries.push(sql);
      if (sql.startsWith('SELECT COUNT(*)')) return { rows: [{ total: 1 }] };
      return { rows: [] };
    } },
    '../utilities/permissionRegistry': {
      resolvePermission: () => false,
      isTruthyPermission: Boolean,
      getEffectivePermissions: async () => ({ permissions: {} }),
    },
    '../utilities/publicEmployeeId': { ensurePublicEmployeeIds: async () => {} },
  });
  const legacyResponse = response();
  await controller.getEmployees({ user: { id: 7 }, query: {} }, legacyResponse);
  const paginatedResponse = response();
  await controller.getEmployees({ user: { id: 7 }, query: { page: '1', limit: '50' } }, paginatedResponse);

  const dataQueries = queries.filter((sql) => sql.startsWith('SELECT id, public_id, employee_id'));
  assert.equal(dataQueries.length, 2);
  for (const sql of dataQueries) {
    assert.match(sql, /ORDER BY CASE WHEN LOWER\(TRIM\(COALESCE\(status, ''\)\)\) = 'active' THEN 0 ELSE 1 END, id DESC/);
  }
  assert.equal(legacyResponse.code, 200);
  assert.equal(paginatedResponse.code, 200);
});

test('delegated users managers cannot take over or demote all-access accounts', async () => {
  for (const body of [{ password: 'replacement-password' }, { status: 'Inactive' }, { employee_id: 'changed-id' }]) {
    const events = []; const res = response();
    await employee(true, false, events).updateEmployee({ user: { id: 7 }, params: { id: '8' }, body }, res);
    assert.equal(res.code, 403); assert.equal(events.some((sql) => sql.startsWith('UPDATE')), false);
  }
  const events = []; const res = response();
  await employee(true, false, events).toggleEmployeeStatus({ user: { id: 7 }, params: { id: '8' } }, res);
  assert.equal(res.code, 403); assert.equal(events.some((sql) => sql.startsWith('UPDATE')), false);
});

test('ordinary resets and all-access administrators remain authorized', async () => {
  for (const [targetPrivileged, actorPrivileged] of [[false, false], [true, true]]) {
    const events = []; const res = response();
    await employee(targetPrivileged, actorPrivileged, events).updateEmployee({ user: { id: 7 }, params: { id: '8' }, body: { password: 'replacement-password' } }, res);
    assert.equal(res.code, 200); assert.equal(events.some((sql) => sql.startsWith('UPDATE')), true);
  }
});

test('concurrent security changes prevent restoring stale employee snapshots', async () => {
  const events = []; const res = response();
  await employee(false, false, events, true).updateEmployee({ user: { id: 7 }, params: { id: '8' }, body: { password: 'replacement-password' } }, res);
  assert.equal(res.code, 409); assert.equal(res.locals.auditAction, undefined);
  const toggle = response();
  await employee(false, false, [], true).toggleEmployeeStatus({ user: { id: 7 }, params: { id: '8' } }, toggle);
  assert.equal(toggle.code, 409);
});
