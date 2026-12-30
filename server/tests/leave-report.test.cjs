const assert = require('node:assert/strict');
const test = require('node:test');

const {
  countClippedLeaveDays,
  isHalfDayLeave,
} = require('../controllers/reportController');

const makeRes = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

const loadControllerWithMocks = ({ dbQuery, resolvePermission }) => {
  const dbPath = require.resolve('../utilities/db');
  const permPath = require.resolve('../utilities/permissionRegistry');
  const leaveUtilsPath = require.resolve('../utilities/leaveUtils');
  const calcPath = require.resolve('../utilities/attendanceCalculator');
  const ctrlPath = require.resolve('../controllers/reportController');

  const saved = new Map([
    [dbPath, require.cache[dbPath]],
    [permPath, require.cache[permPath]],
    [leaveUtilsPath, require.cache[leaveUtilsPath]],
    [calcPath, require.cache[calcPath]],
    [ctrlPath, require.cache[ctrlPath]],
  ]);

  require.cache[dbPath] = { exports: { query: dbQuery } };
  require.cache[permPath] = { exports: { resolvePermission } };
  require.cache[leaveUtilsPath] = {
    exports: {
      ensureWeekendLeaveType: async () => ({ id: 5, name: 'Weekend Leave', is_paid: true }),
      isWeekendLeaveName: (name) => String(name || '').trim().toLowerCase() === 'weekend leave',
    },
  };
  require.cache[calcPath] = {
    exports: {
      ensureWeekendDutyRosterTable: async () => {},
      ensureLateApprovalColumns: async () => {},
      getAttendanceSettings: async () => ({
        officeStartTime: '09:00',
        officeEndTime: '18:00',
        gracePeriodMinutes: 15,
      }),
      resolveDisplayAttendance: ({ status, storedLateMinutes, lateApprovalStatus }) => ({
        status,
        late_minutes: Number(storedLateMinutes) || 0,
        late_approval_status: lateApprovalStatus || null,
      }),
      getShiftMinutes: () => 540,
    },
  };
  delete require.cache[ctrlPath];

  const ctrl = require(ctrlPath);
  const restore = () => {
    for (const [key, prev] of saved.entries()) {
      if (prev) require.cache[key] = prev;
      else delete require.cache[key];
    }
  };
  return { ctrl, restore };
};

test('countClippedLeaveDays skips weekly off-day unless rostered and splits across months', () => {
  const regular = countClippedLeaveDays('2026-01-29', '2026-02-01', 'Friday', null);
  assert.deepEqual(regular, {
    total: 3,
    byMonth: { '2026-01': 2, '2026-02': 1 },
  });

  const rostered = countClippedLeaveDays(
    '2026-01-29',
    '2026-02-01',
    'Friday',
    new Set(['2026-01-30'])
  );
  assert.deepEqual(rostered, {
    total: 4,
    byMonth: { '2026-01': 3, '2026-02': 1 },
  });

  assert.deepEqual(countClippedLeaveDays('2026-02-05', '2026-02-01', 'Friday', null), {
    total: 0,
    byMonth: {},
  });
  assert.deepEqual(countClippedLeaveDays(null, '2026-02-01', 'Friday', null), {
    total: 0,
    byMonth: {},
  });
});

test('isHalfDayLeave detects type id 3 and explicit half_day_period', () => {
  assert.equal(isHalfDayLeave({ leave_type_id: 3, half_day_period: null }), true);
  assert.equal(isHalfDayLeave({ leave_type_id: 1, half_day_period: 'Morning' }), true);
  assert.equal(isHalfDayLeave({ leave_type_id: 2, half_day_period: '  ' }), false);
  assert.equal(isHalfDayLeave({ leave_type_id: 1, half_day_period: null }), false);
});

