// Server-side ExcelJS workbook builder for all ISP Support reports (Feature #7).
// Executive-grade styling: live =SUM/ratio formulas, A4 Landscape print setup,
// repeating headers, AutoFilter, zero-suppression number formats, and Bangla-safe row heights.
const ExcelJS = require('exceljs');
const { formatDisplayDate, formatTime12h } = require('./supportAnalyticsUtils');

const SLATE_900 = '0F172A';
const SLATE_800 = '1E293B';
const SLATE_600 = '475569';
const SLATE_400 = '94A3B8';
const SLATE_200 = 'E2E8F0';
const SLATE_100 = 'F1F5F9';
const SLATE_50 = 'F8FAFC';
const BLUE_ACCENT = '1D4ED8';
const EMERALD_BG = 'ECFDF5';
const EMERALD_TEXT = '065F46';
const AMBER_BG = 'FFFBEB';
const AMBER_TEXT = '92400E';
const ROSE_BG = 'FEF2F2';
const ROSE_TEXT = '991B1B';
const TEAL_HEADER = '0F4C81';

const NUM_FMT = '#,##0;-#,##0;"-"';
const PCT_FMT = '0.0%';

const FONT_FAMILY = 'Calibri';
const REPORT_CATEGORIES = [
  ['camera_problem', 'Camera Problem'],
  ['dhcp_connection', 'DHCP Connection'],
  ['line_open', 'Line open'],
  ['new_connection', 'New Connection'],
  ['no_connection', 'No Connection'],
  ['onu_loss', 'ONU LOSS'],
  ['pon_blink_db_high', 'PON / DB High Issue'],
  ['frequently_disconnect', 'Frequently Disconnect'],
  ['others', 'Others'],
  ['pc_connect', 'PC Connect'],
  ['re_connect', 'Re-Connect'],
  ['qc_support', 'QC Support'],
  ['password_change', 'Password Change'],
  ['router_configure', 'Router Configure'],
  ['shifting_connection', 'Shifting Connection'],
  ['tv_issue', 'TV Issue'],
  ['slow_connection', 'Slow Connection'],
  ['on_call_support', 'On-Call Support'],
];

const hairBorder = {
  top: { style: 'thin', color: { argb: SLATE_200 } },
  left: { style: 'thin', color: { argb: SLATE_200 } },
  bottom: { style: 'thin', color: { argb: SLATE_200 } },
  right: { style: 'thin', color: { argb: SLATE_200 } },
};

const totalBorder = {
  top: { style: 'thin', color: { argb: SLATE_600 } },
  left: { style: 'thin', color: { argb: SLATE_200 } },
  bottom: { style: 'double', color: { argb: SLATE_900 } },
  right: { style: 'thin', color: { argb: SLATE_200 } },
};

const groupTopBorder = {
  top: { style: 'medium', color: { argb: 'CBD5E1' } },
  left: { style: 'thin', color: { argb: SLATE_200 } },
  bottom: { style: 'thin', color: { argb: SLATE_200 } },
  right: { style: 'thin', color: { argb: SLATE_200 } },
};

const colLetter = (colNum) => {
  let n = colNum;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
};

const applyPrintSetup = (sheet, {
  landscape = true,
  fitToWidth = 1,
  fitToHeight = 0,
  repeatRows = null,
  repeatColumns = null,
} = {}) => {
  sheet.pageSetup = {
    paperSize: 9, // A4
    orientation: landscape ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth,
    fitToHeight,
    horizontalCentered: true,
    margins: {
      left: 0.35,
      right: 0.35,
      top: 0.45,
      bottom: 0.45,
      header: 0.2,
      footer: 0.2,
    },
    ...(repeatRows ? { printTitlesRow: repeatRows } : {}),
    ...(repeatColumns ? { printTitlesColumn: repeatColumns } : {}),
  };
  sheet.headerFooter = {
    oddFooter: '&L&8SpeedNet ISP Support Management&R&8Page &P of &N',
  };
};

const styleTitleBanner = (sheet, title, subtitle, colCount) => {
  const lastCol = Math.max(1, colCount);
  sheet.mergeCells(1, 1, 1, lastCol);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { name: FONT_FAMILY, size: 15, bold: true, color: { argb: SLATE_900 } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  titleCell.border = { bottom: { style: 'medium', color: { argb: BLUE_ACCENT } } };
  sheet.getRow(1).height = 30;

  sheet.mergeCells(2, 1, 2, lastCol);
  const subCell = sheet.getCell(2, 1);
  subCell.value = subtitle;
  subCell.font = { name: FONT_FAMILY, size: 9.5, color: { argb: SLATE_600 } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SLATE_50 } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  subCell.border = { bottom: { style: 'thin', color: { argb: SLATE_200 } } };
  sheet.getRow(2).height = 20;
};

const addKpiStrip = (sheet, rowNum, items, totalCols) => {
  // Distribute items cleanly across totalCols
  const span = Math.max(1, Math.floor(totalCols / Math.max(1, items.length)));
  let col = 1;
  items.forEach((item, idx) => {
    const endCol = idx === items.length - 1 ? totalCols : Math.min(totalCols, col + span - 1);
    if (endCol > col) {
      sheet.mergeCells(rowNum, col, rowNum, endCol);
      sheet.mergeCells(rowNum + 1, col, rowNum + 1, endCol);
    }
    const labelCell = sheet.getCell(rowNum, col);
    labelCell.value = item.label;
    labelCell.font = { name: FONT_FAMILY, size: 8.5, bold: true, color: { argb: SLATE_600 } };
    labelCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: item.bg || SLATE_50 } };
    labelCell.alignment = { vertical: 'bottom', horizontal: 'center' };
    labelCell.border = {
      top: { style: 'thin', color: { argb: SLATE_200 } },
      left: { style: 'thin', color: { argb: SLATE_200 } },
      right: { style: 'thin', color: { argb: SLATE_200 } },
    };

    const valCell = sheet.getCell(rowNum + 1, col);
    valCell.value = item.formula ? { formula: item.formula } : item.value;
    if (item.numFmt) valCell.numFmt = item.numFmt;
    valCell.font = { name: FONT_FAMILY, size: 13, bold: true, color: { argb: item.fg || SLATE_900 } };
    valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: item.bg || SLATE_50 } };
    valCell.alignment = { vertical: 'middle', horizontal: 'center' };
    valCell.border = {
      bottom: { style: 'medium', color: { argb: item.accent || SLATE_200 } },
      left: { style: 'thin', color: { argb: SLATE_200 } },
      right: { style: 'thin', color: { argb: SLATE_200 } },
    };
    col = endCol + 1;
  });
  sheet.getRow(rowNum).height = 17;
  sheet.getRow(rowNum + 1).height = 24;
};

