import ExcelJS from 'exceljs';
import { formatDateTime } from './formatters';

const TITLE_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
const META_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
const ZEBRA_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

const safeTime = (v) => {
  if (!v) return '-';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : formatDateTime(d);
};

const styleHeaderRow = (ws, title, subtitle, headers, widths) => {
  const colCount = headers.length;
  ws.mergeCells(1, 1, 1, colCount);
  const tCell = ws.getCell(1, 1);
  tCell.value = title;
  tCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  tCell.fill = TITLE_FILL;
  tCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 26;

  ws.mergeCells(2, 1, 2, colCount);
  const mCell = ws.getCell(2, 1);
  mCell.value = subtitle;
  mCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  mCell.fill = META_FILL;
  mCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 20;

  ws.addRow([]);

  const hRow = ws.addRow(headers);
  hRow.height = 22;
  hRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = HEADER_FILL;
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });

  widths.forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });
};

const appendDataRows = (ws, rows) => {
  rows.forEach((vals, idx) => {
    const row = ws.addRow(vals);
    row.eachCell((cell) => {
      cell.border = THIN_BORDER;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      if (idx % 2 === 1) cell.fill = ZEBRA_FILL;
      cell.alignment = { vertical: 'top', wrapText: true };
    });
  });
};

export const exportSystemLogsExcel = async (data = {}, meta = {}) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Speed Net Khulna';
  wb.created = new Date();

  const subtitle = [
    `Source: ${meta.source || 'all'}`,
    meta.from || meta.to ? `Range: ${meta.from || '...'} -> ${meta.to || '...'}` : null,
    meta.search ? `Search: "${meta.search}"` : null,
    `Exported: ${new Date().toLocaleString('en-GB')}`,
  ]
    .filter(Boolean)
    .join('  |  ');

  const auditRows = Array.isArray(data?.audit) ? data.audit : data?.audit?.rows || [];
  if (meta.source === 'all' || meta.source === 'audit') {
    const ws = wb.addWorksheet('Audit Logs', { views: [{ state: 'frozen', ySplit: 4 }] });
    styleHeaderRow(
      ws,
      'Speed Net Khulna — Activity & Audit Logs',
      subtitle,
      ['ID', 'Time', 'User ID', 'User Name', 'Role', 'Action', 'Method', 'Route', 'Status', 'Duration (ms)', 'IP Address', 'Result', 'Error'],
      [10, 22, 10, 22, 18, 28, 10, 34, 10, 14, 18, 12, 36],
    );
    appendDataRows(
      ws,
      auditRows.map((r) => [
        r.id ?? '-',
        safeTime(r.created_at),
        r.user_id ?? '-',
        r.user_name || '-',
        r.role_name || '-',
        r.action_type || '-',
        r.http_method || '-',
        r.route_path || '-',
        r.response_status ?? '-',
        r.duration_ms ?? '-',
        r.ip_address || '-',
        r.success ? 'Success' : 'Failed',
        r.error_message || '',
      ]),
    );
  }

  const securityRows = Array.isArray(data?.security) ? data.security : data?.security?.rows || [];
  if (meta.source === 'all' || meta.source === 'security') {
    const ws = wb.addWorksheet('Security Events', { views: [{ state: 'frozen', ySplit: 4 }] });
    styleHeaderRow(
      ws,
      'Speed Net Khulna — Security & Auth Events',
      subtitle,
      ['ID', 'Time', 'User ID', 'User Name', 'Role', 'Event', 'Method', 'Route', 'Status', 'IP Address', 'Result', 'Error'],
      [10, 22, 10, 22, 18, 28, 10, 34, 10, 18, 12, 36],
    );
    appendDataRows(
      ws,
      securityRows.map((r) => [
        r.id ?? '-',
        safeTime(r.created_at),
        r.user_id ?? '-',
        r.user_name || '-',
        r.role_name || '-',
        r.action_type || '-',
        r.http_method || '-',
        r.route_path || '-',
        r.response_status ?? '-',
        r.ip_address || '-',
        r.success ? 'Success' : 'Failed',
        r.error_message || '',
      ]),
    );
  }

  const finRows = Array.isArray(data?.financial) ? data.financial : data?.financial?.rows || [];
  if (meta.source === 'all' || meta.source === 'financial') {
    const ws = wb.addWorksheet('Financial Audit', { views: [{ state: 'frozen', ySplit: 4 }] });
    styleHeaderRow(
      ws,
      'Speed Net Khulna — Reseller Financial Audit Logs',
      subtitle,
      ['ID', 'Time', 'Reseller ID', 'Reseller Name', 'Actor ID', 'Actor Name', 'Action', 'Field', 'Old Value', 'New Value', 'Delta (BDT)', 'Note'],
      [10, 22, 12, 26, 10, 22, 26, 18, 18, 18, 15, 34],
    );
    appendDataRows(
      ws,
      finRows.map((r) => [
        r.id ?? '-',
        safeTime(r.created_at),
        r.reseller_id ?? '-',
        r.reseller_name || '-',
        r.actor_user_id ?? '-',
        r.actor_user_name || '-',
        r.action_type || '-',
        r.field_name || '-',
        r.old_value ?? '-',
        r.new_value ?? '-',
        r.amount_delta !== null && r.amount_delta !== undefined ? Number(r.amount_delta) : '-',
        r.note || '',
      ]),
    );
  }

  const errRows = Array.isArray(data?.errors) ? data.errors : data?.errors?.rows || [];
  if (meta.source === 'all' || meta.source === 'errors') {
    const ws = wb.addWorksheet('App Errors', { views: [{ state: 'frozen', ySplit: 4 }] });
    styleHeaderRow(
      ws,
      'Speed Net Khulna — Application Errors',
      subtitle,
      ['ID', 'Time', 'Source', 'Status', 'User ID', 'Method', 'Route', 'Message', 'Resolved By', 'Note', 'Stack Preview'],
      [10, 22, 18, 12, 10, 10, 32, 42, 20, 24, 54],
    );
    appendDataRows(
      ws,
      errRows.map((r) => [
        r.id ?? '-',
        safeTime(r.created_at),
        r.source || '-',
        r.status || 'open',
        r.user_id ?? '-',
        r.http_method || '-',
        r.route_path || '-',
        r.message || '',
        r.resolved_by_name || '-',
        r.resolution_note || '',
        String(r.stack || '').slice(0, 1000),
      ]),
    );
  }

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `system-logs-${meta.source || 'all'}-${stamp}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
