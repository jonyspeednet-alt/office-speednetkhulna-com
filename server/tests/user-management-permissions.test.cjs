const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function load(relativePath, mocks = {}) {
  const filename = path.join(__dirname, '..', relativePath);
  const code = fs.readFileSync(filename, 'utf8');
  const mod = { exports: {} };
  const req = (id) => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id.startsWith('.')) {
      const target = path.resolve(path.dirname(filename), id);
      const rel = path.relative(path.join(__dirname, '..'), target).replace(/\\/g, '/');
      if (Object.hasOwn(mocks, id)) return mocks[id];
      return load(rel.endsWith('.js') ? rel : `${rel}.js`, mocks);
    }
    if (id === 'bcrypt' || id === 'bcryptjs') {
      return { hash: async (v) => `hashed:${v}`, compare: async () => true };
    }
    return require(id);
  };
  vm.runInNewContext(
    `(function(require,module,exports,__filename,__dirname){${code}\n})`,
    { process, console, Buffer, setTimeout, clearTimeout, URL, Date, Math, JSON, RegExp, Error, Set, Map, Number, String, Boolean, Array, Object, Promise },
    { filename },
  )(req, mod, mod.exports, filename, path.dirname(filename));
  return mod.exports;
}

const makeRes = () => {
  const res = {
    code: 200,
    body: null,
    locals: {},
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
  };
  return res;
};

const makeHrRegistry = (actorPerms, targetPerms = {}) => ({
  resolvePermission: (_, perm) => actorPerms.includes(perm),
  isTruthyPermission: (v) => v === true || v === 1 || v === '1',
  isSuperAdmin: () => false,
  getEffectivePermissions: async () => ({
    permissions: targetPerms,
    isSuperAdmin: Boolean(targetPerms.all_access || targetPerms['system.all_access']),
  }),
});

test('permissionController keeps distinct standard labels for User Management keys even with single-menu sidebar links', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('FROM sidebar_menus')) {
        return {
          rows: [
            { permission_column: 'p_manage_users', menu_name: 'Employees' },
            { permission_column: 'p_employees', menu_name: 'Employees' },
          ],
        };
      }
      if (sql.includes('FROM users')) return { rows: [] };
      return { rows: [] };
    },
  };
  const controller = load('controllers/permissionController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': {
      resolvePermission: () => true,
      isSuperAdmin: () => false,
      isTruthyPermission: Boolean,
      LEGACY_TO_CANONICAL: {
        p_employees: 'employees.view',
        p_edit_any_profile: 'users.edit.any',
        p_employee_create_edit: 'employees.create_edit',
        p_manage_users: 'users.manage',
      },
      CANONICAL_TO_LEGACY: {
        'employees.view': ['p_employees'],
        'users.edit.any': ['p_edit_any_profile'],
        'employees.create_edit': ['p_employee_create_edit'],
        'users.manage': ['p_manage_users'],
      },
    },
    '../middleware/auth': { evictAuthCache() {} },
  });

  const res = makeRes();
  await controller.getManagePermissionsData({ user: { id: 1 } }, res);
  assert.equal(res.code, 200);
  const byKey = new Map(res.body.columns.map((c) => [c.permission_column, c]));
  assert.equal(byKey.get('p_employees').menu_name, 'View Employees');
  assert.equal(byKey.get('p_edit_any_profile').menu_name, 'Edit Basic Profiles');
  assert.equal(byKey.get('p_employee_create_edit').menu_name, 'Add & Manage Employees (HR)');
  assert.equal(byKey.get('p_manage_users').menu_name, 'Full User & Account Admin');
  assert.deepEqual(Array.from(byKey.get('p_manage_users').used_by_menus), ['Employees']);
});

test('employees.create_edit can add Staff employees but cannot assign non-Staff or privileged roles or set biometric_pin', async () => {
  const inserted = [];
  const pool = {
    query: async (sql, values) => {
      if (sql.includes('FROM roles')) {
        return { rows: [{ id: 3, name: 'Staff', permissions: {} }] };
      }
      if (sql.includes('SELECT id FROM users WHERE')) {
        return { rows: [] };
      }
      if (sql.startsWith('INSERT INTO users')) {
        inserted.push(values);
        return { rows: [{ id: 99, employee_id: values[0] }] };
      }
      return { rows: [] };
    },
  };
  const controller = load('controllers/employeeController.js', {
    '../utilities/db': pool,
    '../utilities/profileHistory': { diffProfile: () => [], logProfileHistory: () => {} },
    '../utilities/permissionRegistry': makeHrRegistry(['employees.create_edit']),
  });

  const okRes = makeRes();
  await controller.addEmployee({
    user: { id: 10, full_name: 'HR Officer' },
    body: {
      employee_id: 'SN-200',
      full_name: 'New Staff',
      phone: '01712345678',
      department: 'NOC',
      work_location: 'Sonadanga Office',
      password: 'SafePassword123',
      role: 'Staff',
      biometric_pin: '9999',
    },
  }, okRes);
  assert.equal(okRes.code, 201);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0][29], null);

  for (const role of ['HR', 'Manager', 'Admin']) {
    const blocked = makeRes();
    await controller.addEmployee({
      user: { id: 10 },
      body: {
        employee_id: 'SN-201',
        full_name: 'Escalated',
        phone: '01712345679',
        department: 'NOC',
        work_location: 'Sonadanga Office',
        password: 'SafePassword123',
        role,
      },
    }, blocked);
    assert.equal(blocked.code, 403, role);
  }
});

test('employees.create_edit can toggle ordinary Staff status but not admin or user-manager accounts', async () => {
  const makeCtrl = (targetPerms) => {
    const updates = [];
    const pool = {
      query: async (sql, values) => {
        if (sql.includes('SELECT id, full_name, status')) {
          return { rows: [{ id: 8, full_name: 'Target', status: 'Active', employee_id: 'SN-08', role: 'Staff', role_id: 3, token_version: 1 }] };
        }
        if (sql.startsWith('UPDATE users SET status')) {
          updates.push(values);
          return { rowCount: 1 };
        }
        return { rows: [] };
      },
    };
    return {
      updates,
      controller: load('controllers/employeeController.js', {
        '../utilities/db': pool,
        '../utilities/profileHistory': { diffProfile: () => [], logProfileHistory: () => {} },
        '../utilities/permissionRegistry': makeHrRegistry(['employees.create_edit'], targetPerms),
        '../middleware/auth': { evictAuthCache() {} },
      }),
    };
  };

  const ordinary = makeCtrl({});
  const resOk = makeRes();
  await ordinary.controller.toggleEmployeeStatus({ user: { id: 10 }, params: { id: '8' } }, resOk);
  assert.equal(resOk.code, 200);
  assert.equal(resOk.body.new_status, 'Inactive');
  assert.equal(ordinary.updates.length, 1);

  for (const perms of [
    { 'users.manage': true },
    { p_manage_users: true },
    { 'permissions.manage': true },
    { all_access: true },
  ]) {
    const priv = makeCtrl(perms);
    const resDenied = makeRes();
    await priv.controller.toggleEmployeeStatus({ user: { id: 10 }, params: { id: '8' } }, resDenied);
    assert.equal(resDenied.code, 403);
    assert.equal(priv.updates.length, 0);
  }
});