const styleHeaderRow = (row, bgHex = SLATE_800, height = 26) => {
  row.height = height;
  row.eachCell((cell) => {
    cell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgHex } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: bgHex } },
      bottom: { style: 'medium', color: { argb: SLATE_900 } },
      left: { style: 'thin', color: { argb: '334155' } },
      right: { style: 'thin', color: { argb: '334155' } },
    };
  });
};

const styleDataRow = (row, index = 0, { border = hairBorder, minHeight = 20 } = {}) => {
  const fill = index % 2 === 1 ? SLATE_50 : 'FFFFFF';
  row.height = minHeight;
  row.eachCell((cell) => {
    cell.border = border;
    if (!cell.font) cell.font = { name: FONT_FAMILY, size: 9.5, color: { argb: SLATE_800 } };
    if (!cell.fill || cell.fill.type !== 'pattern') {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    }
    if (!cell.alignment) cell.alignment = { vertical: 'middle', wrapText: true };
  });
};

const styleTotalRow = (row) => {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: SLATE_900 } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SLATE_100 } };
    cell.border = totalBorder;
  });
};

const estimateRowHeight = (values, colWidths, baseHeight = 20) => {
  let maxLines = 1;
  values.forEach((v, idx) => {
    if (v == null || typeof v === 'object') return;
    const width = Math.max(8, (colWidths[idx] || 14) - 2);
    const text = String(v);
    const lines = text.split('\n').reduce((acc, part) => acc + Math.max(1, Math.ceil(part.length / width)), 0);
    if (lines > maxLines) maxLines = lines;
  });
  return Math.min(90, Math.max(baseHeight, maxLines * 14.5 + 6));
};

const autoFitColumns = (sheet, minWidth = 10, maxWidth = 38, startRow = 3) => {
  const widths = [];
  sheet.columns.forEach((column, idx) => {
    let maxLen = minWidth;
    column.eachCell({ includeEmpty: false }, (cell, rowNumber) => {
      if (rowNumber < startRow) return;
      const val = cell.value && typeof cell.value === 'object' ? (cell.value.result ?? '') : (cell.value ?? '');
      const len = String(val).split('\n').reduce((m, s) => Math.max(m, s.length), 0) + 3;
      if (len > maxLen) maxLen = len;
    });
    const w = Math.min(maxWidth, Math.max(minWidth, maxLen));
    column.width = w;
    widths[idx] = w;
  });
  return widths;
};

const heatmapFillForValue = (val, maxVal) => {
  if (!val || val <= 0 || !maxVal) return { bg: 'FFFFFF', fg: SLATE_400 };
  const ratio = val / maxVal;
  if (ratio >= 0.8) return { bg: '0C4A6E', fg: 'FFFFFF' };
  if (ratio >= 0.6) return { bg: '0284C7', fg: 'FFFFFF' };
  if (ratio >= 0.4) return { bg: '38BDF8', fg: '082F49' };
  if (ratio >= 0.2) return { bg: 'BAE6FD', fg: '0C4A6E' };
  return { bg: 'E0F2FE', fg: '0C4A6E' };
};

const statusTint = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'closed' || s === 'resolved' || s === 'completed') return { bg: EMERALD_BG, fg: EMERALD_TEXT };
  if (s === 'cancelled') return { bg: ROSE_BG, fg: ROSE_TEXT };
  if (s === 'in_progress' || s === 'assigned' || s === 'verification_pending') return { bg: 'EFF6FF', fg: BLUE_ACCENT };
  return { bg: AMBER_BG, fg: AMBER_TEXT };
};

const buildTicketsWorkbook = async (rows = [], meta = {}) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpeedNet ISP Support';
  wb.created = new Date();
  const sheet = wb.addWorksheet('Support Tickets', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  const headers = [
    'Ticket No', 'Created Date', 'Office / Branch', 'PPPoE User', 'Phone',
    'Category', 'Connection', 'Priority', 'Special Care', 'Status',
    'Assigned Team', 'Created By', 'Solved Date', 'Description / Note',
  ];
  styleTitleBanner(
    sheet,
    meta.title || 'ISP Support Tickets Report',
    meta.subtitle || `Total: ${rows.length} ticket(s) · Asia/Dhaka`,
    headers.length
  );
  sheet.getRow(3).height = 6;
  styleHeaderRow(sheet.addRow(headers), SLATE_800, 28);

  const presetWidths = [14, 13, 18, 18, 15, 22, 16, 10, 20, 16, 22, 18, 13, 38];
  presetWidths.forEach((w, i) => { sheet.getColumn(i + 1).width = w; });

  rows.forEach((t, idx) => {
    const special = [
      t.is_on_call ? 'On-Call' : '',
      t.is_priority_user ? 'Night Issue' : '',
      t.is_vip_user ? 'VIP User' : '',
      t.is_qc_support ? 'QC (Legacy)' : '',
    ].filter(Boolean).join(', ') || 'Normal';
    const team = [t.assigned_to_name, t.additional_technician_names].filter(Boolean).join(', ') || 'Unassigned';
    const vals = [
      t.ticket_no || `TKT-${t.id}`,
      t.created_date || '',
      t.office_name || 'Corporate Office',
      t.pppoe_username || t.customer_snapshot?.pppoe_username || '—',
      t.phone || t.complaint_no || t.customer_snapshot?.phone || '—',
      t.category_name || t.subject || '—',
      t.connection_subtype ? `${t.connection_type} (${t.connection_subtype})` : (t.connection_type || '—'),
      String(t.priority || 'medium').toUpperCase(),
      special,
      String(t.status || '').replace(/_/g, ' ').toUpperCase(),
      team,
      t.created_by_name || '—',
      t.solved_date || '—',
      t.resolution_note || t.description || '',
    ];
    const row = sheet.addRow(vals);
    styleDataRow(row, idx, { minHeight: estimateRowHeight(vals, presetWidths, 20) });
    const st = statusTint(t.status);
    const sCell = row.getCell(10);
    sCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
    sCell.font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: st.fg } };
    sCell.alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(8).alignment = { vertical: 'middle', horizontal: 'center' };
    if (special !== 'Normal') {
      const spCell = row.getCell(9);
      spCell.font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: t.is_vip_user ? ROSE_TEXT : AMBER_TEXT } };
    }
  });

  sheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: Math.max(4, 4 + rows.length), column: headers.length },
  };
  applyPrintSetup(sheet, { landscape: true, fitToHeight: 0, repeatRows: '4:4' });
  return wb;
};

