const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const load = (file, mocks) => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    module, require: (name) => mocks[name], console: { error() {} },
  });
  return module.exports;
};
const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });

test('canonical revoke persists deny for inherited grants and invalidates only after commit', async () => {
  const events = [];
  const client = { query: async (sql, params) => {
    events.push({ sql, params });
    if (sql.startsWith('SELECT id FROM users')) return { rows: [{ id: 7 }] };
    if (sql.startsWith('SELECT id FROM permissions')) { assert.equal(params[0], 'p_reports'); return { rows: [{ id: 5 }] }; }
    return { rows: [] };
  }, release() { events.push({ sql: 'RELEASE' }); } };
  const controller = load('controllers/permissionController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': { resolvePermission: () => true, CANONICAL_TO_LEGACY: { 'reports.view': ['p_reports'] } },
    '../middleware/auth': { evictAuthCache: () => events.push({ sql: 'EVICT' }) },
  });
  const res = response(); await controller.updatePermission({ user: {}, body: { user_id: 7, column: 'reports.view', value: 0 } }, res);
  assert.equal(res.code, 200);
  assert.equal(events.find((event) => event.sql.startsWith('INSERT INTO user_permission_overrides')).params[2], 'deny');
  assert(events.findIndex((e) => e.sql === 'COMMIT') < events.findIndex((e) => e.sql === 'EVICT'));
});

test('failed normalized permission mutation rolls back without invalidating sessions', async () => {
  const events = [];
  const client = { query: async (sql) => {
    events.push(sql);
    if (sql.startsWith('SELECT')) return { rows: [{ id: 7 }] };
    if (sql.startsWith('INSERT INTO user_permission_overrides')) throw new Error('write failed');
    return { rows: [] };
  }, release() {} };
  const controller = load('controllers/permissionController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': { resolvePermission: () => true, CANONICAL_TO_LEGACY: {} },
    '../middleware/auth': { evictAuthCache: () => assert.fail('uncommitted invalidation') },
  });
  const res = response(); await controller.updatePermission({ user: {}, body: { user_id: 7, column: 'p_reports', value: 0 } }, res);
  assert.equal(res.code, 500); assert(events.includes('ROLLBACK')); assert(!events.includes('COMMIT'));
});

test('explicit denial removes legacy defaults from effective permissions', async () => {
  const registry = load('utilities/permissionRegistry.js', { './db': { query: async (sql) => ({
    rows: sql.includes('v_effective_user_permissions') ? [] : [{ legacy_key: 'p_apply_leave' }],
  }) } });
  const { permissions } = await registry.getEffectivePermissions({ id: 7, role: 'Staff' });
  assert.equal(registry.resolvePermission({ role: 'Staff', permissions }, 'leave.apply'), false);
  assert.equal(registry.resolvePermission({ role: 'Staff', permissions }, 'leave.my'), true);
});

