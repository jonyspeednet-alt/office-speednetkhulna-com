const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const load = (file, mocks) => {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    module,
    require: (name) => mocks[name],
    console: { error() {} },
    Intl,
    Date,
  });
  return module.exports;
};

const response = () => ({
  code: 200,
  status(code) {
    this.code = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test('adminDashboardController allows delegated permissions matching route guard and blocks unauthorized callers', async () => {
  const queries = [];
  const pool = {
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('MIN(applied_at)')) {
        return { rows: [{ count: '3', oldest_pending_at: '2026-12-18T00:00:00.000Z' }] };
      }
      if (sql.includes('COUNT(DISTINCT lr.user_id)')) {
        return { rows: [{ count: '2' }] };
      }
      if (sql.includes('OR EXISTS')) {
        // 1 user overlaps both leave and weekly_off -> unavailable is 4 instead of 2+3=5
        return { rows: [{ count: '4' }] };
      }
      if (sql.includes('weekly_off')) {
        return { rows: [{ count: '3' }] };
      }
      if (sql.includes('SELECT COUNT(*) AS count')) {
        return { rows: [{ count: '20' }] };
      }
      if (sql.includes('AS leave_type')) {
        return {
          rows: [{ id: 1, user_id: 9, full_name: 'Alice', profile_pic: 'alice.jpg', leave_type: 'Casual', start_date: '2026-12-19', end_date: '2026-12-20' }],
        };
      }
      if (sql.includes('AS type_name')) {
        return {
          rows: [{ id: 10, user_id: 9, start_date: '2026-12-19', end_date: '2026-12-20', status: 'Pending', applied_at: '2026-12-18T00:00:00.000Z', full_name: 'Alice', employee_id: 'SN-09', profile_pic: 'alice.jpg', type_name: 'Casual' }],
        };
      }
      if (sql.includes('attendance_daily_summary')) {
        return { rows: [{ punched: '14', late: '2', absent: '2', tracked: '18' }] };
      }
      if (sql.includes("AT TIME ZONE 'Asia/Dhaka'")) {
        return { rows: [{ day: params[1], count: '3' }] };
      }
      return { rows: [] };
    },
  };

  const registry = load('utilities/permissionRegistry.js', { './db': pool });
  const controller = load('controllers/adminDashboardController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': registry,
  });

  // Unauthorized user -> 403
  const rDenied = response();
  await controller.getAdminDashboardData({ user: { id: 2, role: 'Staff', role_id: 4, permissions: {} } }, rDenied);
  assert.equal(rDenied.code, 403);

  // Delegated leave.manage user -> 200 (parity with route guard)
  const rAllowed = response();
  await controller.getAdminDashboardData(
    { user: { id: 3, role: 'HR', role_id: 3, permissions: { 'leave.manage': true } } },
    rAllowed,
  );
  assert.equal(rAllowed.code, 200);
  assert.equal(rAllowed.body.stats.totalStaff, 20);
  assert.equal(rAllowed.body.stats.pending, 3);
  assert.equal(rAllowed.body.stats.onLeave, 2);
  assert.equal(rAllowed.body.stats.offDay, 3);
  // 20 - 4 unavailable = 16 (no double counting)
  assert.equal(rAllowed.body.stats.available, 16);
  assert.equal(rAllowed.body.stats.oldestPendingAt, '2026-12-18T00:00:00.000Z');
  assert.match(rAllowed.body.asOfDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(rAllowed.body.onLeaveList[0].profile_pic, 'alice.jpg');
  assert.deepEqual({ ...rAllowed.body.attendanceToday }, { punched: 14, late: 2, absent: 2, tracked: 18 });
  assert.equal(rAllowed.body.trend7d.length, 7);
  assert.equal(rAllowed.body.trend7d[6].date, rAllowed.body.asOfDate);
  assert.equal(rAllowed.body.trend7d[6].count, 3);
  assert.equal(rAllowed.body.trend7d[0].count, 0);
  // Ensure no SELECT lr.* and active filters are enforced
  assert(queries.every((q) => !q.sql.includes('SELECT lr.*')));
  assert(queries.some((q) => q.sql.includes("LOWER(COALESCE(status, 'active')) = 'active'")));
  assert(queries.some((q) => q.sql.includes("LOWER(COALESCE(u.status, 'active')) = 'active'")));
});

test('adminDashboardController degrades gracefully when optional attendance summary fails', async () => {
  const pool = {
    query: async (sql) => {
      if (sql.includes('attendance_daily_summary')) {
        throw new Error('relation does not exist');
      }
      if (sql.includes('MIN(applied_at)')) {
        return { rows: [{ count: '0', oldest_pending_at: null }] };
      }
      if (sql.includes('SELECT COUNT')) {
        return { rows: [{ count: '5' }] };
      }
      return { rows: [] };
    },
  };
  const registry = load('utilities/permissionRegistry.js', { './db': pool });
  const controller = load('controllers/adminDashboardController.js', {
    '../utilities/db': pool,
    '../utilities/permissionRegistry': registry,
  });

  const res = response();
  await controller.getAdminDashboardData(
    { user: { id: 1, employee_id: 'SN-01', role: 'Super Admin', permissions: {} } },
    res,
  );
  assert.equal(res.code, 200);
  assert.equal(res.body.attendanceToday, null);
  assert.equal(res.body.trend7d.length, 7);
});
