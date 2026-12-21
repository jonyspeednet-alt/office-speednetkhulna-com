const test = require('node:test');
const assert = require('node:assert/strict');

const {
  resolveGraceMinutes,
  resolveEffectiveShiftStart,
  resolveEffectiveShiftEnd,
  calculateNetLateMinutes,
  resolveDisplayLateMinutes,
  resolveDisplayAttendance
} = require('../utilities/attendanceCalculator');

test('resolveGraceMinutes preserves zero and falls back cleanly', () => {
  assert.equal(resolveGraceMinutes(0, 10), 0);
  assert.equal(resolveGraceMinutes('0', 10), 0);
  assert.equal(resolveGraceMinutes(15, 10), 15);
  assert.equal(resolveGraceMinutes(null, 12), 12);
  assert.equal(resolveGraceMinutes(undefined, 10), 10);
  assert.equal(resolveGraceMinutes('', 8), 8);
  assert.equal(resolveGraceMinutes(-5, 10), 10);
});

test('calculateNetLateMinutes subtracts grace period from gross late minutes', () => {
  // Shift 09:30, grace 10
  assert.equal(
    calculateNetLateMinutes('2026-12-20T09:30:00+06:00', '2026-12-20', '09:30:00', 10),
    0
  );
  assert.equal(
    calculateNetLateMinutes('2026-12-20T09:40:00+06:00', '2026-12-20', '09:30:00', 10),
    0
  );
  assert.equal(
    calculateNetLateMinutes('2026-12-20T09:40:59+06:00', '2026-12-20', '09:30:00', 10),
    0
  );
  // 11 minutes past shift start with 10 min grace = 1 minute net late
  assert.equal(
    calculateNetLateMinutes('2026-12-20T09:41:00+06:00', '2026-12-20', '09:30:00', 10),
    1
  );
  // 30 minutes past shift start with 10 min grace = 20 minutes net late
  assert.equal(
    calculateNetLateMinutes('2026-12-20T10:00:00+06:00', '2026-12-20', '09:30:00', 10),
    20
  );
  // Custom grace 15
  assert.equal(
    calculateNetLateMinutes('2026-12-20T09:46:00+06:00', '2026-12-20', '09:30:00', 15),
    1
  );
  // Zero grace
  assert.equal(
    calculateNetLateMinutes('2026-12-20T09:35:00+06:00', '2026-12-20', '09:30:00', 0),
    5
  );
});

test('calculateNetLateMinutes handles overnight shift punches', () => {
  assert.equal(
    calculateNetLateMinutes('2026-12-20T22:11:00+06:00', '2026-12-20', '22:00:00', 10),
    1
  );
  assert.equal(
    calculateNetLateMinutes('2026-12-21T00:10:00+06:00', '2026-12-20', '22:00:00', 10),
    120
  );
});

test('resolveEffectiveShiftStart and resolveEffectiveShiftEnd adjust for half-day leaves', () => {
  assert.equal(resolveEffectiveShiftStart('09:30:00', '19:30:00', 'Morning'), '14:30:00');
  assert.equal(resolveEffectiveShiftStart('09:30:00', '19:30:00', 'Evening'), '09:30:00');
  assert.equal(resolveEffectiveShiftStart('09:30:00', '19:30:00', null), '09:30:00');
  assert.equal(resolveEffectiveShiftEnd('09:30:00', '19:30:00', 'Evening'), '14:30:00');
  assert.equal(resolveEffectiveShiftEnd('09:30:00', '19:30:00', 'Morning'), '19:30:00');
  assert.equal(resolveEffectiveShiftStart('22:00:00', '08:00:00', 'Morning'), '03:00:00');
});