const buildRegisterWorkbook = async (report) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpeedNet ISP Support';
  wb.created = new Date();
  const sheet = wb.addWorksheet('Support Register', {
    views: [{ state: 'frozen', ySplit: 6, showGridLines: false }],
  });

  const headers = ['Created Date', 'PPPoE User ID', 'Connection Type', 'Phone Number', 'Problem Category', 'VLAN', 'Supported By'];
  const periodLabel = report.periodType === 'range'
    ? `${report.fromDate || ''} to ${report.toDate || ''}`
    : (report.day || report.month);
  styleTitleBanner(
    sheet,
    `Technician Support Register — ${periodLabel}`,
    `${report.periodType === 'range' ? 'Date range' : report.day ? 'Daily' : 'Monthly'} solved tickets traced by customer, category, VLAN, and supporting technician · Asia/Dhaka`,
    headers.length
  );
  addKpiStrip(sheet, 3, [
    { label: 'Solved Tickets', value: Number(report.summary?.tickets || 0), numFmt: NUM_FMT, accent: BLUE_ACCENT },
    { label: 'Unique Users', value: Number(report.summary?.uniqueUsers || 0), numFmt: NUM_FMT, accent: '0F766E' },
    { label: 'Active Technicians', value: Number(report.summary?.technicians || 0), numFmt: NUM_FMT, accent: 'D97706' },
  ], headers.length);
  sheet.getRow(5).height = 6;
  styleHeaderRow(sheet.addRow(headers), SLATE_800, 26);

  const rows = report.rows || [];
  rows.forEach((r, idx) => {
    const vals = [
      r.created_date ? formatDisplayDate(r.created_date) : '—',
      r.user_id || '—',
      r.connection_type || 'Unspecified',
      r.phone || '—',
      r.category_name || 'Uncategorized',
      r.vlan || 'Unknown',
      r.supported_by || 'Unassigned',
    ];
    const row = sheet.addRow(vals);
    styleDataRow(row, idx, { minHeight: 20 });
    row.getCell(2).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: TEAL_HEADER } };
  });

  autoFitColumns(sheet, 14, 34, 6);
  sheet.autoFilter = {
    from: { row: 6, column: 1 },
    to: { row: Math.max(6, 6 + rows.length), column: headers.length },
  };
  applyPrintSetup(sheet, { landscape: true, fitToHeight: 0, repeatRows: '6:6' });
  return wb;
};

