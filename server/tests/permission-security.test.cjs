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
    if (sql.startsWith('SELECT id, employee_id, role, role_id FROM users')) return { rows: [{ id: 7 }] };
    if (sql.startsWith('SELECT id FROM permissions')) { assert.equal(params[0], 'p_reports'); return { rows: [{ id: 5 }] }; }
    return { rows: [] };
  }, release() { events.push({ sql: 'RELEASE' }); } };
  const controller = load('controllers/permissionController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': {
      resolvePermission: () => true,
      isSuperAdmin: () => false,
      isTruthyPermission: (v) => v === true || v === 1 || v === '1',
      CANONICAL_TO_LEGACY: { 'reports.view': ['p_reports'] },
    },
    '../middleware/auth': { evictAuthCache: () => events.push({ sql: 'EVICT' }) },
  });
  const res = response(); await controller.updatePermission({ user: { id: 1 }, body: { user_id: 7, column: 'reports.view', value: 0 } }, res);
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
    '../utilities/permissionRegistry': {
      resolvePermission: () => true,
      isSuperAdmin: () => false,
      isTruthyPermission: (v) => v === true || v === 1 || v === '1',
      CANONICAL_TO_LEGACY: {},
    },
    '../middleware/auth': { evictAuthCache: () => assert.fail('uncommitted invalidation') },
  });
  const res = response(); await controller.updatePermission({ user: { id: 1 }, body: { user_id: 7, column: 'p_reports', value: 0 } }, res);
  assert.equal(res.code, 500); assert(events.includes('ROLLBACK')); assert(!events.includes('COMMIT'));
});

test('explicit denial removes legacy defaults from effective permissions', async () => {
  const registry = load('utilities/permissionRegistry.js', { './db': { query: async (sql) => ({
    rows: sql.includes('v_effective_user_permissions') ? [] : [{ legacy_key: 'p_apply_leave', code: 'leave.apply' }],
  }) } });
  const { permissions } = await registry.getEffectivePermissions({ id: 7, role: 'Staff' });
  assert.equal(registry.resolvePermission({ role: 'Staff', permissions }, 'leave.apply'), false);
  assert.equal(registry.resolvePermission({ role: 'Staff', permissions }, 'leave.my'), true);
});

test('canonical code-only denial removes legacy default for legacy users', async () => {
  const registry = load('utilities/permissionRegistry.js', { './db': { query: async (sql) => ({
    rows: sql.includes('v_effective_user_permissions') ? [] : [{ legacy_key: null, code: 'leave.apply' }],
  }) } });
  const { permissions } = await registry.getEffectivePermissions({ id: 7, role: 'Staff' });
  assert.equal(registry.resolvePermission({ role: 'Staff', permissions }, 'leave.apply'), false);
  assert.equal(registry.resolvePermission({ role: 'Staff', permissions }, 'p_apply_leave'), false);
  assert.equal(registry.resolvePermission({ role: 'Staff', permissions }, 'leave.my'), true);
});

test('non-all-access role managers cannot create, modify, delete, or assign all-access roles', async () => {
  const registry = load('utilities/permissionRegistry.js', { './db': { query: async () => ({ rows: [] }) } });
  const queries = [];
  const client = {
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.startsWith('SELECT id, permissions FROM roles') || sql.startsWith('SELECT id, name, permissions FROM roles WHERE id = $1 FOR UPDATE')) {
        return { rowCount: 1, rows: [{ id: 10, name: 'Global Admin', permissions: { all_access: true } }] };
      }
      if (sql.includes('FROM role_permissions')) return { rowCount: 0, rows: [] };
      if (sql.startsWith('SELECT id FROM roles')) return { rowCount: 0, rows: [] };
      if (sql.startsWith('INSERT INTO roles')) return { rowCount: 1, rows: [{ id: 11, name: params[0], permissions: JSON.parse(params[1]) }] };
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
    release() {},
  };
  const pool = {
    connect: async () => client,
    query: async () => ({ rowCount: 0, rows: [] }),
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

  // Assigning an all-access role OR modifying an all-access user OR self-assign blocked for delegated manager
  const rAssignEsc = response();
  await controller.assignRoleToUser({ user: delegated, body: { user_id: 20, role_id: 10 } }, rAssignEsc);
  assert.equal(rAssignEsc.code, 403);

  const rDemoteAdmin = response();
  await controller.assignRoleToUser({ user: delegated, body: { user_id: 99, role_id: 2 } }, rDemoteAdmin);
  assert.equal(rDemoteAdmin.code, 403);

  const rSelfAssign = response();
  await controller.assignRoleToUser({ user: delegated, body: { user_id: 5, role_id: 2 } }, rSelfAssign);
  assert.equal(rSelfAssign.code, 400);

  // All-access actor succeeds
  const rOkCreate = response();
  await controller.saveRole({ user: superUser, body: { name: 'Global Admin 2', permissions: { 'system.all_access': true } } }, rOkCreate);
  assert.equal(rOkCreate.code, 201);

  const rOkAssign = response();
  await controller.assignRoleToUser({ user: superUser, body: { user_id: 20, role_id: 10 } }, rOkAssign);
  assert.equal(rOkAssign.code, 200);
});