test('resolveDisplayLateMinutes handles both legacy and new rows without double subtraction', () => {
  // Old DB row saved with gross 11 minutes
  assert.equal(
    resolveDisplayLateMinutes({
      storedLateMinutes: 11,
      firstIn: '2026-12-20T09:41:00+06:00',
      dateStr: '2026-12-20',
      shiftStartStr: '09:30:00',
      graceMinutes: 10,
      status: 'Late'
    }),
    1
  );

  // New DB row saved with net 1 minute -> must STILL return 1, not 0
  assert.equal(
    resolveDisplayLateMinutes({
      storedLateMinutes: 1,
      firstIn: '2026-12-20T09:41:00+06:00',
      dateStr: '2026-12-20',
      shiftStartStr: '09:30:00',
      graceMinutes: 10,
      status: 'Late'
    }),
    1
  );

  // Uses fallback grace when user grace is null
  assert.equal(
    resolveDisplayLateMinutes({
      storedLateMinutes: 11,
      firstIn: '2026-12-20T09:41:00+06:00',
      dateStr: '2026-12-20',
      shiftStartStr: '09:30:00',
      graceMinutes: null,
      fallbackGraceMinutes: 10,
      status: 'Absent'
    }),
    1
  );

  // Preserves Weekend = 0, Leave = 0, and stored 0 = 0
  assert.equal(
    resolveDisplayLateMinutes({
      storedLateMinutes: 11,
      firstIn: '2026-12-20T09:41:00+06:00',
      dateStr: '2026-12-20',
      shiftStartStr: '09:30:00',
      graceMinutes: 10,
      status: 'Weekend'
    }),
    0
  );
  assert.equal(
    resolveDisplayLateMinutes({
      storedLateMinutes: 11,
      firstIn: '2026-12-20T09:41:00+06:00',
      dateStr: '2026-12-20',
      shiftStartStr: '09:30:00',
      graceMinutes: 10,
      status: 'Leave'
    }),
    0
  );
  assert.equal(
    resolveDisplayLateMinutes({
      storedLateMinutes: 0,
      firstIn: '2026-12-20T09:41:00+06:00',
      dateStr: '2026-12-20',
      shiftStartStr: '09:30:00',
      graceMinutes: 10,
      status: 'Present'
    }),
    0
  );

  // Falls back to stored value if firstIn is unavailable
  assert.equal(
    resolveDisplayLateMinutes({
      storedLateMinutes: 5,
      firstIn: null,
      dateStr: '2026-12-20',
      shiftStartStr: '09:30:00',
      graceMinutes: 10,
      status: 'Late'
    }),
    5
  );
});

const { evaluateLeaveDayAllocation } = require('../utilities/payrollCalculation');

test('resolveDisplayAttendance fixes Morning half-day leave approved after punch (Dec 6 case)', () => {
  // Exact scenario: shift 09:30–19:30, grace 10, punched 13:51:03, Morning half-day approved later
  assert.deepEqual(
    resolveDisplayAttendance({
      storedLateMinutes: 261,
      firstIn: '2026-12-06T13:51:03+06:00',
      dateStr: '2026-12-06',
      shiftStartStr: '09:30:00',
      shiftEndStr: '19:30:00',
      graceMinutes: 10,
      status: 'Present',
      lateApprovalStatus: 'Approved',
      halfDayPeriod: 'Morning',
      isManuallyAdjusted: false,
      todayStr: '2026-12-21'
    }),
    {
      status: 'Half-Day',
      late_minutes: 0,
      late_approval_status: null,
      half_day_no_punch: false
    }
  );

  // If employee arrives late even past the 2nd-half start (14:45 vs 14:30, grace 10 -> 5m net late)
  assert.deepEqual(
    resolveDisplayAttendance({
      storedLateMinutes: 315,
      firstIn: '2026-12-06T14:45:00+06:00',
      dateStr: '2026-12-06',
      shiftStartStr: '09:30:00',
      shiftEndStr: '19:30:00',
      graceMinutes: 10,
      status: 'Half-Day',
      lateApprovalStatus: null,
      halfDayPeriod: 'Morning',
      isManuallyAdjusted: false,
      todayStr: '2026-12-21'
    }),
    {
      status: 'Half-Day',
      late_minutes: 5,
      late_approval_status: null,
      half_day_no_punch: false
    }
  );

  // Evening half-day leave still checks morning shift start (09:30 + 10m grace)
  assert.deepEqual(
    resolveDisplayAttendance({
      storedLateMinutes: 25,
      firstIn: '2026-12-06T09:55:00+06:00',
      dateStr: '2026-12-06',
      shiftStartStr: '09:30:00',
      shiftEndStr: '19:30:00',
      graceMinutes: 10,
      status: 'Half-Day',
      lateApprovalStatus: null,
      halfDayPeriod: 'Evening',
      isManuallyAdjusted: false,
      todayStr: '2026-12-21'
    }),
    {
      status: 'Half-Day',
      late_minutes: 15,
      late_approval_status: null,
      half_day_no_punch: false
    }
  );

  // Past half-day leave with NO punch at all (legacy Leave row) -> Half-Day + half_day_no_punch: true
  assert.deepEqual(
    resolveDisplayAttendance({
      storedLateMinutes: 0,
      firstIn: null,
      dateStr: '2026-11-29',
      shiftStartStr: '09:30:00',
      shiftEndStr: '19:30:00',
      graceMinutes: 10,
      status: 'Leave',
      lateApprovalStatus: null,
      halfDayPeriod: 'Morning',
      isManuallyAdjusted: false,
      todayStr: '2026-12-21'
    }),
    {
      status: 'Half-Day',
      late_minutes: 0,
      late_approval_status: null,
      half_day_no_punch: true
    }
  );

  // Same-day half-day leave with no punch yet -> do NOT flag absent mid-day
  assert.deepEqual(
    resolveDisplayAttendance({
      storedLateMinutes: 0,
      firstIn: null,
      dateStr: '2026-12-21',
      shiftStartStr: '09:30:00',
      shiftEndStr: '19:30:00',
      graceMinutes: 10,
      status: 'Half-Day',
      lateApprovalStatus: null,
      halfDayPeriod: 'Morning',
      isManuallyAdjusted: false,
      todayStr: '2026-12-21'
    }),
    {
      status: 'Half-Day',
      late_minutes: 0,
      late_approval_status: null,
      half_day_no_punch: false
    }
  );

  // Respects manual admin override
  assert.deepEqual(
    resolveDisplayAttendance({
      storedLateMinutes: 261,
      firstIn: '2026-12-06T13:51:03+06:00',
      dateStr: '2026-12-06',
      shiftStartStr: '09:30:00',
      shiftEndStr: '19:30:00',
      graceMinutes: 10,
      status: 'Present',
      lateApprovalStatus: 'Approved',
      halfDayPeriod: 'Morning',
      isManuallyAdjusted: true,
      todayStr: '2026-12-21'
    }),
    {
      status: 'Present',
      late_minutes: 0,
      late_approval_status: 'Approved',
      half_day_no_punch: false
    }
  );
});

