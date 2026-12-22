const MAX_MONEY = 9999999999.99;

const roundMoney = (value) =>
  Math.round((Number(value) || 0) * 100 + Number.EPSILON) / 100;

const parsePayrollMonth = (month) => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return null;
  return { year, monthNumber, monthStart: `${match[1]}-${match[2]}-01` };
};

const getCalendarDays = (year, monthNumber) =>
  new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

const isValidIsoDate = (dateStr) => {
  const value = String(dateStr || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= getCalendarDays(year, month);
};

const getMonthEnd = (monthStart) => {
  const [year, month] = String(monthStart).slice(0, 7).split('-').map(Number);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(
    getCalendarDays(year, month)
  ).padStart(2, '0')}`;
};

const formatUtcDate = (date) => {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getDateRange = (start, end) => {
  if (!isValidIsoDate(start) || !isValidIsoDate(end) || start > end) return [];
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  const cursor = new Date(Date.UTC(sy, sm - 1, sd, 12, 0, 0));
  const final = new Date(Date.UTC(ey, em - 1, ed, 12, 0, 0));
  const dates = [];
  while (cursor <= final) {
    dates.push(formatUtcDate(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
};

const normalizeMoneyValue = (value) => {
  if (typeof value === 'boolean' || value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > MAX_MONEY) return null;
  return roundMoney(number);
};

const getDhakaDateString = (date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

const getDhakaDayName = (dateString) => {
  const date = new Date(`${dateString}T12:00:00+06:00`);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    weekday: 'long',
  }).format(date);
};

const isFridayWeeklyOff = (dateString) =>
  getDhakaDayName(dateString).toLowerCase() === 'friday';

const buildLeaveMap = (
  leaveRows,
  monthStart,
  monthEnd,
  rosteredSet = new Set(),
  isWeeklyOffFn = isFridayWeeklyOff
) => {
  const leaveMap = {};
  for (const leave of leaveRows || []) {
    const start = String(leave.start_date || '').slice(0, 10);
    const end = String(leave.end_date || '').slice(0, 10);
    if (!isValidIsoDate(start) || !isValidIsoDate(end)) continue;
    const rangeStart = start > monthStart ? start : monthStart;
    const rangeEnd = end < monthEnd ? end : monthEnd;
    if (rangeStart > rangeEnd) continue;

    const isHalfDay =
      Number(leave.leave_type_id) === 3 ||
      Boolean(String(leave.half_day_period || '').trim());
    const value = isHalfDay ? 0.5 : 1;
    const key = leave.is_paid ? 'paid' : 'unpaid';

    for (const dateString of getDateRange(rangeStart, rangeEnd)) {
      if (isWeeklyOffFn(dateString) && !rosteredSet.has(dateString)) continue;
      leaveMap[dateString] ||= { paid: 0, unpaid: 0 };
      leaveMap[dateString][key] += value;
      // Cap overlapping leave entries on the same date at 1.0 day total
      // (prioritize paid portion so employees are never double-deducted).
      const cappedPaid = Math.min(1, leaveMap[dateString].paid);
      const cappedUnpaid = Math.min(
        Math.round(Math.max(0, 1 - cappedPaid) * 100) / 100,
        leaveMap[dateString].unpaid
      );
      leaveMap[dateString].paid = Math.round(cappedPaid * 100) / 100;
      leaveMap[dateString].unpaid = Math.round(cappedUnpaid * 100) / 100;
    }
  }
  return leaveMap;
};

// Each completed Friday roster duty pays 2 extra days:
// 1 day for the duty itself + 1 additional extra day.
const ROSTER_DUTY_EXTRA_DAYS_PER_DUTY = 2;

// Fixed 30-day month basis for per-day rate (regardless of 28/29/30/31 calendar days).
const PAYROLL_PER_DAY_DIVISOR = 30;

const calculatePayrollItem = ({
  grossSalary,
  calendarDays,
  perDayDivisor = PAYROLL_PER_DAY_DIVISOR,
  absentDays,
  unpaidLeaveDays,
  preJoiningDays = 0,
  weekendDutyDays = 0,
  rosterDutyMultiplier = ROSTER_DUTY_EXTRA_DAYS_PER_DUTY,
  taxDeduction,
  otherDeduction,
}) => {
  const gross = Math.max(0, Number(grossSalary) || 0);
  const divisor = Math.max(1, Number(perDayDivisor) || PAYROLL_PER_DAY_DIVISOR);
  const absent = Math.max(0, Number(absentDays) || 0);
  const unpaidLeave = Math.max(0, Number(unpaidLeaveDays) || 0);
  const preJoining = Math.max(0, Number(preJoiningDays) || 0);
  const dutyDays = Math.max(0, Number(weekendDutyDays) || 0);
  const multiplier = Math.max(0, Number.isFinite(Number(rosterDutyMultiplier)) ? Number(rosterDutyMultiplier) : ROSTER_DUTY_EXTRA_DAYS_PER_DUTY);
  const tax = Math.max(0, Number(taxDeduction) || 0);
  const other = Math.max(0, Number(otherDeduction) || 0);
  const grossRounded = roundMoney(gross);
  const perDay = gross / divisor;
  const dutyDaysRounded = Math.round(dutyDays * 10) / 10;
  const bonusDaysRounded = Math.round(dutyDaysRounded * multiplier * 10) / 10;
  const weekendDutyBonusRounded = roundMoney(perDay * bonusDaysRounded);
  const deductibleDays = Math.min(divisor, absent + unpaidLeave + preJoining);
  const unpaidRounded = Math.min(grossRounded, roundMoney(perDay * deductibleDays));
  const taxRounded = roundMoney(tax);
  const otherRounded = roundMoney(other);
  const netSalary = roundMoney(
    Math.max(0, grossRounded + weekendDutyBonusRounded - unpaidRounded - taxRounded - otherRounded)
  );

  return {
    gross_salary: grossRounded,
    per_day_salary: roundMoney(perDay),
    per_day_divisor: divisor,
    weekend_duty_days: dutyDaysRounded,
    roster_duty_bonus_days: bonusDaysRounded,
    roster_duty_multiplier: multiplier,
    weekend_duty_bonus: weekendDutyBonusRounded,
    unpaid_deduction: unpaidRounded,
    tax_deduction: taxRounded,
    other_deduction: otherRounded,
    net_salary: netSalary,
  };
};

/**
 * Allocate paid leave, unpaid leave, present, and absent fractions for a day
 * that has an approved leave entry. For a half-day leave (0.5 covered), the
 * remaining 0.5 day counts as present if the employee punched/worked, or absent
 * once the day has passed with no punch.
 */
const evaluateLeaveDayAllocation = (leave, attendance, dateString, todayStr) => {
  const rawPaid = Math.max(0, Number(leave?.paid || 0));
  const rawUnpaid = Math.max(0, Number(leave?.unpaid || 0));
  const paid = Math.round(Math.min(1, rawPaid) * 100) / 100;
  const unpaid = Math.round(Math.min(Math.max(0, 1 - paid), rawUnpaid) * 100) / 100;
  let present = paid;
  let absent = 0;

  const covered = Math.min(1, paid + unpaid);
  const remaining = Math.round(Math.max(0, 1 - covered) * 100) / 100;
  if (remaining > 0) {
    const status = attendance?.status || null;
    const hasPunch = Boolean(attendance?.first_in);
    const workedOtherHalf =
      hasPunch ||
      ['Present', 'Late', 'Weekend Duty', 'Overtime', 'Holiday'].includes(status);
    if (workedOtherHalf) {
      present += remaining;
    } else if (!todayStr || dateString < todayStr) {
      absent += remaining;
    }
  }

  return {
    paidLeaveDays: paid,
    unpaidLeaveDays: unpaid,
    presentDays: Math.round(present * 100) / 100,
    absentDays: Math.round(absent * 100) / 100,
  };
};

module.exports = {
  MAX_MONEY,
  PAYROLL_PER_DAY_DIVISOR,
  ROSTER_DUTY_EXTRA_DAYS_PER_DUTY,
  parsePayrollMonth,
  getCalendarDays,
  isValidIsoDate,
  getMonthEnd,
  getDateRange,
  normalizeMoneyValue,
  getDhakaDateString,
  getDhakaDayName,
  isFridayWeeklyOff,
  buildLeaveMap,
  calculatePayrollItem,
  evaluateLeaveDayAllocation,
  roundMoney,
};
