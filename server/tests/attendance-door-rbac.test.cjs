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
      return load(rel.endsWith('.js') ? rel : `${rel}.js`, mocks);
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

const makeRes = () => ({
  code: 200,
  body: null,
  headers: {},
  locals: {},
  setHeader(k, v) { this.headers[k] = v; },
  status(c) { this.code = c; return this; },
  json(b) { this.body = b; return this; },
});

function createAttendanceRouter(currentUserRef) {
  const okHandler = (name) => (req, res) => res.status(200).json({ ok: true, handler: name });
  const stubCtrl = new Proxy(
    {},
    {
      get: (_target, prop) => okHandler(String(prop)),
    },
  );
  const realRegistry = load('utilities/permissionRegistry.js');
  const realCheckPerm = load('middleware/checkPermission.js', {
    '../utilities/permissionRegistry': realRegistry,
  });

  const router = load('routes/attendanceRoutes.js', {
    '../controllers/attendanceController': stubCtrl,
    '../middleware/auth': (req, _res, next) => {
      req.user = currentUserRef.user;
      next();
    },
    '../middleware/checkPermission': realCheckPerm,
  });

  return router;
}

function invokeRoute(router, method, urlPath) {
  return new Promise((resolve) => {
    const req = {
      method: method.toUpperCase(),
      url: urlPath,
      originalUrl: urlPath,
      path: urlPath,
      params: {},
      query: {},
      body: {},
      headers: {},
    };
    const res = makeRes();
    const origJson = res.json.bind(res);
    res.json = (b) => {
      const ret = origJson(b);
      resolve({ status: res.code, body: b });
      return ret;
    };
    router.handle(req, res, (err) => {
      resolve({ status: err ? 500 : 404, body: { error: err?.message || 'not found' } });
    });
  });
}

const makeUser = (role_name, perms = {}) => ({
  id: 42,
  role_name,
  permissions: perms,
});