test('getLeaveSummaryReport enforces permissions and validates query parameters', async () => {
  const { ctrl: deniedCtrl, restore: restoreDenied } = loadControllerWithMocks({
    dbQuery: async () => ({ rows: [] }),
    resolvePermission: () => false,
  });
  try {
    const res = makeRes();
    await deniedCtrl.getLeaveSummaryReport({ user: { id: 1 }, query: {} }, res);
    assert.equal(res.statusCode, 403);
  } finally {
    restoreDenied();
  }

  const { ctrl, restore } = loadControllerWithMocks({
    dbQuery: async () => ({ rows: [] }),
    resolvePermission: (_user, perm) => perm === 'reports.view',
  });
  try {
    const cases = [
      { employee_id: 'abc' },
      { employee_id: '0' },
      { employee_id: '-5' },
      { status: 'Deleted' },
      { start_date: '2026-02-30', end_date: '2026-03-01' },
      { start_date: '2026-03-10', end_date: '2026-03-01' },
      { start_date: '2025-01-01', end_date: '2026-06-01' },
    ];
    for (const query of cases) {
      const res = makeRes();
      await ctrl.getLeaveSummaryReport({ user: { id: 1 }, query }, res);
      assert.equal(res.statusCode, 400, `Expected 400 for ${JSON.stringify(query)}`);
    }
  } finally {
    restore();
  }
});