test('non-all-access role managers cannot create, modify, delete, or assign all-access roles', async () => {
  const registry = load('utilities/permissionRegistry.js', { './db': { query: async () => ({ rows: [] }) } });
  const queries = [];
  const client = {
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.startsWith('SELECT id, permissions FROM roles')) return { rowCount: 1, rows: [{ id: 10, permissions: { all_access: true } }] };
      if (sql.includes('FROM role_permissions')) return { rowCount: 0, rows: [] };
      if (sql.startsWith('SELECT id FROM roles')) return { rowCount: 0, rows: [] };
      if (sql.startsWith('INSERT INTO roles')) return { rowCount: 1, rows: [{ id: 11, name: params[0], permissions: JSON.parse(params[1]) }] };
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const pool = {
    connect: async () => client,
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.startsWith('SELECT id, permissions FROM roles')) return { rowCount: 1, rows: [{ id: 10, permissions: { all_access: true } }] };
      if (sql.startsWith('SELECT id, employee_id, role, role_id FROM users')) {
        return params[0] === 99
          ? { rowCount: 1, rows: [{ id: 99, employee_id: 'SN-01', role: 'Super Admin', role_id: null }] }
          : { rowCount: 1, rows: [{ id: 20, employee_id: 'SN-20', role: 'Staff', role_id: 2 }] };
      }
      if (sql.startsWith('SELECT id, name, permissions FROM roles')) {
        return params[0] === 10
          ? { rowCount: 1, rows: [{ id: 10, name: 'Global Admin', permissions: { 'system.all_access': true } }] }
          : { rowCount: 1, rows: [{ id: 2, name: 'Staff', permissions: { 'leave.apply': true } }] };
      }
      if (sql.startsWith('UPDATE users SET role_id')) return { rowCount: 1, rows: [] };
      return { rowCount: 0, rows: [] };
    },
  };
  const controller = load('controllers/roleController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': registry,
    '../middleware/auth': { evictAuthCache() {} },
    '../utilities/profileHistory': { diffProfile: () => [], logProfileHistory() {} },
  });

  const delegated = { id: 5, role: 'HR', role_id: 3, permissions: { 'permissions.manage': true } };
  const superUser = { id: 1, employee_id: 'SN-01', role: 'Super Admin', permissions: { all_access: true } };

  // Create with all_access or system.all_access blocked for delegated manager
  for (const perms of [{ all_access: true }, { 'system.all_access': true }]) {
    const r = response();
    await controller.saveRole({ user: delegated, body: { name: 'EscRole', permissions: perms } }, r);
    assert.equal(r.code, 403);
  }

  // Updating or deleting an existing all-access role blocked for delegated manager
  const rUpd = response();
  await controller.saveRole({ user: delegated, body: { id: 10, name: 'Global Admin', permissions: { 'permissions.manage': true } } }, rUpd);
  assert.equal(rUpd.code, 403);

  const rDel = response();
  await controller.deleteRole({ user: delegated, params: { id: 10 } }, rDel);
  assert.equal(rDel.code, 403);

  // Assigning an all-access role OR modifying an all-access user blocked for delegated manager
  const rAssignEsc = response();
  await controller.assignRoleToUser({ user: delegated, body: { user_id: 20, role_id: 10 } }, rAssignEsc);
  assert.equal(rAssignEsc.code, 403);

  const rDemoteAdmin = response();
  await controller.assignRoleToUser({ user: delegated, body: { user_id: 99, role_id: 2 } }, rDemoteAdmin);
  assert.equal(rDemoteAdmin.code, 403);

  // All-access actor succeeds
  const rOkCreate = response();
  await controller.saveRole({ user: superUser, body: { name: 'Global Admin 2', permissions: { 'system.all_access': true } } }, rOkCreate);
  assert.equal(rOkCreate.code, 201);

  const rOkAssign = response();
  await controller.assignRoleToUser({ user: superUser, body: { user_id: 20, role_id: 10 } }, rOkAssign);
  assert.equal(rOkAssign.code, 200);
});

test('updatePermission supports reset mode and blocks non-all-access from toggling all_access', async () => {
  const events = [];
  const client = {
    query: async (sql, params) => {
      events.push({ sql, params });
      if (sql.startsWith('SELECT id FROM users')) return { rows: [{ id: 7 }] };
      if (sql.startsWith('SELECT id FROM permissions')) return { rows: [{ id: 12 }] };
      return { rows: [] };
    },
    release() {},
  };
  const controller = load('controllers/permissionController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': {
      resolvePermission: (_u, perm) => perm === 'permissions.manage',
      LEGACY_TO_CANONICAL: { p_reports: 'reports.view', all_access: 'system.all_access' },
      CANONICAL_TO_LEGACY: { 'reports.view': ['p_reports'], 'system.all_access': ['all_access'] },
    },
    '../middleware/auth': { evictAuthCache: () => events.push({ sql: 'EVICT' }) },
  });

  // Non-all-access cannot toggle all_access
  const rBlocked = response();
  await controller.updatePermission({ user: {}, body: { user_id: 7, column: 'all_access', value: 1 } }, rBlocked);
  assert.equal(rBlocked.code, 403);

  // Reset deletes user_permissions + user_permission_overrides
  const res = response();
  res.locals = {};
  await controller.updatePermission({ user: {}, body: { user_id: 7, column: 'reports.view', value: 'reset' } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.locals.auditAction, 'PERMISSION_OVERRIDE_RESET');
  assert(events.some((e) => e.sql.startsWith('DELETE FROM user_permission_overrides')));
});

