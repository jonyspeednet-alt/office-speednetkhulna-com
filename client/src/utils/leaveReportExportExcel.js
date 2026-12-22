import ExcelJS from 'exceljs';

const safeExcelCell = (raw) => {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number' || typeof raw === 'boolean') return raw;
  const str = typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
};

const getDhakaTodayIso = () => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
};

const formatExtraHours = (minutes) => {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (m === 0) return '-';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `+${h}h` : `+${h}h ${rem}m`;
};

const formatSigned = (value) => {
  const n = Math.round((Number(value) || 0) * 2) / 2;
  if (n === 0) return 0;
  return n;
};

const toNum = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const exportLeaveReportExcel = async ({
  rows = [],
  summary = {},
  filters = {},
}) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Monthly Report');

  const cols = [
    { header: 'SL', key: 'sl', width: 6 },
    { header: 'Employee ID', key: 'emp_id', width: 18 },
    { header: 'Employee Name', key: 'name', width: 24 },
    { header: 'Department', key: 'department', width: 18 },
    { header: 'Present', key: 'present', width: 10 },
    { header: 'Approved Late', key: 'approved_late', width: 14 },
    { header: 'Unapproved Late', key: 'unapproved_late', width: 15 },
    { header: 'Absent', key: 'absent', width: 10 },
    { header: 'Leave', key: 'leave', width: 10 },
    { header: 'Friday Duty', key: 'weekend_duty', width: 12 },
    { header: 'Net (+/-)', key: 'net_balance', width: 12 },
    { header: 'Extra (+)', key: 'extra_hours', width: 12 },
  ];

  sheet.columns = cols;

  const rangeText = filters.start_date && filters.end_date
    ? `${filters.start_date} to ${filters.end_date}`
    : 'All Dates';
  const titleText = `Monthly Attendance Report — ${rangeText}${filters.department ? ` | Dept: ${filters.department}` : ''}`;

  sheet.insertRow(1, [titleText]);
  sheet.mergeCells(1, 1, 1, cols.length);
  const titleCell = sheet.getCell(1, 1);
  titleCell.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C5C' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(1).height = 24;

  const headerRow = sheet.getRow(2);
  headerRow.font = { bold: true, color: { argb: 'FF0F172A' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.views = [{ state: 'frozen', ySplit: 2 }];

  rows.forEach((item, index) => {
    const netVal = formatSigned(item.net_balance_days);
    const addedRow = sheet.addRow({
      sl: index + 1,
      emp_id: safeExcelCell(item.emp_id || ''),
      name: safeExcelCell(item.name || ''),
      department: safeExcelCell(item.department || ''),
      present: toNum(item.physical_present_days),
      approved_late: toNum(item.approved_late_count),
      unapproved_late: toNum(item.unapproved_late_count ?? item.late_count),
      absent: toNum(item.absent_days),
      leave: toNum(item.total_days),
      weekend_duty: toNum(item.weekend_duty_days),
      net_balance: netVal,
      extra_hours: formatExtraHours(item.total_extra_work_minutes),
    });

    const netCell = addedRow.getCell('net_balance');
    netCell.numFmt = '+0.##;-0.##;0';
    netCell.font = {
      bold: netVal !== 0,
      color: { argb: netVal > 0 ? 'FF0F766E' : netVal < 0 ? 'FFB91C1C' : 'FF64748B' },
    };
  });

  const totalNet = formatSigned(summary.net_balance_days);
  const totalRow = sheet.addRow({
    sl: '',
    emp_id: 'TOTAL',
    name: `${rows.length} employee(s)`,
    department: '',
    present: toNum(summary.physical_present_days),
    approved_late: toNum(summary.approved_late_count),
    unapproved_late: toNum(summary.unapproved_late_count ?? summary.late_count),
    absent: toNum(summary.absent_days),
    leave: toNum(summary.total_days),
    weekend_duty: toNum(summary.weekend_duty_days),
    net_balance: totalNet,
    extra_hours: formatExtraHours(summary.total_extra_work_minutes),
  });
  totalRow.font = { bold: true };
  totalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
  const totalNetCell = totalRow.getCell('net_balance');
  totalNetCell.numFmt = '+0.##;-0.##;0';
  totalNetCell.font = {
    bold: true,
    color: { argb: totalNet > 0 ? 'FF0F766E' : totalNet < 0 ? 'FFB91C1C' : 'FF0F172A' },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const todayIso = getDhakaTodayIso();
  link.href = url;
  link.download = `Monthly_Attendance_Report_${todayIso}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