const buildHeatmapWorkbook = async (heatmap, officeLabel = 'All Branches') => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpeedNet ISP Support';
  wb.created = new Date();
  const sheet = wb.addWorksheet('Tech Heatmap Matrix', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 6, showGridLines: false }],
  });

  const cats = heatmap.categories || [];
  const rows = heatmap.rows || [];
  const totalCols = 2 + cats.length + 1; // # | Technician | ...cats | Total

  styleTitleBanner(
    sheet,
    `Technician Work Performance Matrix — ${heatmap.periodLabel || heatmap.month}`,
    `Period: ${heatmap.periodLabel || heatmap.month} · Branch: ${officeLabel} · Both primary and co-assigned technicians are credited · Asia/Dhaka`,
    totalCols
  );

  const dataStartRow = 7;
  const dataEndRow = dataStartRow + rows.length - 1;
  const totalColLetter = colLetter(totalCols);

  addKpiStrip(sheet, 3, [
    { label: 'Tickets Solved', value: Number(heatmap.summary?.totalTicketsSolved || 0), numFmt: NUM_FMT, accent: BLUE_ACCENT },
    { label: 'Top Performer', value: heatmap.summary?.topPerformer ? `${heatmap.summary.topPerformer.name} (${heatmap.summary.topPerformer.count})` : '—', accent: 'D97706' },
    { label: 'Top Category', value: heatmap.summary?.topCategory ? `${heatmap.summary.topCategory.label} (${heatmap.summary.topCategory.count})` : '—', accent: '0F766E' },
    { label: 'Avg Resolution', value: heatmap.summary?.avgResolutionLabel || '—', accent: SLATE_600 },
  ], totalCols);

  sheet.getRow(5).height = 6;

  // Header row with angled compact category names so all 16 fit cleanly on 1 A4 Landscape page
  const headerRow = sheet.addRow(['#', 'Technician', ...cats.map((c) => c.label), 'Total']);
  styleHeaderRow(headerRow, SLATE_800, 92);
  headerRow.getCell(1).alignment = { vertical: 'bottom', horizontal: 'center' };
  headerRow.getCell(2).alignment = { vertical: 'bottom', horizontal: 'left', indent: 1 };
  cats.forEach((_, idx) => {
    const hCell = headerRow.getCell(3 + idx);
    hCell.alignment = { vertical: 'bottom', horizontal: 'center', textRotation: 60, wrapText: false };
    hCell.font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: 'FFFFFF' } };
  });
  headerRow.getCell(totalCols).alignment = { vertical: 'bottom', horizontal: 'center' };

  const maxVal = heatmap.summary?.maxCellCount || 0;
  const firstCatLetter = colLetter(3);
  const lastCatLetter = cats.length ? colLetter(2 + cats.length) : firstCatLetter;

  rows.forEach((tech, rowIdx) => {
    const rNum = dataStartRow + rowIdx;
    const rowVals = [
      rowIdx + 1,
      tech.name,
      ...cats.map((c) => Number(tech.counts?.[c.key] || 0)),
      cats.length ? { formula: `SUM(${firstCatLetter}${rNum}:${lastCatLetter}${rNum})` } : 0,
    ];
    const row = sheet.addRow(rowVals);
    row.height = 20;

    const rankCell = row.getCell(1);
    rankCell.font = { name: FONT_FAMILY, size: 9, bold: rowIdx < 3, color: { argb: rowIdx < 3 ? BLUE_ACCENT : SLATE_600 } };
    rankCell.alignment = { vertical: 'middle', horizontal: 'center' };
    rankCell.border = hairBorder;
    rankCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowIdx % 2 === 1 ? SLATE_50 : 'FFFFFF' } };

    const nameCell = row.getCell(2);
    nameCell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: SLATE_900 } };
    nameCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    nameCell.border = { ...hairBorder, right: { style: 'thin', color: { argb: 'CBD5E1' } } };
    nameCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowIdx % 2 === 1 ? SLATE_50 : 'FFFFFF' } };

    cats.forEach((c, idx) => {
      const cell = row.getCell(3 + idx);
      const count = Number(tech.counts?.[c.key] || 0);
      const colors = heatmapFillForValue(count, maxVal);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.bg } };
      cell.font = { name: FONT_FAMILY, size: 9.5, bold: count > 0, color: { argb: colors.fg } };
      cell.numFmt = NUM_FMT;
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = hairBorder;
    });

    const totalCell = row.getCell(totalCols);
    totalCell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: SLATE_900 } };
    totalCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SLATE_100 } };
    totalCell.numFmt = NUM_FMT;
    totalCell.alignment = { vertical: 'middle', horizontal: 'center' };
    totalCell.border = { ...hairBorder, left: { style: 'thin', color: { argb: 'CBD5E1' } } };
  });

  // Grand Totals row with live SUM formulas
  const totalVals = [
    '',
    `Total (${rows.length} Techs)`,
    ...cats.map((_, idx) => {
      const letter = colLetter(3 + idx);
      return rows.length ? { formula: `SUM(${letter}${dataStartRow}:${letter}${dataEndRow})` } : 0;
    }),
    rows.length ? { formula: `SUM(${totalColLetter}${dataStartRow}:${totalColLetter}${dataEndRow})` } : 0,
  ];
  const totalsRow = sheet.addRow(totalVals);
  styleTotalRow(totalsRow);
  totalsRow.eachCell((cell, colNum) => {
    cell.alignment = { vertical: 'middle', horizontal: colNum === 2 ? 'left' : 'center' };
    if (colNum >= 3) cell.numFmt = NUM_FMT;
  });

  // Quiet legend row below table
  const legendRowNum = totalsRow.number + 2;
  const legendItems = [
    { label: '0 / None (-)', bg: 'FFFFFF', fg: SLATE_600 },
    { label: 'Low', bg: 'E0F2FE', fg: '0C4A6E' },
    { label: 'Moderate', bg: 'BAE6FD', fg: '0C4A6E' },
    { label: 'Active', bg: '38BDF8', fg: '082F49' },
    { label: 'High', bg: '0284C7', fg: 'FFFFFF' },
    { label: 'Peak', bg: '0C4A6E', fg: 'FFFFFF' },
  ];
  sheet.getCell(legendRowNum, 2).value = 'Heat Scale:';
  sheet.getCell(legendRowNum, 2).font = { name: FONT_FAMILY, size: 8.5, bold: true, color: { argb: SLATE_600 } };
  sheet.getCell(legendRowNum, 2).alignment = { vertical: 'middle', horizontal: 'right' };
  legendItems.forEach((item, idx) => {
    const col = 3 + idx * 2;
    if (col + 1 <= totalCols) {
      sheet.mergeCells(legendRowNum, col, legendRowNum, col + 1);
      const lc = sheet.getCell(legendRowNum, col);
      lc.value = item.label;
      lc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: item.bg } };
      lc.font = { name: FONT_FAMILY, size: 8, bold: true, color: { argb: item.fg } };
      lc.alignment = { vertical: 'middle', horizontal: 'center' };
      lc.border = hairBorder;
    }
  });
  sheet.getRow(legendRowNum).height = 18;

  sheet.getColumn(1).width = 5;
  sheet.getColumn(2).width = 24;
  for (let i = 3; i < totalCols; i += 1) sheet.getColumn(i).width = 7.5;
  sheet.getColumn(totalCols).width = 9.5;

  applyPrintSetup(sheet, { landscape: true, fitToHeight: 1 });
  return wb;
};