test('attendanceRoutes decouple door/device controls from p_manage_leaves and enforce strict tiers', async () => {
  const currentUserRef = { user: null };
  const router = createAttendanceRouter(currentUserRef);

  const matrix = [
    {
      name: 'p_manage_leaves alone (no manual attendance edits)',
      user: makeUser('HR', { p_manage_leaves: true }),
      allow: [
        ['GET', '/daily-summary'],
        ['GET', '/monthly-matrix'],
        ['GET', '/weekend-duty-roster'],
        ['GET', '/weekend-duty-roster/history'],
        ['PUT', '/weekend-duty-roster'],
        ['PUT', '/weekend-duty-roster/month'],
        ['PUT', '/weekend-duty-roster/notice-meta'],
        ['POST', '/weekend-duty-roster/copy'],
      ],
      deny: [
        ['POST', '/adjust'],
        ['GET', '/raw-logs'],
        ['POST', '/remote-unlock'],
        ['GET', '/devices'],
        ['POST', '/devices'],
        ['PATCH', '/devices/1'],
        ['DELETE', '/devices/1'],
        ['GET', '/pending-devices'],
        ['POST', '/pending-devices/1/approve'],
        ['DELETE', '/pending-devices/1'],
        ['POST', '/device-command'],
      ],
    },
    {
      name: 'p_attendance_view alone (Read)',
      user: makeUser('Manager', { p_attendance_view: true }),
      allow: [
        ['GET', '/daily-summary'],
        ['GET', '/monthly-matrix'],
        ['GET', '/weekend-duty-roster'],
        ['GET', '/weekend-duty-roster/history'],
      ],
      deny: [
        ['POST', '/adjust'],
        ['PUT', '/weekend-duty-roster'],
        ['PUT', '/weekend-duty-roster/month'],
        ['PUT', '/weekend-duty-roster/notice-meta'],
        ['POST', '/weekend-duty-roster/copy'],
        ['GET', '/raw-logs'],
        ['POST', '/remote-unlock'],
        ['GET', '/devices'],
        ['POST', '/device-command'],
      ],
    },
    {
      name: 'p_attendance_manage alone (HR — edits only, NO roster writes)',
      user: makeUser('HR', { p_attendance_manage: true }),
      allow: [
        ['GET', '/daily-summary'],
        ['GET', '/monthly-matrix'],
        ['GET', '/weekend-duty-roster'],
        ['GET', '/weekend-duty-roster/history'],
        ['POST', '/adjust'],
      ],
      deny: [
        ['PUT', '/weekend-duty-roster'],
        ['PUT', '/weekend-duty-roster/month'],
        ['PUT', '/weekend-duty-roster/notice-meta'],
        ['POST', '/weekend-duty-roster/copy'],
        ['GET', '/raw-logs'],
        ['POST', '/remote-unlock'],
        ['GET', '/devices'],
        ['GET', '/pending-devices'],
        ['POST', '/device-command'],
      ],
    },
    {
      name: 'p_roster_manage alone (Duty Roster ONLY — NO attendance edits or views)',
      user: makeUser('Coordinator', { p_roster_manage: true }),
      allow: [
        ['GET', '/weekend-duty-roster'],
        ['GET', '/weekend-duty-roster/history'],
        ['PUT', '/weekend-duty-roster'],
        ['PUT', '/weekend-duty-roster/month'],
        ['PUT', '/weekend-duty-roster/notice-meta'],
        ['POST', '/weekend-duty-roster/copy'],
      ],
      deny: [
        ['GET', '/daily-summary'],
        ['GET', '/monthly-matrix'],
        ['POST', '/adjust'],
        ['GET', '/raw-logs'],
        ['POST', '/remote-unlock'],
        ['GET', '/devices'],
        ['GET', '/pending-devices'],
        ['POST', '/device-command'],
      ],
    },
    {
      name: 'p_door_logs_view alone (Read)',
      user: makeUser('Staff', { p_door_logs_view: true }),
      allow: [['GET', '/raw-logs']],
      deny: [
        ['GET', '/daily-summary'],
        ['POST', '/adjust'],
        ['PUT', '/weekend-duty-roster'],
        ['POST', '/remote-unlock'],
        ['GET', '/devices'],
        ['POST', '/devices'],
        ['DELETE', '/devices/1'],
        ['GET', '/pending-devices'],
        ['POST', '/device-command'],
      ],
    },
    {
      name: 'p_door_devices_manage (IT / Security)',
      user: makeUser('IT / Security', { p_door_devices_manage: true }),
      allow: [
        ['GET', '/raw-logs'],
        ['POST', '/remote-unlock'],
        ['GET', '/devices'],
        ['POST', '/devices'],
        ['PATCH', '/devices/1'],
        ['DELETE', '/devices/1'],
        ['GET', '/pending-devices'],
        ['POST', '/pending-devices/1/approve'],
        ['DELETE', '/pending-devices/1'],
        ['POST', '/device-command'],
      ],
      deny: [
        ['GET', '/daily-summary'],
        ['POST', '/adjust'],
        ['PUT', '/weekend-duty-roster'],
      ],
    },
  ];

  for (const scenario of matrix) {
    currentUserRef.user = scenario.user;
    for (const [method, urlPath] of scenario.allow) {
      const res = await invokeRoute(router, method, urlPath);
      assert.equal(res.status, 200, `${scenario.name} should allow ${method} ${urlPath}, got ${res.status}`);
    }
    for (const [method, urlPath] of scenario.deny) {
      const res = await invokeRoute(router, method, urlPath);
      assert.equal(res.status, 403, `${scenario.name} should deny (403) ${method} ${urlPath}, got ${res.status}`);
    }
  }
});