test('evaluateLeaveDayAllocation handles full-day and half-day leaves with or without punches', () => {
  // Full-day paid & unpaid
  assert.deepEqual(
    evaluateLeaveDayAllocation({ paid: 1, unpaid: 0 }, null, '2026-12-01', '2026-12-21'),
    { paidLeaveDays: 1, unpaidLeaveDays: 0, presentDays: 1, absentDays: 0 }
  );
  assert.deepEqual(
    evaluateLeaveDayAllocation({ paid: 0, unpaid: 1 }, null, '2026-12-01', '2026-12-21'),
    { paidLeaveDays: 0, unpaidLeaveDays: 1, presentDays: 0, absentDays: 0 }
  );

  // Paid half-day + punched in other half (0.5 leave + 0.5 present, 0 absent)
  assert.deepEqual(
    evaluateLeaveDayAllocation(
      { paid: 0.5, unpaid: 0 },
      { status: 'Half-Day', first_in: '2026-12-06T13:51:03+06:00' },
      '2026-12-06',
      '2026-12-21'
    ),
    { paidLeaveDays: 0.5, unpaidLeaveDays: 0, presentDays: 1, absentDays: 0 }
  );

  // Paid half-day + NO punch on past day (0.5 leave + 0.5 absent!)
  assert.deepEqual(
    evaluateLeaveDayAllocation(
      { paid: 0.5, unpaid: 0 },
      { status: 'Leave', first_in: null },
      '2026-11-29',
      '2026-12-21'
    ),
    { paidLeaveDays: 0.5, unpaidLeaveDays: 0, presentDays: 0.5, absentDays: 0.5 }
  );

  // Unpaid half-day + NO punch on past day (0.5 unpaid + 0.5 absent)
  assert.deepEqual(
    evaluateLeaveDayAllocation(
      { paid: 0, unpaid: 0.5 },
      null,
      '2026-11-29',
      '2026-12-21'
    ),
    { paidLeaveDays: 0, unpaidLeaveDays: 0.5, presentDays: 0, absentDays: 0.5 }
  );

  // Paid half-day + NO punch on TODAY (no mid-day deduction yet)
  assert.deepEqual(
    evaluateLeaveDayAllocation(
      { paid: 0.5, unpaid: 0 },
      null,
      '2026-12-21',
      '2026-12-21'
    ),
    { paidLeaveDays: 0.5, unpaidLeaveDays: 0, presentDays: 0.5, absentDays: 0 }
  );

  // Paid half-day + admin manually marked Present (no punch)
  assert.deepEqual(
    evaluateLeaveDayAllocation(
      { paid: 0.5, unpaid: 0 },
      { status: 'Present', first_in: null },
      '2026-12-05',
      '2026-12-21'
    ),
    { paidLeaveDays: 0.5, unpaidLeaveDays: 0, presentDays: 1, absentDays: 0 }
  );
});
