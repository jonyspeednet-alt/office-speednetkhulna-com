const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parsePayrollMonth,
  getCalendarDays,
  isValidIsoDate,
  getMonthEnd,
  getDateRange,
  normalizeMoneyValue,
  buildLeaveMap,
  evaluateLeaveDayAllocation,
  calculatePayrollItem,
} = require('../utilities/payrollCalculation');

test('payroll month parsing and calendar-day count', () => {
  assert.deepEqual(parsePayrollMonth('2026-12'), {
    year: 2026,
    monthNumber: 12,
    monthStart: '2026-12-01',
  });
  assert.equal(parsePayrollMonth('2026-13'), null);
  assert.equal(getCalendarDays(2026, 12), 31);
  assert.equal(getMonthEnd('2026-02-01'), '2026-02-28');
  assert.equal(getMonthEnd('2024-02-01'), '2024-02-29');
});

test('isValidIsoDate rejects impossible calendar dates', () => {
  assert.equal(isValidIsoDate('2026-12-01'), true);
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2026-02-29'), false);
  assert.equal(isValidIsoDate('2026-02-31'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  assert.equal(isValidIsoDate(''), false);
});

test('getDateRange handles boundaries safely and returns empty for reversed ranges', () => {
  assert.deepEqual(getDateRange('2026-12-30', '2027-01-02'), [
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
  ]);
  assert.deepEqual(getDateRange('2027-01-01', '2026-12-22'), []);
});

test('normalizeMoneyValue strictly rejects invalid inputs', () => {
  assert.equal(normalizeMoneyValue(0), 0);
  assert.equal(normalizeMoneyValue('1234.567'), 1234.57);
  assert.equal(normalizeMoneyValue(''), null);
  assert.equal(normalizeMoneyValue(null), null);
  assert.equal(normalizeMoneyValue(true), null);
  assert.equal(normalizeMoneyValue(false), null);
  assert.equal(normalizeMoneyValue(-10), null);
  assert.equal(normalizeMoneyValue(Number.NaN), null);
  assert.equal(normalizeMoneyValue(1e12), null);
});

test('buildLeaveMap handles half_day_period, Friday roster, and caps overlapping leaves', () => {
  const leaveRows = [
    // 2026-12-04 is Friday (skipped unless rostered), 2026-12-05 is Saturday
    { start_date: '2026-12-04', end_date: '2026-12-05', leave_type_id: 1, half_day_period: null, is_paid: true },
    // Overlapping unpaid leave on 2026-12-05 must NOT exceed 1.0 total day
    { start_date: '2026-12-05', end_date: '2026-12-05', leave_type_id: 4, half_day_period: null, is_paid: false },
    // Half-day detected by half_day_period even if leave_type_id !== 3
    { start_date: '2026-12-06', end_date: '2026-12-06', leave_type_id: 1, half_day_period: 'Morning', is_paid: true },
  ];
  const map = buildLeaveMap(leaveRows, '2026-12-01', '2026-12-31', new Set());
  assert.equal(map['2026-12-04'], undefined);
  assert.deepEqual(map['2026-12-05'], { paid: 1, unpaid: 0 });
  assert.deepEqual(map['2026-12-06'], { paid: 0.5, unpaid: 0 });

  // Rostered Friday keeps leave entry
  const rosteredMap = buildLeaveMap(leaveRows, '2026-12-01', '2026-12-31', new Set(['2026-12-04']));
  assert.deepEqual(rosteredMap['2026-12-04'], { paid: 1, unpaid: 0 });
});

test('evaluateLeaveDayAllocation caps overlapping paid and unpaid fractions at 1.0 day', () => {
  assert.deepEqual(
    evaluateLeaveDayAllocation({ paid: 1, unpaid: 1 }, null, '2026-12-05', '2026-12-21'),
    { paidLeaveDays: 1, unpaidLeaveDays: 0, presentDays: 1, absentDays: 0 }
  );
  assert.deepEqual(
    evaluateLeaveDayAllocation({ paid: 0.5, unpaid: 1 }, null, '2026-12-05', '2026-12-21'),
    { paidLeaveDays: 0.5, unpaidLeaveDays: 0.5, presentDays: 0.5, absentDays: 0 }
  );
});

test('calendar-day payroll deducts absent, unpaid leave, and pre-joining days', () => {
  const result = calculatePayrollItem({
    grossSalary: 30000,
    calendarDays: 30,
    absentDays: 2,
    unpaidLeaveDays: 1,
    taxDeduction: 500,
    otherDeduction: 100,
  });

  assert.equal(result.gross_salary, 30000);
  assert.equal(result.per_day_salary, 1000);
  assert.equal(result.unpaid_deduction, 3000);
  assert.equal(result.net_salary, 26400);

  const midMonth = calculatePayrollItem({
    grossSalary: 30000,
    calendarDays: 30,
    absentDays: 0,
    unpaidLeaveDays: 0,
    preJoiningDays: 10,
    taxDeduction: 0,
    otherDeduction: 0,
  });
  assert.equal(midMonth.unpaid_deduction, 10000);
  assert.equal(midMonth.net_salary, 20000);
});

test('payroll clamps invalid negative inputs and excess deductible days', () => {
  const result = calculatePayrollItem({
    grossSalary: -100,
    calendarDays: 0,
    absentDays: -2,
    unpaidLeaveDays: -1,
    taxDeduction: -50,
    otherDeduction: -20,
  });

  assert.equal(result.gross_salary, 0);
  assert.equal(result.net_salary, 0);

  const clamped = calculatePayrollItem({
    grossSalary: 30000,
    calendarDays: 30,
    absentDays: 20,
    unpaidLeaveDays: 20,
    taxDeduction: 0,
    otherDeduction: 0,
  });
  assert.equal(clamped.unpaid_deduction, 30000);
  assert.equal(clamped.net_salary, 0);
});

test('exact paisa reconciliation across non-evenly-divisible salaries', () => {
  for (const absent of [0, 1, 2, 3, 7, 10, 15, 31]) {
    const result = calculatePayrollItem({
      grossSalary: 25000.33,
      calendarDays: 31,
      absentDays: absent,
      unpaidLeaveDays: 0,
      taxDeduction: 123.45,
      otherDeduction: 67.89,
    });
    const reconciled = Math.max(
      0,
      Math.round(
        (result.gross_salary -
          result.unpaid_deduction -
          result.tax_deduction -
          result.other_deduction) *
          100
      ) / 100
    );
    assert.equal(result.net_salary, reconciled);
  }
});

test('Friday roster duty adds 2 extra days per completed duty (duty day + 1 extra day)', () => {
  const single = calculatePayrollItem({
    grossSalary: 3000,
    calendarDays: 30,
    absentDays: 0,
    unpaidLeaveDays: 0,
    weekendDutyDays: 1,
    taxDeduction: 0,
    otherDeduction: 0,
  });
  assert.equal(single.per_day_salary, 100);
  assert.equal(single.weekend_duty_days, 1);
  assert.equal(single.roster_duty_bonus_days, 2);
  assert.equal(single.weekend_duty_bonus, 200);
  assert.equal(single.net_salary, 3200);

  const twoDutiesWithDeduction = calculatePayrollItem({
    grossSalary: 30000,
    calendarDays: 30,
    absentDays: 1,
    unpaidLeaveDays: 0,
    weekendDutyDays: 2,
    taxDeduction: 500,
    otherDeduction: 0,
  });
  assert.equal(twoDutiesWithDeduction.roster_duty_bonus_days, 4);
  assert.equal(twoDutiesWithDeduction.weekend_duty_bonus, 4000);
  assert.equal(twoDutiesWithDeduction.unpaid_deduction, 1000);
  assert.equal(twoDutiesWithDeduction.net_salary, 32500);

  // Missing salary or negative duty count stays safe at 0
  const zeroSalary = calculatePayrollItem({
    grossSalary: 0,
    calendarDays: 31,
    weekendDutyDays: 2,
  });
  assert.equal(zeroSalary.weekend_duty_bonus, 0);
  assert.equal(zeroSalary.net_salary, 0);

  const negativeDuty = calculatePayrollItem({
    grossSalary: 3100,
    calendarDays: 31,
    weekendDutyDays: -2,
  });
  assert.equal(negativeDuty.weekend_duty_days, 0);
  assert.equal(negativeDuty.weekend_duty_bonus, 0);
  assert.equal(negativeDuty.net_salary, 3100);
});

test('exact paisa reconciliation holds with Friday roster duty bonus', () => {
  for (const duties of [0, 1, 2, 3, 4]) {
    const result = calculatePayrollItem({
      grossSalary: 25000.33,
      calendarDays: 31,
      absentDays: 2,
      unpaidLeaveDays: 1,
      weekendDutyDays: duties,
      taxDeduction: 123.45,
      otherDeduction: 67.89,
    });
    const reconciled = Math.max(
      0,
      Math.round(
        (result.gross_salary +
          result.weekend_duty_bonus -
          result.unpaid_deduction -
          result.tax_deduction -
          result.other_deduction) *
          100
      ) / 100
    );
    assert.equal(result.net_salary, reconciled);
  }
});

test('fixed 30-day per-day rate applies identically for 28, 29, 30, and 31-day months', () => {
  for (const calDays of [28, 29, 30, 31]) {
    const res = calculatePayrollItem({
      grossSalary: 3000,
      calendarDays: calDays,
      absentDays: 7,
      unpaidLeaveDays: 0,
      weekendDutyDays: 2,
      taxDeduction: 0,
      otherDeduction: 0,
    });
    assert.equal(res.per_day_divisor, 30);
    assert.equal(res.per_day_salary, 100);
    assert.equal(res.roster_duty_bonus_days, 4);
    assert.equal(res.weekend_duty_bonus, 400);
    assert.equal(res.unpaid_deduction, 700);
    assert.equal(res.net_salary, 2700);
  }

  // 31 absent days in a 31-day month must NOT deduct more than Gross Salary
  const fullAbsent = calculatePayrollItem({
    grossSalary: 3000,
    calendarDays: 31,
    absentDays: 31,
    unpaidLeaveDays: 0,
  });
  assert.equal(fullAbsent.unpaid_deduction, 3000);
  assert.equal(fullAbsent.net_salary, 0);
});