test('initAttendancePermissions seeds new keys idempotently and never re-grants revoked permissions', async () => {
  const state = {
    permissions: new Map(), // code -> { id, legacy_key, code }
    nextPermId: 1,
    roles: [
      { id: 1, name: 'Super Admin', permissions: {} },
      { id: 2, name: 'Admin', permissions: {} },
      { id: 3, name: 'IT / Security', permissions: {} },
      { id: 4, name: 'HR', permissions: {} },
      { id: 5, name: 'Manager', permissions: {} },
      { id: 6, name: 'Staff', permissions: {} },
    ],
    rolePermissions: new Set(), // `${roleId}:${permId}`
  };

  const client = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK') return { rows: [] };
      if (s.includes('information_schema.columns')) {
        return {
          rows: ['id', 'code', 'legacy_key', 'module', 'name', 'description'].map((c) => ({ column_name: c })),
        };
      }
      if (s.startsWith('SELECT id FROM permissions WHERE legacy_key = $1 OR code = $2')) {
        const [legacyKey, code] = params;
        for (const p of state.permissions.values()) {
          if (p.legacy_key === legacyKey || p.code === code) return { rows: [{ id: p.id }] };
        }
        return { rows: [] };
      }
      if (s.startsWith('INSERT INTO permissions')) {
        const [code, legacyKey] = params;
        if (state.permissions.has(code)) return { rows: [] };
        const row = { id: state.nextPermId++, code, legacy_key: legacyKey };
        state.permissions.set(code, row);
        return { rows: [{ id: row.id }] };
      }
      if (s.startsWith('SELECT id, name FROM roles WHERE LOWER(TRIM(name)) = ANY')) {
        const allowed = new Set(params[0]);
        return {
          rows: state.roles
            .filter((r) => allowed.has(r.name.toLowerCase().trim()))
            .map((r) => ({ id: r.id, name: r.name })),
        };
      }
      if (s.startsWith('INSERT INTO role_permissions')) {
        const [roleId, permId] = params;
        state.rolePermissions.add(`${roleId}:${permId}`);
        return { rows: [] };
      }
      if (s.startsWith('UPDATE roles SET permissions = jsonb_set')) {
        const [roleId, , legacyKey] = params;
        const role = state.roles.find((r) => r.id === roleId);
        if (role && !Object.hasOwn(role.permissions, legacyKey)) {
          role.permissions[legacyKey] = true;
        }
        return { rows: [] };
      }
      throw new Error(`Unexpected SQL in test: ${s}`);
    },
    release() {},
  };

  const mockPool = { connect: async () => client };
  const { initAttendancePermissions } = load('utilities/attendancePermissionsInit.js', {
    './db': mockPool,
  });

  // 1st run: creates all 4 keys and seeds default roles safely
  const run1 = await initAttendancePermissions({ pool: mockPool });
  assert.equal(run1.skipped, false);
  assert.deepEqual(Array.from(run1.created).sort(), [
    'p_attendance_manage',
    'p_attendance_view',
    'p_door_devices_manage',
    'p_door_logs_view',
    'p_roster_manage',
  ]);

  const rosterPermId = state.permissions.get('attendance.roster.manage').id;
  assert.equal(state.rolePermissions.has(`1:${rosterPermId}`), true);
  assert.equal(state.rolePermissions.has(`2:${rosterPermId}`), true);
  assert.equal(state.rolePermissions.has(`4:${rosterPermId}`), false);
  assert.equal(state.rolePermissions.has(`5:${rosterPermId}`), false);
  assert.equal(state.rolePermissions.has(`6:${rosterPermId}`), false);

  const devicesPermId = state.permissions.get('attendance.door_devices.manage').id;
  // Granted to Super Admin (1), Admin (2), IT / Security (3)
  assert.equal(state.rolePermissions.has(`1:${devicesPermId}`), true);
  assert.equal(state.rolePermissions.has(`2:${devicesPermId}`), true);
  assert.equal(state.rolePermissions.has(`3:${devicesPermId}`), true);
  // NEVER auto-granted to HR (4), Manager (5), Staff (6)
  assert.equal(state.rolePermissions.has(`4:${devicesPermId}`), false);
  assert.equal(state.rolePermissions.has(`5:${devicesPermId}`), false);
  assert.equal(state.rolePermissions.has(`6:${devicesPermId}`), false);

  // Admin explicitly revokes p_door_devices_manage from Admin (role 2)
  state.rolePermissions.delete(`2:${devicesPermId}`);
  state.roles.find((r) => r.id === 2).permissions.p_door_devices_manage = false;

  // 2nd run (server restart): zero new keys created, revocation strictly preserved
  const run2 = await initAttendancePermissions({ pool: mockPool });
  assert.equal(run2.skipped, false);
  assert.deepEqual(Array.from(run2.created), []);
  assert.equal(state.rolePermissions.has(`2:${devicesPermId}`), false);
  assert.equal(state.roles.find((r) => r.id === 2).permissions.p_door_devices_manage, false);
});

test('sidebarController does not leak Door Logs to Attendance-only users and allows Door-Logs-only users', async () => {
  const realRegistry = load('utilities/permissionRegistry.js');
  const dbMenus = [
    {
      id: 1,
      menu_name: 'Attendance & Reports',
      link: '/attendance',
      icon: 'fa-clock',
      category: 'Leave Management',
      permission_column: 'p_attendance_view',
      parent_id: null,
      sort_order: 26,
      is_visible: 1,
    },
    {
      id: 2,
      menu_name: 'Door Logs & Devices',
      link: '/attendance/door-logs',
      icon: 'fa-door-open',
      category: 'Leave Management',
      permission_column: 'p_door_logs_view',
      parent_id: null,
      sort_order: 27,
      is_visible: 1,
    },
  ];

  const mockPool = {
    query: async (sql) => {
      if (sql.includes('FROM sidebar_menus')) return { rows: dbMenus };
      return { rows: [] };
    },
  };

  const { getSidebarData } = load('controllers/sidebarController.js', {
    '../utilities/db': mockPool,
    '../utilities/permissionRegistry': realRegistry,
  });

  const getLinks = async (user) => {
    const res = makeRes();
    await getSidebarData({ user }, res);
    const links = new Set();
    for (const items of Object.values(res.body.menuData || {})) {
      for (const item of items) links.add(item.link);
    }
    return links;
  };

  // Attendance-only user sees /attendance, NOT /attendance/door-logs
  const attOnlyLinks = await getLinks(makeUser('Staff', { p_attendance_view: true }));
  assert.equal(attOnlyLinks.has('/attendance'), true);
  assert.equal(attOnlyLinks.has('/attendance/door-logs'), false);

  // Door-logs-only user sees /attendance/door-logs, NOT /attendance
  const doorOnlyLinks = await getLinks(makeUser('Security', { p_door_logs_view: true }));
  assert.equal(doorOnlyLinks.has('/attendance'), false);
  assert.equal(doorOnlyLinks.has('/attendance/door-logs'), true);

  // Door-devices-manage user also sees /attendance/door-logs, NOT /attendance
  const deviceOnlyLinks = await getLinks(makeUser('IT / Security', { p_door_devices_manage: true }));
  assert.equal(deviceOnlyLinks.has('/attendance'), false);
  assert.equal(deviceOnlyLinks.has('/attendance/door-logs'), true);

  // Roster-only user sees /attendance/weekend-duty, NOT /attendance or /attendance/door-logs
  const rosterOnlyLinks = await getLinks(makeUser('Coordinator', { p_roster_manage: true }));
  assert.equal(rosterOnlyLinks.has('/attendance/weekend-duty'), true);
  assert.equal(rosterOnlyLinks.has('/attendance'), false);
  assert.equal(rosterOnlyLinks.has('/attendance/door-logs'), false);

  // Legacy p_manage_leaves alone sees /attendance (fallback), NOT /attendance/door-logs
  const leavesOnlyLinks = await getLinks(makeUser('HR', { p_manage_leaves: true }));
  assert.equal(leavesOnlyLinks.has('/attendance'), true);
  assert.equal(leavesOnlyLinks.has('/attendance/door-logs'), false);
});