const buildRepeatSupportWorkbook = async (report, officeLabel = 'All Branches') => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpeedNet ISP Support';
  wb.created = new Date();

  const users = report.rows || [];
  const summarySheet = wb.addWorksheet('Top Repeat Users', {
    views: [{ state: 'frozen', ySplit: 6, showGridLines: false }],
  });
  const sumHeaders = ['User ID', 'Branch', 'Total Visits', 'Recurring Categories', 'Technicians / Solved By', 'Same Tech Re-visit', 'Status'];
  styleTitleBanner(
    summarySheet,
    `Repeat Support & Recurring Issue Report — ${report.month}`,
    `Branch: ${officeLabel} · Accounts with 2+ non-cancelled support tickets in the month · Asia/Dhaka`,
    sumHeaders.length
  );
  addKpiStrip(summarySheet, 3, [
    { label: 'Monthly Tickets', value: Number(report.summary?.totalMonthlyTickets || 0), numFmt: NUM_FMT, accent: BLUE_ACCENT },
    { label: 'Repeat Tickets', value: Number(report.summary?.repeatSupportTickets || 0), numFmt: NUM_FMT, accent: 'D97706' },
    { label: 'Repeat Share', value: Number(report.summary?.repeatSupportPercent || 0) / 100, numFmt: PCT_FMT, accent: 'DC2626' },
    { label: 'Repeat Users', value: Number(report.summary?.affectedRepeatUsers || 0), numFmt: NUM_FMT, accent: '0F766E' },
  ], sumHeaders.length);
  summarySheet.getRow(5).height = 6;
  styleHeaderRow(summarySheet.addRow(sumHeaders), SLATE_800, 26);

  const sumWidths = [22, 18, 13, 36, 34, 22, 12];
  sumWidths.forEach((w, i) => { summarySheet.getColumn(i + 1).width = w; });

  users.forEach((u, idx) => {
    const techText = (u.technicians || []).map((t) => `${t.name} (${t.count}x)`).join(', ') || 'Unassigned';
    const vals = [
      u.userId,
      u.branch,
      u.totalVisits,
      u.categoriesSummary,
      techText,
      u.hasSameTechRevisitAlert ? 'YES — Same Tech Re-visit' : 'No',
      u.hasActiveTicket ? 'Active' : 'Closed',
    ];
    const row = summarySheet.addRow(vals);
    styleDataRow(row, idx, { minHeight: estimateRowHeight(vals, sumWidths, 22) });
    row.getCell(1).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: TEAL_HEADER } };
    row.getCell(3).numFmt = NUM_FMT;
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(3).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: u.totalVisits >= 5 ? ROSE_TEXT : (u.totalVisits >= 3 ? AMBER_TEXT : SLATE_900) } };
    if (u.hasSameTechRevisitAlert) {
      row.getCell(6).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ROSE_BG } };
      row.getCell(6).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: ROSE_TEXT } };
      row.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
    } else {
      row.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
    }
    row.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
    if (u.hasActiveTicket) {
      row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMBER_BG } };
      row.getCell(7).font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: AMBER_TEXT } };
    }
  });

  summarySheet.autoFilter = {
    from: { row: 6, column: 1 },
    to: { row: Math.max(6, 6 + users.length), column: sumHeaders.length },
  };
  applyPrintSetup(summarySheet, { landscape: true, fitToHeight: 0, repeatRows: '6:6' });

  // Sheet 2: Chronological Visit Timeline with customer grouping borders
  const detailSheet = wb.addWorksheet('Visit Timeline', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  const detHeaders = ['User ID', 'Ticket No', 'Date', 'Category', 'Resolution', 'Action / Remarks', 'Technicians', 'Re-visit Alert'];
  styleTitleBanner(
    detailSheet,
    `Repeat Support Visit Timeline — ${report.month}`,
    `Chronological history grouped by customer account`,
    detHeaders.length
  );
  detailSheet.getRow(3).height = 6;
  styleHeaderRow(detailSheet.addRow(detHeaders), SLATE_800, 26);

  const detWidths = [20, 14, 14, 22, 13, 38, 30, 22];
  detWidths.forEach((w, i) => { detailSheet.getColumn(i + 1).width = w; });

  let rowIdx = 0;
  for (const u of users) {
    (u.timeline || []).forEach((v, vIdx) => {
      const techs = (v.technicians || []).map((t) => `${t.name} (Visit #${t.visitNumber})`).join(', ') || 'Unassigned';
      const vals = [
        vIdx === 0 ? u.userId : '',
        v.ticketNo,
        v.displayDate,
        v.category,
        v.resolutionDuration,
        v.action,
        techs,
        v.sameTechRevisit ? 'Same Tech Re-visit' : '—',
      ];
      const row = detailSheet.addRow(vals);
      const border = vIdx === 0 && rowIdx > 0 ? groupTopBorder : hairBorder;
      styleDataRow(row, rowIdx++, { border, minHeight: estimateRowHeight(vals, detWidths, 20) });
      if (vIdx === 0) {
        row.getCell(1).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: TEAL_HEADER } };
      }
      row.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
      row.getCell(8).alignment = { vertical: 'middle', horizontal: 'center' };
      if (v.sameTechRevisit) {
        row.getCell(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ROSE_BG } };
        row.getCell(8).font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: ROSE_TEXT } };
      }
    });
  }

  detailSheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: Math.max(4, 4 + rowIdx), column: detHeaders.length },
  };
  applyPrintSetup(detailSheet, { landscape: true, fitToHeight: 0, repeatRows: '4:4' });
  return wb;
};

