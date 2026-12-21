const roundMoney = (value) =>
  Math.round((Number(value) || 0) * 100 + Number.EPSILON) / 100;

const parsePayrollMonth = (month) => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return null;
  return { year, monthNumber, monthStart: `${match[1]}-${match[2]}-01` };
};

const getCalendarDays = (year, monthNumber) =>
  new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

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

const calculatePayrollItem = ({
  grossSalary,
  calendarDays,
  absentDays,
  unpaidLeaveDays,
  taxDeduction,
  otherDeduction,
}) => {
  const gross = Math.max(0, Number(grossSalary) || 0);
  const days = Math.max(1, Number(calendarDays) || 1);
  const absent = Math.max(0, Number(absentDays) || 0);
  const unpaidLeave = Math.max(0, Number(unpaidLeaveDays) || 0);
  const tax = Math.max(0, Number(taxDeduction) || 0);
  const other = Math.max(0, Number(otherDeduction) || 0);
  const perDay = gross / days;
  const unpaidDeduction = perDay * (absent + unpaidLeave);
  const netSalary = Math.max(0, gross - unpaidDeduction - tax - other);

  return {
    gross_salary: roundMoney(gross),
    per_day_salary: roundMoney(perDay),
    unpaid_deduction: roundMoney(unpaidDeduction),
    tax_deduction: roundMoney(tax),
    other_deduction: roundMoney(other),
    net_salary: roundMoney(netSalary),
  };
};

/**
 * Allocate paid leave, unpaid leave, present, and absent fractions for a day
 * that has an approved leave entry. For a half-day leave (0.5 covered), the
 * remaining 0.5 day counts as present if the employee punched/worked, or absent
 * once the day has passed with no punch.
 */
const evaluateLeaveDayAllocation = (leave, attendance, dateString, todayStr) => {
  const paid = Math.max(0, Number(leave?.paid || 0));
  const unpaid = Math.max(0, Number(leave?.unpaid || 0));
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
    presentDays: present,
    absentDays: absent,
  };
};

module.exports = {
  parsePayrollMonth,
  getCalendarDays,
  getDhakaDateString,
  getDhakaDayName,
  calculatePayrollItem,
  evaluateLeaveDayAllocation,
  roundMoney,
};