test('permissionController returns distinct labels for all 5 Attendance, Roster & Door Logs keys', async () => {
  const realRegistry = load('utilities/permissionRegistry.js');
  const pool = {
    query: async (sql) => {
      if (sql.includes('FROM sidebar_menus')) {
        return {
          rows: [
            { permission_column: 'p_attendance_view', menu_name: 'Attendance' },
            { permission_column: 'p_door_logs_view', menu_name: 'Door Logs' },
          ],
        };
      }
      return { rows: [] };
    },
  };
  const ctrl = load('controllers/permissionController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': realRegistry,
    '../middleware/auth': { evictAuthCache() {} },
  });

  const res = makeRes();
  await ctrl.getManagePermissionsData({ user: { id: 1, role_name: 'Super Admin', permissions: {} } }, res);
  const byKey = new Map(res.body.columns.map((c) => [c.permission_column, c]));
  assert.ok(byKey.get('p_attendance_view')?.menu_name);
  assert.ok(byKey.get('p_attendance_manage')?.menu_name);
  assert.ok(byKey.get('p_roster_manage')?.menu_name);
  assert.ok(byKey.get('p_door_logs_view')?.menu_name);
  assert.ok(byKey.get('p_door_devices_manage')?.menu_name);
  assert.equal(
    new Set([
      byKey.get('p_attendance_view').menu_name,
      byKey.get('p_attendance_manage').menu_name,
      byKey.get('p_roster_manage').menu_name,
      byKey.get('p_door_logs_view').menu_name,
      byKey.get('p_door_devices_manage').menu_name,
    ]).size,
    5,
  );
});

test('reportRoutes /leave-summary aligns with AttendanceHub Leave Report permissions', async () => {
  const currentUserRef = { user: null };
  const realRegistry = load('utilities/permissionRegistry.js');
  const realCheckPerm = load('middleware/checkPermission.js', {
    '../utilities/permissionRegistry': realRegistry,
  });
  const pool = { query: async () => ({ rows: [] }) };
  const realReportCtrl = load('controllers/reportController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': realRegistry,
  });
  const router = load('routes/reportRoutes.js', {
    '../controllers/reportController': realReportCtrl,
    '../middleware/auth': (req, _res, next) => {
      req.user = currentUserRef.user;
      next();
    },
    '../middleware/checkPermission': realCheckPerm,
  });

  for (const perms of [
    { p_reports: true },
    { p_attendance_view: true },
    { p_attendance_manage: true },
    { p_manage_leaves: true },
  ]) {
    currentUserRef.user = makeUser('Staff', perms);
    const res = await invokeRoute(router, 'GET', '/leave-summary');
    assert.equal(res.status, 200, `Expected 200 for ${JSON.stringify(perms)}, got ${res.status}`);
  }

  for (const perms of [
    { p_roster_manage: true },
    { p_door_logs_view: true },
    { p_door_devices_manage: true },
    {},
  ]) {
    currentUserRef.user = makeUser('Staff', perms);
    const res = await invokeRoute(router, 'GET', '/leave-summary');
    assert.equal(res.status, 403, `Expected 403 for ${JSON.stringify(perms)}, got ${res.status}`);
  }
});
