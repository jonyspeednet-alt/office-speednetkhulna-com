import ExcelJS from 'exceljs';

const safeExcelCell = (raw) => {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number' || typeof raw === 'boolean') return raw;
  const str = typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
};

const toNum = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const exportPayrollExcel = async (items = [], { month = '', status = 'Preview' } = {}) => {
  const workbook = new ExcelJS.Workbook();
  const sheetName = `Payroll ${month || ''}`.trim().slice(0, 31) || 'Payroll';
  const sheet = workbook.addWorksheet(sheetName);

  sheet.columns = [
    { header: 'Employee ID', key: 'employee_id', width: 14 },
    { header: 'Full Name', key: 'full_name', width: 24 },
    { header: 'Department', key: 'department', width: 18 },
    { header: 'Designation', key: 'designation', width: 20 },
    { header: 'Calendar Days', key: 'calendar_days', width: 14 },
    { header: 'Working Days', key: 'working_days', width: 13 },
    { header: 'Present Days', key: 'present_days', width: 13 },
    { header: 'Paid Leave', key: 'paid_leave_days', width: 12 },
    { header: 'Unpaid Leave', key: 'unpaid_leave_days', width: 13 },
    { header: 'Absent Days', key: 'absent_days', width: 12 },
    { header: 'Pre-Join Days', key: 'pre_joining_days', width: 13 },
    { header: 'Gross Salary', key: 'gross_salary', width: 15 },
    { header: 'Per Day Salary', key: 'per_day_salary', width: 15 },
    { header: 'Roster Duty Days', key: 'weekend_duty_days', width: 15 },
    { header: 'Bonus Days (2x)', key: 'roster_duty_bonus_days', width: 14 },
    { header: 'Roster Duty Bonus', key: 'weekend_duty_bonus', width: 16 },
    { header: 'Roster Duty Dates', key: 'weekend_duty_dates', width: 24 },
    { header: 'Unpaid Deduction', key: 'unpaid_deduction', width: 16 },
    { header: 'Tax Deduction', key: 'tax_deduction', width: 14 },
    { header: 'Other Deduction', key: 'other_deduction', width: 15 },
    { header: 'Total Deductions', key: 'total_deductions', width: 16 },
    { header: 'Net Salary', key: 'net_salary', width: 15 },
    { header: 'Salary Status', key: 'salary_status', width: 14 },
  ];

  // Title banner
  sheet.insertRow(1, [`Monthly Payroll — ${month} (${status})`]);
  sheet.mergeCells(1, 1, 1, sheet.columns.length);
  const titleCell = sheet.getCell(1, 1);
  titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C5C' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(1).height = 24;

  // Header row (now row 2)
  const headerRow = sheet.getRow(2);
  headerRow.font = { bold: true, color: { argb: 'FF102A43' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  headerRow.alignment = { vertical: 'middle' };

  const totals = {
    gross: 0,
    rosterDutyDays: 0,
    rosterBonusDays: 0,
    rosterBonus: 0,
    unpaidDed: 0,
    taxDed: 0,
    otherDed: 0,
    totalDed: 0,
    net: 0,
    present: 0,
    paidLeave: 0,
    unpaidLeave: 0,
    absent: 0,
    preJoin: 0,
  };

  for (const item of items) {
    const gross = toNum(item.gross_salary);
    const rosterDutyDays = toNum(item.weekend_duty_days ?? item.details?.weekend_duty_days);
    const rosterBonus = toNum(item.weekend_duty_bonus ?? item.details?.weekend_duty_bonus);
    const rosterBonusDays = rosterBonus > 0
      ? toNum(item.details?.roster_duty_bonus_days ?? rosterDutyDays * (toNum(item.details?.roster_duty_multiplier) || 2))
      : 0;
    const rosterDates = Array.isArray(item.details?.weekend_duty_dates)
      ? item.details.weekend_duty_dates.join(', ')
      : '';
    const unpaidDed = toNum(item.unpaid_deduction);
    const taxDed = toNum(item.tax_deduction);
    const otherDed = toNum(item.other_deduction);
    const totalDed = unpaidDed + taxDed + otherDed;
    const net = toNum(item.net_salary);
    const preJoin = toNum(item.details?.pre_joining_days);

    totals.gross += gross;
    totals.rosterDutyDays += rosterBonus > 0 ? rosterDutyDays : 0;
    totals.rosterBonusDays += rosterBonusDays;
    totals.rosterBonus += rosterBonus;
    totals.unpaidDed += unpaidDed;
    totals.taxDed += taxDed;
    totals.otherDed += otherDed;
    totals.totalDed += totalDed;
    totals.net += net;
    totals.present += toNum(item.present_days);
    totals.paidLeave += toNum(item.paid_leave_days);
    totals.unpaidLeave += toNum(item.unpaid_leave_days);
    totals.absent += toNum(item.absent_days);
    totals.preJoin += preJoin;

    sheet.addRow({
      employee_id: safeExcelCell(item.employee_id || ''),
      full_name: safeExcelCell(item.full_name || ''),
      department: safeExcelCell(item.department || ''),
      designation: safeExcelCell(item.designation || ''),
      calendar_days: toNum(item.calendar_days),
      working_days: toNum(item.working_days),
      present_days: toNum(item.present_days),
      paid_leave_days: toNum(item.paid_leave_days),
      unpaid_leave_days: toNum(item.unpaid_leave_days),
      absent_days: toNum(item.absent_days),
      pre_joining_days: preJoin,
      gross_salary: gross,
      per_day_salary: toNum(item.per_day_salary),
      weekend_duty_days: rosterBonus > 0 ? rosterDutyDays : 0,
      roster_duty_bonus_days: rosterBonusDays,
      weekend_duty_bonus: rosterBonus,
      weekend_duty_dates: safeExcelCell(rosterDates),
      unpaid_deduction: unpaidDed,
      tax_deduction: taxDed,
      other_deduction: otherDed,
      total_deductions: totalDed,
      net_salary: net,
      salary_status: safeExcelCell(item.details?.missing_salary ? 'Missing Salary' : status),
    });
  }

  // Totals row
  const totalRow = sheet.addRow({
    employee_id: 'TOTAL',
    full_name: `${items.length} employee(s)`,
    present_days: Number(totals.present.toFixed(1)),
    paid_leave_days: Number(totals.paidLeave.toFixed(1)),
    unpaid_leave_days: Number(totals.unpaidLeave.toFixed(1)),
    absent_days: Number(totals.absent.toFixed(1)),
    pre_joining_days: Number(totals.preJoin.toFixed(1)),
    gross_salary: Number(totals.gross.toFixed(2)),
    weekend_duty_days: Number(totals.rosterDutyDays.toFixed(1)),
    roster_duty_bonus_days: Number(totals.rosterBonusDays.toFixed(1)),
    weekend_duty_bonus: Number(totals.rosterBonus.toFixed(2)),
    unpaid_deduction: Number(totals.unpaidDed.toFixed(2)),
    tax_deduction: Number(totals.taxDed.toFixed(2)),
    other_deduction: Number(totals.otherDed.toFixed(2)),
    total_deductions: Number(totals.totalDed.toFixed(2)),
    net_salary: Number(totals.net.toFixed(2)),
  });
  totalRow.font = { bold: true };
  totalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF3' } };

  // Format currency columns
  const moneyKeys = ['gross_salary', 'per_day_salary', 'weekend_duty_bonus', 'unpaid_deduction', 'tax_deduction', 'other_deduction', 'total_deductions', 'net_salary'];
  moneyKeys.forEach((key) => {
    sheet.getColumn(key).numFmt = '#,##0.00';
  });

  sheet.views = [{ state: 'frozen', ySplit: 2 }];

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeMonth = String(month || 'payroll').replace(/[^0-9-]/g, '') || 'payroll';
  link.href = url;
  link.download = `payroll-${safeMonth}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
