import ExcelJS from 'exceljs';

const DHAKA_TZ = 'Asia/Dhaka';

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

const roundHalf = (value) => Math.round(toNum(value) * 2) / 2;

const getNetBalanceDays = (st) => {
  if (st && Number.isFinite(Number(st.netBalanceDays))) {
    return roundHalf(st.netBalanceDays);
  }
  const weekendDuty = toNum(st?.weekendDuty);
  const absent = toNum(st?.absent);
  const unpaidLeave = toNum(st?.unpaidLeave ?? st?.leaveBreakdown?.unpaid);
  return roundHalf(weekendDuty * 2 - absent - unpaidLeave);
};

const formatMonthTitle = (ym) => {
  const parts = String(ym || '').split('-').map(Number);
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
    return String(ym || '');
  }
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, 1, 12, 0, 0));
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const formatDhakaGeneratedAt = () => {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: DHAKA_TZ,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
  } catch {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
};

const formatDiffMinutes = (minutes, hasAnyData = true) => {
  const mins = Math.round(toNum(minutes));
  if (!hasAnyData && mins === 0) return '--';
  if (mins === 0) return '0h';
  const abs = Math.abs(mins);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const sign = mins > 0 ? '+' : '-';
  return m > 0 ? `${sign}${h}h ${m}m` : `${sign}${h}h`;
};

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