test('getManagePermissionsData deduplicates canonical keys and surfaces deny overrideEffects', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('FROM sidebar_menus')) {
        return {
          rows: [
            { permission_column: 'reports.view', menu_name: 'Leave Report' },
            { permission_column: 'p_reports', menu_name: 'Audit Analytics' },
            { permission_column: 'p_reports', menu_name: 'Leave Report' },
          ],
        };
      }
      if (sql.includes('FROM roles')) {
        return { rows: [{ permissions: { p_reports: true, 'reports.view': true } }] };
      }
      if (sql.includes('SELECT DISTINCT permission_key')) {
        return { rows: [{ permission_key: 'p_apply_leave' }] };
      }
      if (sql.includes('FROM users')) {
        return { rows: [{ id: 5, employee_id: 'SN-05', full_name: 'Alice', role: 'Staff', role_id: 2, status: 'active' }] };
      }
      if (sql.includes('FROM user_permissions')) {
        return { rows: [{ user_id: 5, permission_key: 'p_apply_leave' }] };
      }
      if (sql.includes('FROM user_permission_overrides')) {
        return { rows: [{ user_id: 5, effect: 'deny', legacy_key: 'p_reports', code: 'reports.view' }] };
      }
      return { rows: [] };
    },
  };
  const controller = load('controllers/permissionController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': {
      resolvePermission: () => true,
      LEGACY_TO_CANONICAL: { p_reports: 'reports.view', p_apply_leave: 'leave.apply' },
      CANONICAL_TO_LEGACY: { 'reports.view': ['p_reports'], 'leave.apply': ['p_apply_leave'] },
    },
    '../middleware/auth': { evictAuthCache() {} },
  });

  const res = response();
  await controller.getManagePermissionsData({ user: { id: 1 } }, res);
  const reportCols = res.body.columns.filter((c) => c.permission_column === 'p_reports' || c.permission_column === 'reports.view');
  assert.equal(reportCols.length, 1);
  assert.equal(reportCols[0].permission_column, 'p_reports');
  assert.deepEqual(Array.from(reportCols[0].used_by_menus), ['Leave Report', 'Audit Analytics']);
  assert.equal(res.body.overrideEffects[5].p_reports, 'deny');
  assert.equal(res.body.overrideEffects[5].p_apply_leave, 'allow');
  assert.equal(res.body.actorHasAllAccess, true);
});

test('bulkAssignRole enforces all-access escalation guards and syncRolePermissions matches legacy or code', async () => {
  const roleCtrlSrc = fs.readFileSync(path.join(__dirname, '..', 'controllers', 'roleController.js'), 'utf8');
  assert.match(roleCtrlSrc, /p\.legacy_key = kv\.key OR p\.code = kv\.key/);

  const registry = load('utilities/permissionRegistry.js', { './db': { query: async () => ({ rows: [] }) } });
  const evicted = [];
  const client = {
    query: async (sql, params) => {
      if (sql.startsWith('SELECT id, name, permissions FROM roles')) {
        return params[0] === 10
          ? { rowCount: 1, rows: [{ id: 10, name: 'Global Admin', permissions: { all_access: true } }] }
          : { rowCount: 1, rows: [{ id: 2, name: 'Billing', permissions: { p_billing_logs: true } }] };
      }
      if (sql.startsWith('SELECT id, permissions FROM roles')) return { rowCount: 0, rows: [] };
      if (sql.includes('FROM users WHERE id = ANY')) {
        return {
          rowCount: 2,
          rows: [
            { id: 20, employee_id: 'SN-20', role: 'Staff', role_id: null },
            { id: 21, employee_id: 'SN-21', role: 'Staff', role_id: null },
          ],
        };
      }
      if (sql.includes('FROM role_permissions')) return { rowCount: 0, rows: [] };
      if (sql.startsWith('UPDATE users')) return { rowCount: 2, rows: [] };
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const controller = load('controllers/roleController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': registry,
    '../middleware/auth': { evictAuthCache: (id) => evicted.push(id) },
    '../utilities/profileHistory': { diffProfile: () => [], logProfileHistory() {} },
  });

  const delegated = { id: 5, role: 'HR', role_id: 3, permissions: { 'permissions.manage': true } };

  // Self bulk-reassign blocked
  const rSelf = response();
  await controller.bulkAssignRole({ user: delegated, body: { user_ids: [5, 20], role_id: 2 } }, rSelf);
  assert.equal(rSelf.code, 400);

  // Escalation to all-access role blocked for delegated manager
  const rEsc = response();
  await controller.bulkAssignRole({ user: delegated, body: { user_ids: [20, 21], role_id: 10 } }, rEsc);
  assert.equal(rEsc.code, 403);

  // Valid bulk assignment
  const rOk = response();
  rOk.locals = {};
  await controller.bulkAssignRole({ user: delegated, body: { user_ids: [20, 21], role_id: 2 } }, rOk);
  assert.equal(rOk.code, 200);
  assert.equal(rOk.body.updatedCount, 2);
  assert.equal(rOk.locals.auditAction, 'USER_ROLE_BULK_ASSIGNED');
  assert.deepEqual(evicted, [20, 21]);
});