test('getLeaveSummaryReport returns unified monthly attendance, late, work hours, roster bonus, department breakdown, and leave metrics', async () => {
  const calls = [];
  const { ctrl, restore } = loadControllerWithMocks({
    resolvePermission: (_user, perm) => perm === 'reports.view' || perm === 'system.all_access',
    dbQuery: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('FROM users') && sql.includes('WHERE LOWER(COALESCE(status')) {
        return {
          rows: [
            {
              id: 1,
              full_name: 'Badhon Das',
              employee_id: 'EMP-01',
              department: 'Technology',
              designation: 'Engineer',
              weekly_off: 'Friday',
              status: 'active',
              office_start_time: '09:00',
              office_end_time: '18:00',
              grace_period_minutes: 15,
              joining_date: '2024-01-01',
            },
            {
              id: 2,
              full_name: 'Abu Bakkar',
              employee_id: 'EMP-02',
              department: 'Technology',
              designation: 'Support',
              weekly_off: 'Friday',
              status: 'active',
              office_start_time: '09:00',
              office_end_time: '18:00',
              grace_period_minutes: 15,
              joining_date: '2026-02-02', // 2026-02-01 is pre-joining
            },
            {
              id: 3,
              full_name: 'Nusrat Jahan',
              employee_id: 'EMP-03',
              department: 'HR',
              designation: 'Executive',
              weekly_off: 'Friday',
              status: 'active',
              office_start_time: '09:00',
              office_end_time: '18:00',
              grace_period_minutes: 15,
              joining_date: '2025-01-01',
            },
          ],
        };
      }
      if (sql.includes('FROM leave_types')) {
        return {
          rows: [
            { id: 1, name: 'Casual', is_paid: true },
            { id: 2, name: 'Unpaid', is_paid: false },
            { id: 3, name: 'Half Day', is_paid: true },
            { id: 5, name: 'Weekend Leave', is_paid: true },
          ],
        };
      }
      if (sql.includes('FROM leave_requests lr') && sql.includes('JOIN users u')) {
        return {
          rows: [
            {
              id: 101,
              user_id: 1,
              leave_type_id: 1,
              start_date: '2026-02-01',
              end_date: '2026-02-01',
              half_day_period: null,
              reason: 'Family',
              status: 'Approved',
              applied_at: '2026-01-25',
              leave_type_name: 'Casual',
              is_paid: true,
              full_name: 'Badhon Das',
              employee_id: 'EMP-01',
              designation: 'Engineer',
              department: 'Technology',
              weekly_off: 'Friday',
              primary_approver_name: 'Lead',
              final_approver_name: 'Manager',
            },
            {
              id: 102,
              user_id: 2,
              leave_type_id: 5,
              start_date: '2026-02-03',
              end_date: '2026-02-03',
              half_day_period: null,
              reason: 'Comp off',
              status: 'Approved',
              applied_at: '2026-02-02',
              leave_type_name: 'Weekend Leave',
              is_paid: true,
              full_name: 'Abu Bakkar',
              employee_id: 'EMP-02',
              designation: 'Support',
              department: 'Technology',
              weekly_off: 'Friday',
              primary_approver_name: null,
              final_approver_name: 'Manager',
            },
          ],
        };
      }
      if (sql.includes('FROM attendance_daily_summary s')) {
        return {
          rows: [
            // Badhon: Sun Feb 1 Leave, Mon Feb 2 Present (540m), Tue Feb 3 Late (25m, Pending, early exit 15m, 480m), Wed Feb 4 Absent, Fri Feb 6 Weekend Duty (360m)
            { user_id: 1, date_str: '2026-02-02', status: 'Present', first_in: '2026-02-02T03:00:00Z', last_out: '2026-02-02T12:00:00Z', work_minutes: 540, late_minutes: 0, early_exit_minutes: 0, late_approval_status: null },
            { user_id: 1, date_str: '2026-02-03', status: 'Late', first_in: '2026-02-03T03:40:00Z', last_out: '2026-02-03T11:45:00Z', work_minutes: 480, late_minutes: 25, early_exit_minutes: 15, late_approval_status: 'Pending' },
            { user_id: 1, date_str: '2026-02-04', status: 'Absent', first_in: null, last_out: null, work_minutes: 0, late_minutes: 0, early_exit_minutes: 0, late_approval_status: null },
            { user_id: 1, date_str: '2026-02-05', status: 'Holiday', first_in: null, last_out: null, work_minutes: 0, late_minutes: 0, early_exit_minutes: 0, late_approval_status: null },
            { user_id: 1, date_str: '2026-02-06', status: 'Weekend Duty', first_in: '2026-02-06T03:30:00Z', last_out: '2026-02-06T09:30:00Z', work_minutes: 360, late_minutes: 0, early_exit_minutes: 0, late_approval_status: null },
            // Abu Bakkar: Feb 1 pre-joining, Feb 2 Present (615m -> +75m extra), Feb 3 Weekend Leave, Feb 4 Present (500m), Feb 5 Holiday
            { user_id: 2, date_str: '2026-02-02', status: 'Present', first_in: '2026-02-02T03:00:00Z', last_out: '2026-02-02T13:15:00Z', work_minutes: 615, late_minutes: 0, early_exit_minutes: 0, late_approval_status: null },
            { user_id: 2, date_str: '2026-02-04', status: 'Present', first_in: '2026-02-04T03:00:00Z', last_out: '2026-02-04T11:20:00Z', work_minutes: 500, late_minutes: 20, early_exit_minutes: 0, late_approval_status: 'Approved' },
            { user_id: 2, date_str: '2026-02-05', status: 'Holiday', first_in: null, last_out: null, work_minutes: 0, late_minutes: 0, early_exit_minutes: 0, late_approval_status: null },
          ],
        };
      }
      if (sql.includes('FROM weekend_duty_roster')) {
        return {
          rows: [
            { user_id: 1, duty_date: '2026-02-06', shift_start: '09:30', shift_end: '15:30' },
            { user_id: 2, duty_date: '2026-01-23', shift_start: '09:00', shift_end: '17:00' },
          ],
        };
      }
      if (sql.includes('FROM attendance_daily_summary') && sql.includes("status IN ('Weekend Duty', 'Overtime')")) {
        return { rows: [{ user_id: 1, duty_date: '2026-02-06' }] };
      }
      if (sql.includes('FROM leave_entitlements')) {
        return {
          rows: [
            { user_id: 1, leave_type_id: 1, total_days: '10' },
            { user_id: 1, leave_type_id: 5, total_days: '99' },
          ],
        };
      }
      if (sql.includes('FROM leave_requests lr') && sql.includes('lr.leave_type_id = $2::int')) {
        return {
          rows: [
            { user_id: 2, start_date: '2026-02-03', end_date: '2026-02-03', half_day_period: null, leave_type_id: 5, status: 'Approved' },
          ],
        };
      }
      return { rows: [] };
    },
  });

  try {
    const res = makeRes();
    await ctrl.getLeaveSummaryReport(
      {
        user: { id: 99 },
        query: {
          department: 'Technology',
          status: 'Approved',
          start_date: '2026-02-01',
          end_date: '2026-02-06',
        },
      },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.departments, ['HR', 'Technology']);
    assert.equal(res.body.summaryReport.length, 2);

    const badhon = res.body.summaryReport.find((r) => r.user_id === 1);
    assert.equal(badhon.working_days, 5);
    assert.equal(badhon.physical_present_days, 2); // Mon + Tue
    assert.equal(badhon.approved_paid_leave_days, 1); // Sun Casual
    assert.equal(badhon.holiday_days, 1); // Thu Holiday
    assert.equal(badhon.absent_days, 1); // Wed Absent
    assert.equal(badhon.late_count, 1);
    assert.equal(badhon.approved_late_count, 0);
    assert.equal(badhon.unapproved_late_count, 1);
    assert.equal(badhon.total_late_minutes, 25);
    assert.equal(badhon.pending_late_count, 1);
    assert.equal(badhon.early_exit_count, 1);
    assert.equal(badhon.total_early_exit_minutes, 15);
    assert.equal(badhon.total_work_minutes, 1380); // 540 + 480 + 360
    assert.equal(badhon.total_extra_work_minutes, 0); // none exceeded 540m shift
    assert.equal(badhon.weekend_duty_days, 1);
    assert.equal(badhon.roster_bonus_days, 2); // 1 * 2x
    assert.equal(badhon.net_balance_days, 1); // +2 - 1 absent - 0 unpaid
    assert.equal(badhon.attendance_rate, 80); // (2 + 1 + 1) / 5 = 80%
    assert.equal(badhon.quota_total, 10);
    assert.equal(badhon.weekend_leave_earned, 1);
    assert.equal(badhon.attendance_records.length, 6);
    assert.equal(badhon.attendance_records.every((r) => typeof r.extra_work_minutes === 'number'), true);

    const abu = res.body.summaryReport.find((r) => r.user_id === 2);
    assert.equal(abu.pre_joining_days, 1); // Feb 1 pre-joining
    assert.equal(abu.working_days, 4);
    assert.equal(abu.physical_present_days, 2);
    assert.equal(abu.approved_paid_leave_days, 1);
    assert.equal(abu.holiday_days, 1);
    assert.equal(abu.absent_days, 0);
    assert.equal(abu.attendance_rate, 100);
    assert.equal(abu.weekend_leave_earned, 1);
    assert.equal(abu.weekend_leave_used, 1);
    assert.equal(abu.weekend_leave_remaining, 0);
    assert.equal(abu.total_extra_work_minutes, 75);
    assert.equal(abu.approved_late_count, 1);
    assert.equal(abu.unapproved_late_count, 0);
    assert.equal(abu.net_balance_days, 0);

    assert.equal(res.body.summary.weekend_duty_days, 1);
    assert.equal(res.body.summary.roster_bonus_days, 2);
    assert.equal(res.body.summary.net_balance_days, 1);
    assert.equal(res.body.summary.total_extra_work_minutes, 75);
    assert.equal(res.body.summary.late_count, 1);
    assert.equal(res.body.summary.approved_late_count, 1);
    assert.equal(res.body.summary.unapproved_late_count, 1);
    assert.equal(res.body.summary.pending_late_count, 1);
    assert.equal(res.body.summary.working_days, 9);
    assert.equal(res.body.departmentBreakdown.length, 1);
    assert.equal(res.body.departmentBreakdown[0].department, 'Technology');
    assert.equal(res.body.departmentBreakdown[0].weekend_duty_days, 1);

    const mainCall = calls.find((c) => c.sql.includes('FROM leave_requests lr') && c.sql.includes('JOIN users u'));
    assert.ok(mainCall.sql.includes("TO_CHAR(lr.start_date, 'YYYY-MM-DD')"));
    assert.deepEqual(mainCall.params, ['Approved', 'Technology', '2026-02-01', '2026-02-06']);
  } finally {
    restore();
  }
});