const HEADER_BORDER = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'medium', color: { argb: 'FF0F4C5C' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const TOTAL_BORDER = {
  top: { style: 'medium', color: { argb: 'FF0F4C5C' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'double', color: { argb: 'FF0F4C5C' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const STATUS_STYLE = {
  Present: { bg: 'FFDCFCE7', fg: 'FF166534' },
  Late: { bg: 'FFFEF3C7', fg: 'FF92400E' },
  ApprovedLate: { bg: 'FFCCFBF1', fg: 'FF0F766E' },
  Absent: { bg: 'FFFEE2E2', fg: 'FF991B1B' },
  'Half-Day': { bg: 'FFEDE9FE', fg: 'FF5B21B6' },
  leave_holiday: { bg: 'FFDBEAFE', fg: 'FF1E40AF' },
  leave_festival: { bg: 'FFFCE7F3', fg: 'FF9D174D' },
  leave_unpaid: { bg: 'FFFFEDD5', fg: 'FF9A3412' },
  leave_other: { bg: 'FFE0F2FE', fg: 'FF075985' },
  'Weekend Duty': { bg: 'FFCCFBF1', fg: 'FF115E59' },
  Overtime: { bg: 'FFCCFBF1', fg: 'FF115E59' },
  Weekend: { bg: 'FFF1F5F9', fg: 'FF64748B' },
  Future: { bg: 'FFFFFFFF', fg: 'FF94A3B8' },
};

const LEGEND_ITEMS = [
  { code: 'P', label: 'Present', styleKey: 'Present' },
  { code: 'L', label: 'Late', styleKey: 'Late' },
  { code: 'P(L)', label: 'Approved Late', styleKey: 'ApprovedLate' },
  { code: 'A', label: 'Absent', styleKey: 'Absent' },
  { code: 'HD', label: 'Half-Day', styleKey: 'Half-Day' },
  { code: 'HL', label: 'Holiday', styleKey: 'leave_holiday' },
  { code: 'FL', label: 'Festival', styleKey: 'leave_festival' },
  { code: 'UL', label: 'Unpaid Leave', styleKey: 'leave_unpaid' },
  { code: 'LV', label: 'Other Leave', styleKey: 'leave_other' },
  { code: 'WD/OT', label: 'Weekend Duty / OT', styleKey: 'Weekend Duty' },
  { code: 'W', label: 'Weekly Off', styleKey: 'Weekend' },
  { code: '-', label: 'Upcoming', styleKey: 'Future' },
];

const buildMetaLine = (filters = {}, employeeCount = 0) => {
  const parts = [`Employees: ${employeeCount}`];
  if (filters.department) parts.push(`Dept: ${filters.department}`);
  if (filters.workLocation) parts.push(`Location: ${filters.workLocation}`);
  if (filters.searchTerm) parts.push(`Search: "${filters.searchTerm}"`);
  if (filters.onlyPendingLate) parts.push('Filter: Pending Late Only');
  if (filters.onlyWeekendDuty) parts.push('Filter: Weekend Duty Only');
  parts.push(`Generated (Asia/Dhaka): ${formatDhakaGeneratedAt()}`);
  return parts.join('   |   ');
};

const resolveCellDisplay = (status, record, statusMeta, getLeaveTypeMeta) => {
  const cfg = statusMeta?.[status];
  const leaveMeta = status === 'Leave' && typeof getLeaveTypeMeta === 'function'
    ? getLeaveTypeMeta(record)
    : null;
  const baseCode = leaveMeta ? leaveMeta.code : cfg ? cfg.label : String(status || '-');
  const isApprovedLate = record?.late_approval_status === 'Approved';
  const text = isApprovedLate ? `${baseCode}(L)` : baseCode;

  let style = STATUS_STYLE.Future;
  if (isApprovedLate) {
    style = STATUS_STYLE.ApprovedLate;
  } else if (leaveMeta && STATUS_STYLE[leaveMeta.key]) {
    style = STATUS_STYLE[leaveMeta.key];
  } else if (STATUS_STYLE[status]) {
    style = STATUS_STYLE[status];
  }
  return { text, style };
};

export const exportMonthlyAttendanceExcel = async ({
  selectedMonth,
  employees = [],
  daysList = [],
  attendanceData = {},
  fridayRoster = {},
  statsByEmpId = {},
  todayStr,
  filters = {},
  STATUS_META = {},
  getLeaveTypeMeta,
}) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Monthly Attendance Sheet';
  workbook.created = new Date();

  const monthTitle = formatMonthTitle(selectedMonth);
  const metaLine = buildMetaLine(filters, employees.length);

  // Precompute grand totals once for both sheets
  let totalPresent = 0;
  let totalLate = 0;
  let totalApprovedLate = 0;
  let totalAbsent = 0;
  let totalLeave = 0;
  let totalWeekendDuty = 0;
  let totalNetDays = 0;
  let totalDiffMinutes = 0;
  let anyHoursTracked = false;

  const dailyPresent = new Array(daysList.length).fill(0);
  const dailyAbsent = new Array(daysList.length).fill(0);

  employees.forEach((emp) => {
    const st = statsByEmpId[emp.user_id] || {};
    totalPresent += toNum(st.present);
    totalLate += toNum(st.late);
    totalApprovedLate += toNum(st.approvedLate);
    totalAbsent += toNum(st.absent);
    totalLeave += toNum(st.leave);
    totalWeekendDuty += toNum(st.weekendDuty);
    totalNetDays = roundHalf(totalNetDays + getNetBalanceDays(st));

    const wHrs = toNum(st.workHours);
    const eHrs = toNum(st.expectedHours);
    if (wHrs > 0 || eHrs > 0) anyHoursTracked = true;
    totalDiffMinutes += toNum(st.diffMinutes);
  });

  // =========================================================================
  // SHEET 1: ATTENDANCE MATRIX
  // =========================================================================
  const matrix = workbook.addWorksheet('Attendance Matrix', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 4, showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 },
      printTitlesRow: '1:4',
    },
  });

  const leftHeaders = [
    { label: 'SL', width: 5 },
    { label: 'Employee ID', width: 14 },
    { label: 'Employee Name', width: 24 },
    { label: 'Department', width: 17 },
    { label: 'Location', width: 15 },
  ];
  const rightHeaders = [
    { label: 'Present', width: 8.5 },
    { label: 'Late', width: 7 },
    { label: 'Appr.\nLate', width: 7.5 },
    { label: 'Absent', width: 8 },
    { label: 'Leave', width: 7.5 },
    { label: 'Fri\nDuty', width: 7 },
    { label: 'Net\n(+/-)', width: 8.5 },
    { label: 'Duty\n(+/-)', width: 10.5 },
  ];

  const dayStartCol = leftHeaders.length + 1;
  const rightStartCol = dayStartCol + daysList.length;
  const totalCols = rightStartCol + rightHeaders.length - 1;

  // Set column widths explicitly
  leftHeaders.forEach((h, i) => {
    matrix.getColumn(i + 1).width = h.width;
  });
  daysList.forEach((_, i) => {
    matrix.getColumn(dayStartCol + i).width = 5.2;
  });
  rightHeaders.forEach((h, i) => {
    matrix.getColumn(rightStartCol + i).width = h.width;
  });

  // Row 1: Title Banner
  matrix.mergeCells(1, 1, 1, totalCols);
  const titleCell = matrix.getCell(1, 1);
  titleCell.value = safeExcelCell(`Monthly Attendance Matrix — ${monthTitle}`);
  titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C5C' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  matrix.getRow(1).height = 28;

  // Row 2: Subtitle / Meta Bar
  matrix.mergeCells(2, 1, 2, totalCols);
  const metaCell = matrix.getCell(2, 1);
  metaCell.value = safeExcelCell(metaLine);
  metaCell.font = { size: 9, italic: true, color: { argb: 'FF334155' } };
  metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  metaCell.border = { bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } } };
  matrix.getRow(2).height = 19;

  // Rows 3–4: Grouped Headers
  matrix.getRow(3).height = 18;
  matrix.getRow(4).height = 22;

  leftHeaders.forEach((h, i) => {
    const col = i + 1;
    matrix.mergeCells(3, col, 4, col);
    const cell = matrix.getCell(3, col);
    cell.value = h.label;
    cell.font = { bold: true, size: 9.5, color: { argb: 'FF0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: col === 1 ? 'center' : 'left',
      wrapText: true,
    };
    cell.border = HEADER_BORDER;
    matrix.getCell(4, col).border = HEADER_BORDER;
  });

  daysList.forEach((d, i) => {
    const col = dayStartCol + i;
    const shortEn = String(d.dayNameEnglish || '').slice(0, 3);
    const isToday = Boolean(d.isToday);
    const isFri = Boolean(d.isFriday);

    const bg = isFri ? 'FFFEE2E2' : isToday ? 'FFFEF3C7' : 'FFE2E8F0';
    const fg = isFri ? 'FF991B1B' : isToday ? 'FF92400E' : 'FF334155';

    const dowCell = matrix.getCell(3, col);
    dowCell.value = shortEn;
    dowCell.font = { bold: isFri || isToday, size: 8, color: { argb: fg } };
    dowCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    dowCell.alignment = { vertical: 'middle', horizontal: 'center' };
    dowCell.border = THIN_BORDER;

    const numCell = matrix.getCell(4, col);
    numCell.value = d.day;
    numCell.font = { bold: true, size: 9.5, color: { argb: fg } };
    numCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    numCell.alignment = { vertical: 'middle', horizontal: 'center' };
    numCell.border = HEADER_BORDER;
  });

  rightHeaders.forEach((h, i) => {
    const col = rightStartCol + i;
    matrix.mergeCells(3, col, 4, col);
    const cell = matrix.getCell(3, col);
    cell.value = h.label;
    cell.font = { bold: true, size: 9, color: { argb: 'FF0F4C5C' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6FFFA' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = HEADER_BORDER;
    matrix.getCell(4, col).border = HEADER_BORDER;
  });

  // Data Rows
  employees.forEach((emp, rowIdx) => {
    const rNum = 5 + rowIdx;
    const row = matrix.getRow(rNum);
    row.height = 20;
    const zebraBg = rowIdx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    const st = statsByEmpId[emp.user_id] || {};
    const userAtt = attendanceData[emp.user_id] || {};

    const metaVals = [
      { v: rowIdx + 1, align: 'center' },
      { v: safeExcelCell(emp.employee_id || ''), align: 'left' },
      { v: safeExcelCell(emp.full_name || ''), align: 'left', bold: true },
      { v: safeExcelCell(emp.department || ''), align: 'left' },
      { v: safeExcelCell(emp.work_location || ''), align: 'left' },
    ];
    metaVals.forEach((m, i) => {
      const c = matrix.getCell(rNum, i + 1);
      c.value = m.v;
      c.font = { size: 9, bold: Boolean(m.bold), color: { argb: 'FF0F172A' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
      c.alignment = { vertical: 'middle', horizontal: m.align };
      c.border = THIN_BORDER;
    });

    const joiningDate = /^\d{4}-\d{2}-\d{2}$/.test(String(emp.joining_date || '').trim())
      ? String(emp.joining_date).trim()
      : null;

    daysList.forEach((d, dIdx) => {
      const col = dayStartCol + dIdx;
      const isPast = d.dateStr < todayStr;
      const isFuture = d.dateStr > todayStr;
      const rec = userAtt[d.dateStr];
      const isRosteredFriday = Boolean(fridayRoster[emp.user_id]?.[d.dateStr]);
      const isOffDay = d.isFriday && !isRosteredFriday;
      const hasPunch = Boolean(rec?.first_in);
      const hasApprovedLeave = Boolean(
        rec?.leave_type ||
        rec?.leave_half_day_period ||
        (rec?.leave_is_paid !== null && rec?.leave_is_paid !== undefined)
      );
      const isPreJoining = Boolean(joiningDate && d.dateStr < joiningDate && !hasApprovedLeave && !hasPunch);

      let status = rec?.status;
      if (!status) {
        status = isPreJoining
          ? 'Future'
          : isFuture
            ? (isOffDay ? 'Weekend' : 'Future')
            : isOffDay
              ? 'Weekend'
              : d.isFriday
                ? 'Future'
                : isPast
                  ? 'Absent'
                  : 'Future';
      }

      if (!isPreJoining) {
        if (d.isFriday) {
          if (status === 'Weekend Duty' || status === 'Overtime') {
            dailyPresent[dIdx] += 1;
          }
        } else if (status === 'Present' || status === 'Late' || status === 'Weekend Duty' || status === 'Overtime') {
          dailyPresent[dIdx] += 1;
        } else if (status === 'Half-Day') {
          dailyPresent[dIdx] += 0.5;
          if (!rec?.leave_half_day_period || rec?.half_day_no_punch || (!hasPunch && isPast)) {
            dailyAbsent[dIdx] += 0.5;
          }
        } else if (status === 'Absent') {
          dailyAbsent[dIdx] += 1;
        }
      }

      const { text, style } = resolveCellDisplay(status, rec, STATUS_META, getLeaveTypeMeta);
      const cell = matrix.getCell(rNum, col);
      cell.value = status === 'Leave' ? safeExcelCell(text) : text;
      cell.font = {
        size: text.length > 3 ? 7.5 : 8.5,
        bold: status !== 'Future' && status !== 'Weekend',
        color: { argb: style.fg },
      };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: style.bg } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = THIN_BORDER;
    });

    const wHrs = toNum(st.workHours);
    const eHrs = toNum(st.expectedHours);
    const diffMin = toNum(st.diffMinutes);
    const diffText = formatDiffMinutes(diffMin, wHrs > 0 || eHrs > 0);
    const diffColor = diffMin > 0 ? 'FF0F766E' : diffMin < 0 ? 'FFB91C1C' : 'FF64748B';
    const netDays = getNetBalanceDays(st);
    const netColor = netDays > 0 ? 'FF0F766E' : netDays < 0 ? 'FFB91C1C' : 'FF64748B';

    const sumCells = [
      { v: toNum(st.present), fmt: '0.##', color: 'FF166534', bold: true },
      { v: toNum(st.late), fmt: '0', color: toNum(st.late) > 0 ? 'FF92400E' : 'FF64748B' },
      { v: toNum(st.approvedLate), fmt: '0', color: toNum(st.approvedLate) > 0 ? 'FF0F766E' : 'FF64748B' },
      { v: toNum(st.absent), fmt: '0.##', color: toNum(st.absent) > 0 ? 'FF991B1B' : 'FF64748B', bold: toNum(st.absent) > 0 },
      { v: toNum(st.leave), fmt: '0.##', color: toNum(st.leave) > 0 ? 'FF1E40AF' : 'FF64748B' },
      { v: toNum(st.weekendDuty), fmt: '0', color: toNum(st.weekendDuty) > 0 ? 'FF0F766E' : 'FF64748B' },
      { v: netDays, fmt: '+0.##;-0.##;0', color: netColor, bold: netDays !== 0 },
      { v: diffText, color: diffColor, bold: diffMin !== 0 },
    ];

    sumCells.forEach((sc, sIdx) => {
      const cell = matrix.getCell(rNum, rightStartCol + sIdx);
      cell.value = sc.v;
      if (sc.fmt) cell.numFmt = sc.fmt;
      cell.font = { size: 9, bold: Boolean(sc.bold), color: { argb: sc.color } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = THIN_BORDER;
    });
  });

  // Grand Totals Row
  const totalRowNum = 5 + employees.length;
  const totalRow = matrix.getRow(totalRowNum);
  totalRow.height = 22;

  matrix.mergeCells(totalRowNum, 1, totalRowNum, leftHeaders.length);
  const totalLabel = matrix.getCell(totalRowNum, 1);
  totalLabel.value = `TOTAL (${employees.length} employee${employees.length === 1 ? '' : 's'})`;
  totalLabel.font = { bold: true, size: 9.5, color: { argb: 'FF0F4C5C' } };
  totalLabel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
  totalLabel.alignment = { vertical: 'middle', horizontal: 'right' };
  for (let c = 1; c <= leftHeaders.length; c += 1) {
    matrix.getCell(totalRowNum, c).border = TOTAL_BORDER;
  }

  daysList.forEach((d, dIdx) => {
    const col = dayStartCol + dIdx;
    const isFuture = d.dateStr > todayStr;
    const cell = matrix.getCell(totalRowNum, col);
    cell.value = isFuture ? '' : dailyPresent[dIdx];
    cell.numFmt = '0.#';
    cell.font = { bold: true, size: 8, color: { argb: 'FF166534' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = TOTAL_BORDER;
  });

  const totalDiffText = formatDiffMinutes(totalDiffMinutes, anyHoursTracked);
  const totalDiffColor = totalDiffMinutes > 0 ? 'FF0F766E' : totalDiffMinutes < 0 ? 'FFB91C1C' : 'FF0F172A';
  const totalNetColor = totalNetDays > 0 ? 'FF0F766E' : totalNetDays < 0 ? 'FFB91C1C' : 'FF0F172A';
  const totalSummaryVals = [
    { v: Math.round(totalPresent * 10) / 10, fmt: '0.##', color: 'FF166534' },
    { v: totalLate, fmt: '0', color: 'FF92400E' },
    { v: totalApprovedLate, fmt: '0', color: 'FF0F766E' },
    { v: Math.round(totalAbsent * 10) / 10, fmt: '0.##', color: 'FF991B1B' },
    { v: Math.round(totalLeave * 10) / 10, fmt: '0.##', color: 'FF1E40AF' },
    { v: totalWeekendDuty, fmt: '0', color: 'FF0F766E' },
    { v: totalNetDays, fmt: '+0.##;-0.##;0', color: totalNetColor },
    { v: totalDiffText, color: totalDiffColor },
  ];
  totalSummaryVals.forEach((sv, i) => {
    const cell = matrix.getCell(totalRowNum, rightStartCol + i);
    cell.value = sv.v;
    if (sv.fmt) cell.numFmt = sv.fmt;
    cell.font = { bold: true, size: 9, color: { argb: sv.color } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = TOTAL_BORDER;
  });

  // Daily Absent Sub-Row
  const absRowNum = totalRowNum + 1;
  matrix.getRow(absRowNum).height = 18;
  matrix.mergeCells(absRowNum, 1, absRowNum, leftHeaders.length);
  const absLabel = matrix.getCell(absRowNum, 1);
  absLabel.value = 'Daily Absent Count';
  absLabel.font = { italic: true, size: 8.5, color: { argb: 'FF991B1B' } };
  absLabel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF5F5' } };
  absLabel.alignment = { vertical: 'middle', horizontal: 'right' };
  for (let c = 1; c <= leftHeaders.length; c += 1) {
    matrix.getCell(absRowNum, c).border = THIN_BORDER;
  }
  daysList.forEach((d, dIdx) => {
    const col = dayStartCol + dIdx;
    const isFuture = d.dateStr > todayStr;
    const cell = matrix.getCell(absRowNum, col);
    cell.value = isFuture ? '' : dailyAbsent[dIdx];
    cell.numFmt = '0.#';
    cell.font = {
      size: 8,
      bold: !isFuture && dailyAbsent[dIdx] > 0,
      color: { argb: !isFuture && dailyAbsent[dIdx] > 0 ? 'FF991B1B' : 'FF94A3B8' },
    };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF5F5' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = THIN_BORDER;
  });
  matrix.mergeCells(absRowNum, rightStartCol, absRowNum, totalCols);
  const absNote = matrix.getCell(absRowNum, rightStartCol);
  absNote.value = 'Note: Net (+/-) = (Fri Duty × 2) - Absent - Unpaid Leave. Duty (+/-) allows up to 2h early arrival (Morning Half-Day clamped to 2nd half; excl. full Leave, Holiday, Weekend, Absent & Pending Late) using Friday roster shifts.';
  absNote.font = { italic: true, size: 8, color: { argb: 'FF64748B' } };
  absNote.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF5F5' } };
  absNote.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  for (let c = rightStartCol; c <= totalCols; c += 1) {
    matrix.getCell(absRowNum, c).border = THIN_BORDER;
  }

  // Color-Coded Legend
  const legendStartRow = absRowNum + 2;
  matrix.getRow(legendStartRow).height = 18;
  matrix.mergeCells(legendStartRow, 1, legendStartRow, 2);
  const lgTitle = matrix.getCell(legendStartRow, 1);
  lgTitle.value = 'Status Legend:';
  lgTitle.font = { bold: true, size: 9, color: { argb: 'FF0F172A' } };
  lgTitle.alignment = { vertical: 'middle', horizontal: 'left' };

  const itemsPerRow = 6;
  LEGEND_ITEMS.forEach((item, idx) => {
    const rOffset = Math.floor(idx / itemsPerRow);
    const cSlot = idx % itemsPerRow;
    const rNum = legendStartRow + rOffset;
    matrix.getRow(rNum).height = 18;
    const codeCol = 3 + cSlot * 3;
    if (codeCol + 2 > totalCols) return;

    const st = STATUS_STYLE[item.styleKey] || STATUS_STYLE.Future;
    const codeCell = matrix.getCell(rNum, codeCol);
    codeCell.value = item.code;
    codeCell.font = { bold: true, size: 8, color: { argb: st.fg } };
    codeCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
    codeCell.alignment = { vertical: 'middle', horizontal: 'center' };
    codeCell.border = THIN_BORDER;

    matrix.mergeCells(rNum, codeCol + 1, rNum, codeCol + 2);
    const lblCell = matrix.getCell(rNum, codeCol + 1);
    lblCell.value = item.label;
    lblCell.font = { size: 8, color: { argb: 'FF334155' } };
    lblCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    lblCell.border = THIN_BORDER;
    matrix.getCell(rNum, codeCol + 2).border = THIN_BORDER;
  });

  // =========================================================================
  // SHEET 2: SUMMARY
  // =========================================================================
  const summarySheet = workbook.addWorksheet('Summary', {
    views: [{ state: 'frozen', ySplit: 3, showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
      printTitlesRow: '1:3',
    },
  });

  const sumCols = [
    { header: 'SL', width: 6, align: 'center' },
    { header: 'Employee ID', width: 15, align: 'left' },
    { header: 'Employee Name', width: 26, align: 'left' },
    { header: 'Department', width: 18, align: 'left' },
    { header: 'Location', width: 16, align: 'left' },
    { header: 'Present', width: 10, align: 'center' },
    { header: 'Late', width: 9, align: 'center' },
    { header: 'Approved Late', width: 13, align: 'center' },
    { header: 'Absent', width: 10, align: 'center' },
    { header: 'Leave', width: 9, align: 'center' },
    { header: 'Friday Duty', width: 12, align: 'center' },
    { header: 'Net (+/-)', width: 11, align: 'center' },
    { header: 'Duty (+/-)', width: 12, align: 'center' },
    { header: 'Attendance %', width: 13, align: 'center' },
  ];

  sumCols.forEach((c, idx) => {
    summarySheet.getColumn(idx + 1).width = c.width;
  });

  summarySheet.mergeCells(1, 1, 1, sumCols.length);
  const sTitle = summarySheet.getCell(1, 1);
  sTitle.value = safeExcelCell(`Monthly Attendance Summary — ${monthTitle}`);
  sTitle.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  sTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C5C' } };
  sTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  summarySheet.getRow(1).height = 28;

  summarySheet.mergeCells(2, 1, 2, sumCols.length);
  const sMeta = summarySheet.getCell(2, 1);
  sMeta.value = safeExcelCell(metaLine);
  sMeta.font = { size: 9, italic: true, color: { argb: 'FF334155' } };
  sMeta.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  sMeta.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sMeta.border = { bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } } };
  summarySheet.getRow(2).height = 19;

  const sHeader = summarySheet.getRow(3);
  sHeader.height = 24;
  sumCols.forEach((c, idx) => {
    const cell = sHeader.getCell(idx + 1);
    cell.value = c.header;
    cell.font = { bold: true, size: 9.5, color: { argb: 'FF0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.alignment = { vertical: 'middle', horizontal: c.align === 'left' ? 'left' : 'center', wrapText: true };
    cell.border = HEADER_BORDER;
  });

  employees.forEach((emp, idx) => {
    const rNum = 4 + idx;
    const row = summarySheet.getRow(rNum);
    row.height = 20;
    const zebraBg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    const st = statsByEmpId[emp.user_id] || {};

    const p = toNum(st.present);
    const l = toNum(st.late);
    const al = toNum(st.approvedLate);
    const a = toNum(st.absent);
    const lv = toNum(st.leave);
    const wd = toNum(st.weekendDuty);
    const wh = toNum(st.workHours);
    const eh = toNum(st.expectedHours);
    const dm = toNum(st.diffMinutes);
    const netDays = getNetBalanceDays(st);
    const workDays = p + a + lv;
    const attPct = workDays > 0 ? p / workDays : 0;

    const vals = [
      { v: idx + 1, align: 'center' },
      { v: safeExcelCell(emp.employee_id || ''), align: 'left' },
      { v: safeExcelCell(emp.full_name || ''), align: 'left', bold: true },
      { v: safeExcelCell(emp.department || ''), align: 'left' },
      { v: safeExcelCell(emp.work_location || ''), align: 'left' },
      { v: p, fmt: '0.##', color: 'FF166534', bold: true },
      { v: l, fmt: '0', color: l > 0 ? 'FF92400E' : 'FF64748B' },
      { v: al, fmt: '0', color: al > 0 ? 'FF0F766E' : 'FF64748B' },
      { v: a, fmt: '0.##', color: a > 0 ? 'FF991B1B' : 'FF64748B', bold: a > 0 },
      { v: lv, fmt: '0.##', color: lv > 0 ? 'FF1E40AF' : 'FF64748B' },
      { v: wd, fmt: '0', color: wd > 0 ? 'FF0F766E' : 'FF64748B' },
      {
        v: netDays,
        fmt: '+0.##;-0.##;0',
        color: netDays > 0 ? 'FF0F766E' : netDays < 0 ? 'FFB91C1C' : 'FF64748B',
        bold: netDays !== 0,
      },
      {
        v: formatDiffMinutes(dm, wh > 0 || eh > 0),
        color: dm > 0 ? 'FF0F766E' : dm < 0 ? 'FFB91C1C' : 'FF64748B',
        bold: dm !== 0,
      },
      {
        v: workDays > 0 ? attPct : null,
        fmt: '0%',
        color: attPct >= 0.9 ? 'FF166534' : attPct >= 0.75 ? 'FF92400E' : 'FF991B1B',
        bold: workDays > 0,
      },
    ];

    vals.forEach((item, i) => {
      const cell = row.getCell(i + 1);
      cell.value = item.v === null ? '--' : item.v;
      if (item.fmt && item.v !== null) cell.numFmt = item.fmt;
      cell.font = { size: 9, bold: Boolean(item.bold), color: { argb: item.color || 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
      cell.alignment = { vertical: 'middle', horizontal: item.align || 'center' };
      cell.border = THIN_BORDER;
    });
  });

  // Summary Totals Row
  const sTotalNum = 4 + employees.length;
  const sTotal = summarySheet.getRow(sTotalNum);
  sTotal.height = 23;
  const overallWorkDays = totalPresent + totalAbsent + totalLeave;
  const overallPct = overallWorkDays > 0 ? totalPresent / overallWorkDays : 0;

  const sTotalVals = [
    { v: '', align: 'center' },
    { v: 'TOTAL', align: 'left' },
    { v: `${employees.length} employee${employees.length === 1 ? '' : 's'}`, align: 'left' },
    { v: '', align: 'left' },
    { v: '', align: 'left' },
    { v: Math.round(totalPresent * 10) / 10, fmt: '0.##', color: 'FF166534' },
    { v: totalLate, fmt: '0', color: 'FF92400E' },
    { v: totalApprovedLate, fmt: '0', color: 'FF0F766E' },
    { v: Math.round(totalAbsent * 10) / 10, fmt: '0.##', color: 'FF991B1B' },
    { v: Math.round(totalLeave * 10) / 10, fmt: '0.##', color: 'FF1E40AF' },
    { v: totalWeekendDuty, fmt: '0', color: 'FF0F766E' },
    { v: totalNetDays, fmt: '+0.##;-0.##;0', color: totalNetColor },
    { v: totalDiffText, color: totalDiffColor },
    { v: overallWorkDays > 0 ? overallPct : '--', fmt: overallWorkDays > 0 ? '0%' : undefined, color: 'FF0F4C5C' },
  ];
  sTotalVals.forEach((item, i) => {
    const cell = sTotal.getCell(i + 1);
    cell.value = item.v;
    if (item.fmt) cell.numFmt = item.fmt;
    cell.font = { bold: true, size: 9.5, color: { argb: item.color || 'FF0F4C5C' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
    cell.alignment = { vertical: 'middle', horizontal: item.align || 'center' };
    cell.border = TOTAL_BORDER;
  });

  // Trigger browser download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Monthly_Attendance_${selectedMonth || 'report'}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