test('updatePermission supports reset mode, blocks self-override, blocks all_access target for delegated manager', async () => {
  const events = [];
  const client = {
    query: async (sql, params) => {
      events.push({ sql, params });
      if (sql.startsWith('SELECT id, employee_id, role, role_id FROM users')) {
        return params[0] === 99
          ? { rows: [{ id: 99, employee_id: 'SN-01', role: 'Super Admin', role_id: null }] }
          : { rows: [{ id: 7, employee_id: 'SN-07', role: 'Staff', role_id: 2 }] };
      }
      if (sql.startsWith('SELECT id FROM permissions')) return { rows: [{ id: 12 }] };
      return { rows: [] };
    },
    release() {},
  };
  const registry = load('utilities/permissionRegistry.js', { './db': { query: async () => ({ rows: [] }) } });
  const controller = load('controllers/permissionController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': {
      ...registry,
      resolvePermission: (_u, perm) => perm === 'permissions.manage',
      LEGACY_TO_CANONICAL: { p_reports: 'reports.view', all_access: 'system.all_access' },
      CANONICAL_TO_LEGACY: { 'reports.view': ['p_reports'], 'system.all_access': ['all_access'] },
    },
    '../middleware/auth': { evictAuthCache: () => events.push({ sql: 'EVICT' }) },
  });

  // Self-override blocked
  const rSelf = response();
  await controller.updatePermission({ user: { id: 7 }, body: { user_id: 7, column: 'reports.view', value: 1 } }, rSelf);
  assert.equal(rSelf.code, 400);

  // Non-all-access cannot modify SN-01 / Super Admin target
  const rTargetAdmin = response();
  await controller.updatePermission({ user: { id: 5 }, body: { user_id: 99, column: 'reports.view', value: 0 } }, rTargetAdmin);
  assert.equal(rTargetAdmin.code, 403);

  // Non-all-access cannot toggle all_access
  const rBlocked = response();
  await controller.updatePermission({ user: { id: 5 }, body: { user_id: 7, column: 'all_access', value: 1 } }, rBlocked);
  assert.equal(rBlocked.code, 403);

  // Reset deletes user_permissions + user_permission_overrides
  const res = response();
  res.locals = {};
  await controller.updatePermission({ user: { id: 5 }, body: { user_id: 7, column: 'reports.view', value: 'reset' } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.locals.auditAction, 'PERMISSION_OVERRIDE_RESET');
  assert(events.some((e) => e.sql.startsWith('DELETE FROM user_permission_overrides')));
});