const buildOperationsClosingWorkbook = async (ops) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpeedNet ISP Support';
  wb.created = new Date();

  const summarySheet = wb.addWorksheet('Closing Summary', {
    views: [{ state: 'frozen', ySplit: 6, showGridLines: false }],
  });
  styleTitleBanner(
    summarySheet,
    `ISP Operations & Daily Closing Report — ${formatDisplayDate(ops.date)}`,
    `Branch: ${ops.officeName} · Opening: ${formatTime12h(ops.closingLog?.opening_time)} · Closing: ${formatTime12h(ops.closingLog?.closing_time)} · ONU Open: ${ops.closingLog?.onu_open_count || 0} · Maintenance: ${ops.closingLog?.maintenance_count || 0}`,
    4
  );

  addKpiStrip(summarySheet, 3, [
    { label: 'Active Tasks', value: Number(ops.summary?.active || 0), numFmt: NUM_FMT, accent: BLUE_ACCENT },
    { label: "Today's Tasks", value: Number(ops.summary?.todaysTasks || 0), numFmt: NUM_FMT, accent: SLATE_800 },
    { label: 'Completed', value: Number(ops.summary?.completed || 0), numFmt: NUM_FMT, accent: '059669', bg: EMERALD_BG, fg: EMERALD_TEXT },
    { label: 'Completion Rate', formula: 'IF(B4>0,C4/B4,0)', numFmt: PCT_FMT, accent: '0F766E' },
  ], 4);
  summarySheet.getRow(5).height = 6;

  styleHeaderRow(summarySheet.addRow(['Section', 'Metric / Category', 'Count', 'Notes']), SLATE_800, 26);

  const nc = ops.summary?.newConnection || {};
  const cs = ops.summary?.customerService || {};
  const sl = ops.closingLog?.slotting_breakdown || {};
  const ex = ops.closingLog?.extra_metrics || {};

  const addSection = (title, items) => {
    const startR = summarySheet.rowCount + 1;
    items.forEach(([label, val, note], i) => {
      const row = summarySheet.addRow([i === 0 ? title : '', label, Number(val || 0), note || '']);
      styleDataRow(row, i, { minHeight: 20 });
      row.getCell(1).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: TEAL_HEADER } };
      row.getCell(3).numFmt = NUM_FMT;
      row.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
    });
    const endR = summarySheet.rowCount;
    const tRow = summarySheet.addRow([
      '',
      `${title} Total`,
      { formula: `SUM(C${startR}:C${endR})` },
      '',
    ]);
    styleTotalRow(tRow);
    tRow.getCell(3).numFmt = NUM_FMT;
    tRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
  };

  addSection('1. New Connection', [
    ['Fiber Optic', nc.fiber || 0],
    ['Re-Connection', nc.reConnection || 0],
    ['Conseal', nc.conseal || 0],
  ]);
  addSection('2. Slotting Connection', [
    ['Fiber to Fiber', sl.fiber_to_fiber || 0],
    ['Cat to Fiber', sl.cat_to_fiber || 0],
    ['Conseal to Fiber', sl.console_to_fiber || 0],
    ['Room Shifting', sl.room_shifting || 0],
  ]);
  addSection('3. Customer Service', [
    ['No Connection', cs.noConnection || 0],
    ['DB / PON Issue', cs.dbIssue || 0],
    ['Frequently Disconnect', cs.frequentlyDisconnect || 0],
    ['DHCP Connection', cs.dhcp || 0],
    ['Router Configure', cs.routerConfigure || 0],
    ['Password Change', cs.passwordChange || 0],
    ['ONU LOSS', cs.onuLoss || 0],
    ['Slow / Others', cs.others || 0],
  ]);
  addSection('4. Maintenance & Extra', [
    ['Wall Fees', ex.wall_fees || 0],
    ['Area Maintenance', ex.area_maintenance || 0],
    ['VLAN Maintenance', ex.vlan_maintenance || 0],
    ['TJ Box Repair', ex.tj_box_repair || 0],
  ]);

  if (ops.closingLog?.custom_notes) {
    const noteRow = summarySheet.addRow(['Closing Note', ops.closingLog.custom_notes, '', '']);
    summarySheet.mergeCells(noteRow.number, 2, noteRow.number, 4);
    noteRow.getCell(1).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: SLATE_600 } };
    noteRow.getCell(2).font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: SLATE_800 } };
    noteRow.getCell(2).alignment = { vertical: 'middle', wrapText: true };
    noteRow.height = 28;
  }

  summarySheet.getColumn(1).width = 24;
  summarySheet.getColumn(2).width = 28;
  summarySheet.getColumn(3).width = 12;
  summarySheet.getColumn(4).width = 26;
  applyPrintSetup(summarySheet, { landscape: false, fitToHeight: 1 });

  // Sheet 2: Daily Team Schedule with live SUM & completion %
  const teams = ops.teams || [];
  const teamSheet = wb.addWorksheet('Daily Team Schedule', {
    views: [{ state: 'frozen', ySplit: 4, showGridLines: false }],
  });
  styleTitleBanner(teamSheet, `Daily Team Schedule — ${formatDisplayDate(ops.date)}`, `Branch: ${ops.officeName}`, 7);
  teamSheet.getRow(3).height = 6;
  styleHeaderRow(teamSheet.addRow(['Team', 'Group', 'Display Name', 'Assigned Members', 'Tasks', 'Completed', 'Completion %']), SLATE_800, 26);

  const tStart = 5;
  teams.forEach((t, idx) => {
    const rNum = tStart + idx;
    const members = (t.members || []).map((m) => m.name).join(', ') || 'Unassigned';
    const row = teamSheet.addRow([
      t.team_code,
      String(t.team_group || '').replace(/_/g, ' ').toUpperCase(),
      t.display_name,
      members,
      Number(t.taskTotal || 0),
      Number(t.completedCount || 0),
      { formula: `IF(E${rNum}>0,F${rNum}/E${rNum},0)` },
    ]);
    styleDataRow(row, idx, { minHeight: estimateRowHeight([t.team_code, '', t.display_name, members], [10, 18, 26, 38], 20) });
    row.getCell(1).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: SLATE_900 } };
    row.getCell(5).numFmt = NUM_FMT; row.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(6).numFmt = NUM_FMT; row.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(7).numFmt = PCT_FMT; row.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
  });
  if (teams.length) {
    const tEnd = tStart + teams.length - 1;
    const fRow = teamSheet.addRow([
      'Total', '', '', `${teams.length} team(s)`,
      { formula: `SUM(E${tStart}:E${tEnd})` },
      { formula: `SUM(F${tStart}:F${tEnd})` },
      { formula: `IF(E${tEnd + 1}>0,F${tEnd + 1}/E${tEnd + 1},0)` },
    ]);
    styleTotalRow(fRow);
    fRow.getCell(5).numFmt = NUM_FMT; fRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    fRow.getCell(6).numFmt = NUM_FMT; fRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
    fRow.getCell(7).numFmt = PCT_FMT; fRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
  }
  autoFitColumns(teamSheet, 11, 40, 4);
  applyPrintSetup(teamSheet, { landscape: true, fitToHeight: 1 });

  addCategoryReportWorksheet(wb, {
    sheetName: 'Work Per Person',
    title: `Total Work Per Person — ${formatDisplayDate(ops.date)}`,
    subtitle: `Branch: ${ops.officeName} · All teams combined`,
    sectionTitle: 'ALL TICKET CATEGORIES BY TECHNICIAN',
    entities: ops.workPerPerson || [],
  });

  addCategoryReportWorksheet(wb, {
    sheetName: 'Single Support',
    title: `Total Single Support — ${formatDisplayDate(ops.date)}`,
    subtitle: `Branch: ${ops.officeName} · Single-support team members & solo tickets`,
    sectionTitle: 'SINGLE SUPPORT CATEGORIES BY TECHNICIAN',
    entities: ops.singleSupport || [],
  });

  // Sheet 5: Monthly Team Ranking with Share % formula
  const ranking = ops.monthlyRanking || [];
  const rankSheet = wb.addWorksheet('Monthly Ranking', {
    views: [{ state: 'frozen', ySplit: 4, showGridLines: false }],
  });
  styleTitleBanner(rankSheet, `Monthly Team Ranking — ${ops.month || String(ops.date || '').slice(0, 7)}`, `Branch: ${ops.officeName}`, 6);
  rankSheet.getRow(3).height = 6;
  styleHeaderRow(rankSheet.addRow(['Rank', 'Team Code', 'Display Name', 'Group', 'Monthly Completed', 'Share %']), SLATE_800, 26);

  const rStart = 5;
  const rEnd = rStart + ranking.length - 1;
  ranking.forEach((r, idx) => {
    const rNum = rStart + idx;
    const row = rankSheet.addRow([
      idx + 1,
      r.team_code,
      r.display_name || r.team_code,
      String(r.team_group || '').replace(/_/g, ' ').toUpperCase(),
      Number(r.total || 0),
      ranking.length ? { formula: `IF(SUM($E$${rStart}:$E$${rEnd})>0,E${rNum}/SUM($E$${rStart}:$E$${rEnd}),0)` } : 0,
    ]);
    styleDataRow(row, idx, { minHeight: 20 });
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(1).font = { name: FONT_FAMILY, size: 9.5, bold: idx < 3, color: { argb: idx < 3 ? BLUE_ACCENT : SLATE_600 } };
    row.getCell(2).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: SLATE_900 } };
    row.getCell(5).numFmt = NUM_FMT; row.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(6).numFmt = PCT_FMT; row.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
  });
  if (ranking.length) {
    const fRow = rankSheet.addRow([
      '', 'Total', '', '',
      { formula: `SUM(E${rStart}:E${rEnd})` },
      { formula: `SUM(F${rStart}:F${rEnd})` },
    ]);
    styleTotalRow(fRow);
    fRow.getCell(5).numFmt = NUM_FMT; fRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    fRow.getCell(6).numFmt = PCT_FMT; fRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
  }
  autoFitColumns(rankSheet, 10, 34, 4);
  applyPrintSetup(rankSheet, { landscape: false, fitToHeight: 1 });

  return wb;
};

