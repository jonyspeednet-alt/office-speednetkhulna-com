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

const makeUser = (id, role_id, role, permissions = {}, employee_id = `SN-${id}`) => ({
  id,
  role_id,
  role,
  role_name: role,
  employee_id,
  permissions,
});

test('sidebarController shows /manage-leaves for p_manage_leaves, all_access (with role_id), and assigned approver only', async () => {
  const realRegistry = load('utilities/permissionRegistry.js');
  const getLinks = async (user, isAssignedApprover = false) => {
    const pool = {
      query: async (sql) => {
        if (sql.includes('FROM sidebar_menus')) {
          return {
            rows: [
              { id: 1, menu_name: 'Manage Leaves', link: '/manage-leaves', category: 'Leave Management', sort_order: 24, parent_id: null },
              { id: 2, menu_name: 'Entitlements', link: '/manage-entitlements', category: 'Leave Management', sort_order: 26, parent_id: null },
            ],
          };
        }
        if (sql.includes('leave_approver_id')) {
          return { rows: isAssignedApprover ? [{ '?column?': 1 }] : [] };
        }
        return { rows: [] };
      },
    };
    const { getSidebarData } = load('controllers/sidebarController.js', {
      '../utilities/db': pool,
      '../utilities/permissionRegistry': realRegistry,
    });
    const res = makeRes();
    await getSidebarData({ user }, res);
    assert.equal(res.code, 200);
    const links = new Set();
    for (const items of Object.values(res.body.menuData || {})) {
      for (const item of items) links.add(item.link);
    }
    return links;
  };

  assert.equal((await getLinks(makeUser(10, 5, 'Staff', {}), false)).has('/manage-leaves'), false);
  assert.equal((await getLinks(makeUser(11, 5, 'Team Lead', {}), true)).has('/manage-leaves'), true);
  assert.equal((await getLinks(makeUser(12, 3, 'HR', { p_manage_leaves: true }), false)).has('/manage-leaves'), true);
  assert.equal((await getLinks(makeUser(13, 2, 'Super Admin', { all_access: true }), false)).has('/manage-leaves'), true);
  assert.equal((await getLinks(makeUser(12, 3, 'HR', { p_manage_leaves: true }), false)).has('/manage-entitlements'), false);
  assert.equal((await getLinks(makeUser(13, 2, 'Super Admin', { all_access: true }), false)).has('/manage-entitlements'), false);
  assert.equal((await getLinks(makeUser(1, null, 'Super Admin', {}), false)).has('/manage-entitlements'), false);
});