test('clearUserOverrides clears both override tables atomically and blocks self or admin targets', async () => {
  const events = [];
  const client = {
    query: async (sql, params) => {
      events.push({ sql, params });
      if (sql.startsWith('SELECT id, employee_id, role, role_id FROM users')) {
        return params[0] === 99
          ? { rows: [{ id: 99, employee_id: 'SN-01', role: 'Super Admin', role_id: null }] }
          : { rows: [{ id: 7, employee_id: 'SN-07', role: 'Staff', role_id: 2 }] };
      }
      if (sql.startsWith('DELETE FROM user_permissions')) return { rowCount: 2, rows: [] };
      if (sql.startsWith('DELETE FROM user_permission_overrides')) return { rowCount: 3, rows: [] };
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const registry = load('utilities/permissionRegistry.js', { './db': { query: async () => ({ rows: [] }) } });
  const controller = load('controllers/permissionController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': {
      ...registry,
      resolvePermission: (_u, perm) => perm === 'permissions.manage',
    },
    '../middleware/auth': { evictAuthCache: (id) => events.push({ sql: 'EVICT', id }) },
  });

  const rSelf = response();
  await controller.clearUserOverrides({ user: { id: 7 }, body: { user_id: 7 } }, rSelf);
  assert.equal(rSelf.code, 400);

  const rAdmin = response();
  await controller.clearUserOverrides({ user: { id: 5 }, body: { user_id: 99 } }, rAdmin);
  assert.equal(rAdmin.code, 403);

  const rOk = response();
  rOk.locals = {};
  await controller.clearUserOverrides({ user: { id: 5 }, body: { user_id: 7 } }, rOk);
  assert.equal(rOk.code, 200);
  assert.equal(rOk.body.clearedLegacy, 2);
  assert.equal(rOk.body.clearedOverrides, 3);
  assert.equal(rOk.locals.auditAction, 'PERMISSION_OVERRIDES_CLEARED');
  assert(events.findIndex((e) => e.sql === 'COMMIT') < events.findIndex((e) => e.sql === 'EVICT'));
});

test('saveRole preserves existing permissions when omitted on rename and flags selfAffected on permission change', async () => {
  const registry = load('utilities/permissionRegistry.js', { './db': { query: async () => ({ rows: [] }) } });
  let savedPerms = null;
  let bumpedTokens = 0;
  const client = {
    query: async (sql, params) => {
      if (sql.startsWith('SELECT id, permissions FROM roles')) {
        return { rowCount: 1, rows: [{ id: 3, permissions: { p_reports: true } }] };
      }
      if (sql.startsWith('SELECT id FROM roles WHERE LOWER')) return { rowCount: 0, rows: [] };
      if (sql.startsWith('UPDATE roles SET name')) {
        savedPerms = JSON.parse(params[1]);
        return { rowCount: 1, rows: [{ id: 3, name: params[0], permissions: savedPerms }] };
      }
      if (sql.startsWith('UPDATE users SET token_version')) {
        bumpedTokens += 1;
        return { rowCount: 1, rows: [] };
      }
      if (sql.startsWith('SELECT id FROM users WHERE role_id')) {
        return { rowCount: 1, rows: [{ id: 5 }] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const controller = load('controllers/roleController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': registry,
    '../middleware/auth': { evictAuthCache() {} },
    '../utilities/profileHistory': { diffProfile: () => [], logProfileHistory() {} },
  });

  const actor = { id: 5, role: 'HR', role_id: 3, permissions: { 'permissions.manage': true } };
  const rRename = response();
  await controller.saveRole({ user: actor, body: { id: 3, name: 'HR Renamed' } }, rRename);
  assert.equal(rRename.code, 200);
  assert.deepEqual(savedPerms, { p_reports: true });
  assert.equal(bumpedTokens, 0);
  assert.equal(rRename.body.selfAffected, false);

  const rChange = response();
  await controller.saveRole({ user: actor, body: { id: 3, name: 'HR Renamed', permissions: { p_reports: true, p_manage_leaves: true } } }, rChange);
  assert.equal(rChange.code, 200);
  assert.equal(bumpedTokens, 1);
  assert.equal(rChange.body.selfAffected, true);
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
        assert.match(sql, /COALESCE\(role, ''\) NOT ILIKE 'super admin'/);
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
      isSuperAdmin: () => false,
      isTruthyPermission: (v) => v === true || v === 1 || v === '1',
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

test('saveRole treats reordered identical permission keys as unchanged and validates role id strictly', async () => {
  const registry = load('utilities/permissionRegistry.js', { './db': { query: async () => ({ rows: [] }) } });
  let bumpedTokens = 0;
  const client = {
    query: async (sql, params) => {
      if (sql.startsWith('SELECT id, permissions FROM roles WHERE id = $1 FOR UPDATE')) {
        return { rowCount: 1, rows: [{ id: 3, permissions: { p_reports: true, p_apply_leave: true } }] };
      }
      if (sql.startsWith('SELECT id FROM roles WHERE LOWER')) return { rowCount: 0, rows: [] };
      if (sql.startsWith('UPDATE roles SET name')) {
        return { rowCount: 1, rows: [{ id: 3, name: params[0], permissions: JSON.parse(params[1]) }] };
      }
      if (sql.startsWith('UPDATE users SET token_version')) {
        bumpedTokens += 1;
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const controller = load('controllers/roleController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': registry,
    '../middleware/auth': { evictAuthCache() {} },
    '../utilities/profileHistory': { diffProfile: () => [], logProfileHistory() {} },
  });

  const actor = { id: 5, role: 'HR', role_id: 3, permissions: { 'permissions.manage': true } };
  const rBadId = response();
  await controller.saveRole({ user: actor, body: { id: 'abc', name: 'Bad' } }, rBadId);
  assert.equal(rBadId.code, 400);

  const rReordered = response();
  await controller.saveRole({
    user: actor,
    body: { id: 3, name: 'HR Team', permissions: { p_apply_leave: true, p_reports: true } },
  }, rReordered);
  assert.equal(rReordered.code, 200);
  assert.equal(bumpedTokens, 0);
  assert.equal(rReordered.body.selfAffected, false);
});

test('delegated managers cannot modify legacy Admin or direct all_access override accounts, and invalid bulk role_id returns 400', async () => {
  const registry = load('utilities/permissionRegistry.js', { './db': { query: async () => ({ rows: [] }) } });
  const client = {
    query: async (sql, params) => {
      if (sql.startsWith('SELECT id, employee_id, role, role_id FROM users')) {
        if (params[0] === 88) return { rowCount: 1, rows: [{ id: 88, employee_id: 'SN-88', role: 'Admin', role_id: null }] };
        if (params[0] === 77) return { rowCount: 1, rows: [{ id: 77, employee_id: 'SN-77', role: 'Staff', role_id: 2 }] };
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('FROM user_permissions')) {
        return params[0] === 77 ? { rowCount: 1, rows: [{ '?column?': 1 }] } : { rowCount: 0, rows: [] };
      }
      if (sql.includes('FROM roles WHERE id = $1')) return { rowCount: 0, rows: [] };
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const roleCtrl = load('controllers/roleController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': registry,
    '../middleware/auth': { evictAuthCache() {} },
    '../utilities/profileHistory': { diffProfile: () => [], logProfileHistory() {} },
  });
  const permCtrl = load('controllers/permissionController.js', {
    '../utilities/db': { connect: async () => client },
    '../utilities/permissionRegistry': {
      ...registry,
      resolvePermission: (_u, perm) => perm === 'permissions.manage',
    },
    '../middleware/auth': { evictAuthCache() {} },
  });

  const delegated = { id: 5, role: 'HR', role_id: 3, permissions: { 'permissions.manage': true } };

  const rLegacyAdminRole = response();
  await roleCtrl.assignRoleToUser({ user: delegated, body: { user_id: 88, role_id: 2 } }, rLegacyAdminRole);
  assert.equal(rLegacyAdminRole.code, 403);

  const rDirectAllAccessRole = response();
  await roleCtrl.assignRoleToUser({ user: delegated, body: { user_id: 77, role_id: 2 } }, rDirectAllAccessRole);
  assert.equal(rDirectAllAccessRole.code, 403);

  const rLegacyAdminPerm = response();
  await permCtrl.updatePermission({ user: delegated, body: { user_id: 88, column: 'p_reports', value: 0 } }, rLegacyAdminPerm);
  assert.equal(rLegacyAdminPerm.code, 403);

  const rBadBulkRole = response();
  await roleCtrl.bulkAssignRole({ user: delegated, body: { user_ids: [20], role_id: 'invalid-role' } }, rBadBulkRole);
  assert.equal(rBadBulkRole.code, 400);
});

test('getManagePermissionsData omits overrides belonging to excluded admin/self accounts', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('FROM sidebar_menus')) return { rows: [] };
      if (sql.includes('FROM roles')) return { rows: [] };
      if (sql.includes('SELECT DISTINCT permission_key')) return { rows: [] };
      if (sql.includes('FROM users')) {
        return { rows: [{ id: 5, employee_id: 'SN-05', full_name: 'Alice', role: 'Staff', role_id: 2, status: 'active' }] };
      }
      if (sql.includes('FROM user_permissions')) {
        return {
          rows: [
            { user_id: 5, permission_key: 'p_reports' },
            { user_id: 99, permission_key: 'p_manage_users' },
          ],
        };
      }
      if (sql.includes('FROM user_permission_overrides')) {
        return {
          rows: [
            { user_id: 99, effect: 'allow', legacy_key: 'p_manage_menus', code: 'menus.manage' },
          ],
        };
      }
      return { rows: [] };
    },
  };
  const controller = load('controllers/permissionController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': {
      resolvePermission: () => true,
      isSuperAdmin: () => false,
      isTruthyPermission: (v) => v === true || v === 1 || v === '1',
      LEGACY_TO_CANONICAL: { p_reports: 'reports.view' },
      CANONICAL_TO_LEGACY: { 'reports.view': ['p_reports'] },
    },
    '../middleware/auth': { evictAuthCache() {} },
  });

  const res = response();
  await controller.getManagePermissionsData({ user: { id: 1 } }, res);
  assert.equal(res.body.overrideEffects[5].p_reports, 'allow');
  assert.equal(res.body.overrideEffects[99], undefined);
  assert.equal(res.body.activePermissions[99], undefined);
});