const addCategoryReportSection = (sheet, {
  sectionTitle,
  entities,
  maxEntityCount,
  sectionColor = BLUE_ACCENT,
  headerColor = SLATE_800,
  compact = false,
}) => {
  const columnCount = maxEntityCount + 2;
  const sectionRow = sheet.addRow([sectionTitle, ...Array(columnCount - 1).fill('')]);
  sectionRow.height = compact ? 17 : 19;
  sectionRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colNumber === 1 ? sectionColor : SLATE_800 } };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFFFFF' } } };
  });
  sectionRow.getCell(1).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FFFFFF' } };
  sectionRow.getCell(1).alignment = { vertical: 'middle', indent: 1 };

  const headers = [
    'Category',
    ...entities.map((item) => item.name),
    ...Array(maxEntityCount - entities.length).fill(''),
    'In Total',
  ];
  styleHeaderRow(sheet.addRow(headers), headerColor, compact ? 24 : 30);

  REPORT_CATEGORIES.forEach(([key, label], idx) => {
    const categoryTotal = entities.reduce((sum, item) => sum + Number(item.categoryCounts?.[key] || 0), 0);
    const values = [
      label,
      ...entities.map((item) => Number(item.categoryCounts?.[key] || 0)),
      ...Array(maxEntityCount - entities.length).fill(''),
      categoryTotal,
    ];
    const row = sheet.addRow(values);
    styleDataRow(row, idx, { minHeight: compact ? 14 : 18 });
    row.getCell(1).font = { name: FONT_FAMILY, size: compact ? 8.5 : 9.5, bold: true, color: { argb: SLATE_900 } };
    for (let col = 2; col <= columnCount; col += 1) {
      row.getCell(col).numFmt = NUM_FMT;
      row.getCell(col).alignment = { vertical: 'middle', horizontal: 'center' };
    }
    row.getCell(columnCount).font = { name: FONT_FAMILY, size: compact ? 8.5 : 9.5, bold: true, color: { argb: SLATE_900 } };
    row.getCell(columnCount).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SLATE_50 } };
  });

  const totalRow = sheet.addRow([
    'All Tickets',
    ...entities.map((item) => Number(item.total || 0)),
    ...Array(maxEntityCount - entities.length).fill(''),
    entities.reduce((sum, item) => sum + Number(item.total || 0), 0),
  ]);
  styleTotalRow(totalRow);
  for (let col = 2; col <= columnCount; col += 1) {
    totalRow.getCell(col).numFmt = NUM_FMT;
    totalRow.getCell(col).alignment = { vertical: 'middle', horizontal: 'center' };
  }
};

const setCategoryReportColumns = (sheet, entityGroups, maxEntityCount) => {
  sheet.getColumn(1).width = 28;
  for (let idx = 0; idx < maxEntityCount; idx += 1) {
    const nameLength = entityGroups.reduce(
      (maxLength, entities) => Math.max(maxLength, String(entities[idx]?.name || '').length),
      0
    );
    sheet.getColumn(idx + 2).width = Math.min(20, Math.max(12, nameLength + 2));
  }
  sheet.getColumn(maxEntityCount + 2).width = 13;
};

