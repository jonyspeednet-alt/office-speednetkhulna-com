import ExcelJS from 'exceljs';

const safeExcelCell = (raw) => {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date) return raw.toISOString();
  if (typeof raw === 'number' || typeof raw === 'boolean') return raw;
  const str = typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
};

const addLogSheet = (workbook, name, columns, rows, mapper) => {
  const sheet = workbook.addWorksheet(name);
  sheet.columns = columns;
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    sheet.addRow(mapper(row));
  }
};

export const exportSystemLogsExcel = async (payload = {}, filters = {}) => {
  const workbook = new ExcelJS.Workbook();
  const audit = Array.isArray(payload.audit) ? payload.audit : [];
  const security = Array.isArray(payload.security) ? payload.security : [];
  const financial = Array.isArray(payload.financial) ? payload.financial : [];
  const errors = Array.isArray(payload.errors) ? payload.errors : [];

  if (audit.length || filters.source === 'audit' || filters.source === 'all') {
    addLogSheet(
      workbook,
      'Audit Logs',
      [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Time', key: 'created_at', width: 22 },
        { header: 'User', key: 'user_name', width: 22 },
        { header: 'Role', key: 'role_name', width: 16 },
        { header: 'Action', key: 'action_type', width: 26 },
        { header: 'Method', key: 'http_method', width: 10 },
        { header: 'Route', key: 'route_path', width: 34 },
        { header: 'Status', key: 'response_status', width: 10 },
        { header: 'IP Address', key: 'ip_address', width: 18 },
        { header: 'Duration (ms)', key: 'duration_ms', width: 14 },
        { header: 'Error', key: 'error_message', width: 36 },
      ],
      audit,
      (r) => ({
        id: r.id,
        created_at: safeExcelCell(r.created_at),
        user_name: safeExcelCell(r.user_name || r.user_id || ''),
        role_name: safeExcelCell(r.role_name || ''),
        action_type: safeExcelCell(r.action_type || ''),
        http_method: safeExcelCell(r.http_method || ''),
        route_path: safeExcelCell(r.route_path || ''),
        response_status: r.response_status ?? '',
        ip_address: safeExcelCell(r.ip_address || ''),
        duration_ms: r.duration_ms ?? '',
        error_message: safeExcelCell(r.error_message || ''),
      })
    );
  }

  if (security.length || filters.source === 'security') {
    addLogSheet(
      workbook,
      'Security Logs',
      [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Time', key: 'created_at', width: 22 },
        { header: 'Action', key: 'action_type', width: 26 },
        { header: 'User', key: 'user_name', width: 22 },
        { header: 'IP Address', key: 'ip_address', width: 18 },
        { header: 'Status', key: 'response_status', width: 10 },
        { header: 'Route', key: 'route_path', width: 34 },
        { header: 'Error', key: 'error_message', width: 36 },
      ],
      security,
      (r) => ({
        id: r.id,
        created_at: safeExcelCell(r.created_at),
        action_type: safeExcelCell(r.action_type || ''),
        user_name: safeExcelCell(r.user_name || r.user_id || ''),
        ip_address: safeExcelCell(r.ip_address || ''),
        response_status: r.response_status ?? '',
        route_path: safeExcelCell(r.route_path || ''),
        error_message: safeExcelCell(r.error_message || ''),
      })
    );
  }

  if (financial.length || filters.source === 'financial') {
    addLogSheet(
      workbook,
      'Financial Logs',
      [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Time', key: 'created_at', width: 22 },
        { header: 'Reseller ID', key: 'reseller_id', width: 12 },
        { header: 'Reseller', key: 'reseller_name', width: 24 },
        { header: 'Actor', key: 'actor_user_name', width: 22 },
        { header: 'Actor Role', key: 'actor_role', width: 16 },
        { header: 'Action', key: 'action_type', width: 24 },
        { header: 'Reference / Field', key: 'field_or_ref', width: 24 },
        { header: 'Amount Before', key: 'amount_before', width: 15 },
        { header: 'Amount After', key: 'amount_after', width: 15 },
        { header: 'Amount Delta', key: 'amount_delta', width: 15 },
        { header: 'Due Before', key: 'due_before', width: 14 },
        { header: 'Due After', key: 'due_after', width: 14 },
        { header: 'Note', key: 'note', width: 36 },
      ],
      financial,
      (r) => ({
        id: r.id,
        created_at: safeExcelCell(r.created_at),
        reseller_id: r.reseller_id ?? '',
        reseller_name: safeExcelCell(r.reseller_name || ''),
        actor_user_name: safeExcelCell(r.actor_user_name || r.actor_user_id || ''),
        actor_role: safeExcelCell(r.actor_role || ''),
        action_type: safeExcelCell(r.action_type || ''),
        field_or_ref: safeExcelCell(r.field_name || r.reference_table || r.entity_type || ''),
        amount_before: safeExcelCell(r.amount_before ?? r.old_value ?? ''),
        amount_after: safeExcelCell(r.amount_after ?? r.new_value ?? ''),
        amount_delta: r.amount_delta ?? '',
        due_before: r.due_before ?? '',
        due_after: r.due_after ?? '',
        note: safeExcelCell(r.note ?? r.notes ?? ''),
      })
    );
  }

  if (errors.length || filters.source === 'errors') {
    addLogSheet(
      workbook,
      'App Errors',
      [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Time', key: 'created_at', width: 22 },
        { header: 'Source', key: 'source', width: 18 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Method', key: 'http_method', width: 10 },
        { header: 'Route', key: 'route_path', width: 34 },
        { header: 'Message', key: 'message', width: 50 },
      ],
      errors,
      (r) => ({
        id: r.id,
        created_at: safeExcelCell(r.created_at),
        source: safeExcelCell(r.source || ''),
        status: safeExcelCell(r.status || 'open'),
        http_method: safeExcelCell(r.http_method || ''),
        route_path: safeExcelCell(r.route_path || ''),
        message: safeExcelCell(r.message || ''),
      })
    );
  }

  if (workbook.worksheets.length === 0) {
    workbook.addWorksheet('System Logs');
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `system_logs_${filters.source || 'all'}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