test('leaveController honors leave.manage/all_access, enforces self-approval block, and enforces two-tier hierarchy on updateLeaveEndDate', async () => {
  const realRegistry = load('utilities/permissionRegistry.js');
  const leaveRow = {
    id: 77,
    user_id: 200,
    leave_type_id: 1,
    start_date: '2026-12-10',
    end_date: '2026-12-15',
    status: 'Approved',
    weekly_off: 'Friday',
    leave_approver_id: 50,
    final_leave_approver_id: 60,
  };
  let currentLeaveRow = { ...leaveRow };
  let queries = [];
  const pool = {
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('FROM leave_requests lr') && sql.includes('WHERE lr.id = $1')) {
        return { rows: [currentLeaveRow] };
      }
      if (sql.startsWith('UPDATE leave_requests SET end_date')) {
        return { rowCount: 1, rows: [{ ...currentLeaveRow, end_date: params[0] }] };
      }
      if (sql.includes('FROM leave_requests lr')) {
        return { rows: [] };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const leaveCtrl = load('controllers/leaveController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': realRegistry,
    '../utilities/leaveUtils': {
      getCleanDays: () => 2,
      ensureTwoTierLeaveColumns: async () => {},
    },
    '../services/whatsappNotificationService': { sendLeaveApprovalNotification: async () => {} },
    '../utilities/attendanceCalculator': {
      syncApprovedLeaveToAttendance: async () => {},
      revertLeaveFromAttendance: async () => {},
      cleanShortenedLeaveFromAttendance: async () => {},
    },
  });

  // Plain staff denied on getLeaveRequests
  const resDeniedList = makeRes();
  await leaveCtrl.getLeaveRequests({ user: makeUser(99, 5, 'Staff', {}), query: {} }, resDeniedList);
  assert.equal(resDeniedList.code, 403);

  // role_id-linked HR with p_manage_leaves allowed on getLeaveRequests
  const resHrList = makeRes();
  await leaveCtrl.getLeaveRequests({ user: makeUser(12, 3, 'HR', { p_manage_leaves: true }), query: {} }, resHrList);
  assert.equal(resHrList.code, 200);

  // role_id-linked Admin with all_access allowed on getLeaveRequests
  const resAdminList = makeRes();
  await leaveCtrl.getLeaveRequests({ user: makeUser(13, 2, 'Super Admin', { all_access: true }), query: {} }, resAdminList);
  assert.equal(resAdminList.code, 200);

  // Self-approval still blocked even for p_manage_leaves
  const resSelf = makeRes();
  await leaveCtrl.updateLeaveStatus(
    { user: makeUser(200, 3, 'HR', { p_manage_leaves: true }), params: { id: '77' }, body: { status: 'Approved' } },
    resSelf,
  );
  assert.equal(resSelf.code, 403);

  // Primary Approver blocked from shortening Final Approved leave when separate Final Approver exists
  const resPrimaryBlocked = makeRes();
  await leaveCtrl.updateLeaveEndDate(
    { user: makeUser(50, 5, 'Team Lead', {}), params: { id: '77' }, body: { end_date: '2026-12-12', reason: 'early' } },
    resPrimaryBlocked,
  );
  assert.equal(resPrimaryBlocked.code, 403);

  // Final Approver allowed to shorten Final Approved leave
  const resFinalOk = makeRes();
  await leaveCtrl.updateLeaveEndDate(
    { user: makeUser(60, 5, 'Manager', {}), params: { id: '77' }, body: { end_date: '2026-12-12', reason: 'early' } },
    resFinalOk,
  );
  assert.equal(resFinalOk.code, 200);

  // Global leave.manage user allowed to shorten Final Approved leave
  const resGlobalOk = makeRes();
  await leaveCtrl.updateLeaveEndDate(
    { user: makeUser(12, 3, 'HR', { p_manage_leaves: true }), params: { id: '77' }, body: { end_date: '2026-12-12', reason: 'early' } },
    resGlobalOk,
  );
  assert.equal(resGlobalOk.code, 200);

  // Self-edit on updateLeaveEndDate still blocked even for leave.manage
  const resSelfShorten = makeRes();
  await leaveCtrl.updateLeaveEndDate(
    { user: makeUser(200, 3, 'HR', { p_manage_leaves: true }), params: { id: '77' }, body: { end_date: '2026-12-12' } },
    resSelfShorten,
  );
  assert.equal(resSelfShorten.code, 403);

  // Single-tier (no Final Approver): Primary Approver allowed to shorten
  currentLeaveRow = { ...leaveRow, final_leave_approver_id: null };
  const resSingleTier = makeRes();
  await leaveCtrl.updateLeaveEndDate(
    { user: makeUser(50, 5, 'Team Lead', {}), params: { id: '77' }, body: { end_date: '2026-12-12' } },
    resSingleTier,
  );
  assert.equal(resSingleTier.code, 200);
});

test('attendanceController late approvals honor leave.manage/all_access and keep self-approval blocked', async () => {
  const realRegistry = load('utilities/permissionRegistry.js');
  const pool = {
    query: async (sql) => {
      if (sql.includes('SELECT s.id, s.user_id, s.late_approval_status')) {
        return { rows: [{ id: 88, user_id: 200, late_approval_status: 'Pending', leave_approver_id: 50, final_leave_approver_id: 60 }] };
      }
      if (sql.includes('UPDATE attendance_daily_summary')) {
        return { rowCount: 1, rows: [] };
      }
      return { rows: [] };
    },
  };
  const attCtrl = load('controllers/attendanceController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': realRegistry,
    '../utilities/attendanceCalculator': {
      ensureLateApprovalColumns: async () => {},
      ensureWeekendDutyRosterTable: async () => {},
      getAttendanceSettings: async () => ({ officeStartTime: '09:00', officeEndTime: '18:00', gracePeriodMinutes: 15 }),
      resolveDisplayAttendance: (x) => x,
    },
    '../utilities/pendingDevicesStore': {},
    '../utilities/employeeExemptionColumns': { ensureEmployeeExemptionColumns: async () => {} },
    '../utilities/attendanceLock': {},
  });

  // Plain staff denied on getLateApprovals
  const resDenied = makeRes();
  await attCtrl.getLateApprovals({ user: makeUser(99, 5, 'Staff', {}), query: {} }, resDenied);
  assert.equal(resDenied.code, 403);

  // HR with p_manage_leaves allowed on getLateApprovals
  const resHrGet = makeRes();
  await attCtrl.getLateApprovals({ user: makeUser(12, 3, 'HR', { p_manage_leaves: true }), query: {} }, resHrGet);
  assert.equal(resHrGet.code, 200);

  // role_id-linked Admin with all_access allowed on approveLateArrival
  const resAdminApprove = makeRes();
  await attCtrl.approveLateArrival(
    { user: makeUser(13, 2, 'Super Admin', { all_access: true }), params: { id: '88' }, body: { remark: 'Traffic' } },
    resAdminApprove,
  );
  assert.equal(resAdminApprove.code, 200);

  // Self-approval still blocked even for all_access
  const resSelfLate = makeRes();
  await attCtrl.approveLateArrival(
    { user: makeUser(200, 2, 'Super Admin', { all_access: true }), params: { id: '88' }, body: { remark: 'Traffic' } },
    resSelfLate,
  );
  assert.equal(resSelfLate.code, 403);
});