const addCategoryReportWorksheet = (wb, { sheetName, title, subtitle, sectionTitle, entities }) => {
  const sheet = wb.addWorksheet(sheetName, {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 5, showGridLines: false }],
  });
  const maxEntityCount = entities.length;
  const columnCount = maxEntityCount + 2;
  styleTitleBanner(sheet, title, subtitle, columnCount);
  sheet.getRow(3).height = 5;
  addCategoryReportSection(sheet, {
    sectionTitle,
    entities,
    maxEntityCount,
  });
  setCategoryReportColumns(sheet, [entities], maxEntityCount);
  applyPrintSetup(sheet, { landscape: true, fitToWidth: 1, fitToHeight: 1 });
  sheet.pageSetup.printArea = `A1:${colLetter(columnCount)}${sheet.rowCount}`;
  return sheet;
};

const addOperationsTableWorksheet = (wb, ops, report) => {
  const isTeamWork = report === 'team-work';
  const period = ops.techFilterMode === 'month'
    ? String(ops.techMonth || ops.month || '').trim()
    : formatDisplayDate(ops.techDate || ops.date);
  addCategoryReportWorksheet(wb, {
    sheetName: isTeamWork ? 'Team Work' : 'Single Support',
    title: isTeamWork
      ? `Total Work Per Fiber & Maintenance Team — ${period}`
      : `Total Single Support — ${period}`,
    subtitle: `Branch: ${ops.officeName} · ${ops.techFilterMode === 'month' ? 'Month' : 'Date'} report`,
    sectionTitle: isTeamWork
      ? 'TEAM-WISE TICKET CATEGORY BREAKDOWN'
      : 'TECHNICIAN-WISE SINGLE SUPPORT BREAKDOWN',
    entities: isTeamWork ? (ops.workPerTeam || []) : (ops.singleSupport || []),
  });
};

const addCombinedOperationsWorksheet = (wb, ops) => {
  const teams = ops.workPerTeam || [];
  const technicians = ops.singleSupport || [];
  const period = ops.techFilterMode === 'month'
    ? String(ops.techMonth || ops.month || '').trim()
    : formatDisplayDate(ops.techDate || ops.date);
  const maxEntityCount = Math.max(teams.length, technicians.length);
  const columnCount = maxEntityCount + 2;
  const sheet = wb.addWorksheet('Operations Reports', {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 5, showGridLines: false }],
  });
  styleTitleBanner(
    sheet,
    `Operations Team Reports — ${period}`,
    `Branch: ${ops.officeName} · Team work and single support · All categories`,
    columnCount
  );
  sheet.getRow(3).height = 4;
  addCategoryReportSection(sheet, {
    sectionTitle: '1. FIBER & MAINTENANCE TEAM-WISE REPORT',
    entities: teams,
    maxEntityCount,
    sectionColor: BLUE_ACCENT,
    compact: true,
  });
  sheet.addRow([]).height = 4;
  addCategoryReportSection(sheet, {
    sectionTitle: '2. SINGLE SUPPORT TECHNICIAN-WISE REPORT',
    entities: technicians,
    maxEntityCount,
    sectionColor: '0F766E',
    headerColor: '115E59',
    compact: true,
  });
  setCategoryReportColumns(sheet, [teams, technicians], maxEntityCount);
  applyPrintSetup(sheet, { landscape: true, fitToWidth: 1, fitToHeight: 1 });
  sheet.pageSetup.printArea = `A1:${colLetter(columnCount)}${sheet.rowCount}`;
};

const buildOperationsTableWorkbook = async (ops, report) => {
  if (report !== 'all' && !['team-work', 'single-support'].includes(report)) {
    throw new Error('Unsupported operations report type.');
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpeedNet ISP Support';
  wb.created = new Date();
  if (report === 'all') addCombinedOperationsWorksheet(wb, ops);
  else addOperationsTableWorksheet(wb, ops, report);
  return wb;
};

const buildVerificationAnalyticsWorkbook = async (rows = [], month = '') => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpeedNet ISP Support';
  wb.created = new Date();
  const sheet = wb.addWorksheet('Verification Analytics', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  const headers = ['Ticket No', 'Office', 'PPPoE User', 'Category', 'Technician(s)', 'Caller', 'Outcome', 'Attempt Date', 'Note'];
  styleTitleBanner(
    sheet,
    `Verification Call Analytics — ${month}`,
    `Total attempts: ${rows.length} · Customer phone numbers excluded for privacy · Asia/Dhaka`,
    headers.length
  );
  sheet.getRow(3).height = 6;
  styleHeaderRow(sheet.addRow(headers), SLATE_800, 26);

  const widths = [14, 18, 20, 22, 26, 20, 16, 17, 36];
  widths.forEach((w, i) => { sheet.getColumn(i + 1).width = w; });

  rows.forEach((r, idx) => {
    const techNames = [r.assigned_to_name, r.additional_technician_names].filter(Boolean).join(', ') || '—';
    const vals = [
      r.ticket_no || `TKT-${r.ticket_id}`,
      r.office_name || '—',
      r.pppoe_username || '—',
      r.category_name || '—',
      techNames,
      r.caller_name || '—',
      String(r.outcome || '').replace(/_/g, ' ').toUpperCase(),
      r.started_date || '—',
      r.note || '',
    ];
    const row = sheet.addRow(vals);
    styleDataRow(row, idx, { minHeight: estimateRowHeight(vals, widths, 20) });
    const st = statusTint(r.outcome);
    const outCell = row.getCell(7);
    outCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
    outCell.font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: st.fg } };
    outCell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  sheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: Math.max(4, 4 + rows.length), column: headers.length },
  };
  applyPrintSetup(sheet, { landscape: true, fitToHeight: 0, repeatRows: '4:4' });
  return wb;
};

module.exports = {
  buildTicketsWorkbook,
  buildRegisterWorkbook,
  buildHeatmapWorkbook,
  buildRepeatSupportWorkbook,
  buildOperationsClosingWorkbook,
  buildOperationsTableWorkbook,
  buildVerificationAnalyticsWorkbook,
};
