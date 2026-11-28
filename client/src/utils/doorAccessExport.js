// Rows for the Door Access feed Excel export. Pure function so it can be tested
// without a browser or workbook writer. Only whitelisted fields are emitted:
// the biometric PIN is never exported, and unmatched punches get a neutral label.
export const UNMATCHED_LABEL = 'Unknown / Unmatched punch';

const cell = (value, fallback = '-') => {
  if (value === undefined || value === null) return fallback;
  const text = String(value).trim();
  return text === '' || text === 'undefined' || text === 'null' ? fallback : text;
};

export const buildFeedExportRows = (feedLogs, formatTime) =>
  (Array.isArray(feedLogs) ? feedLogs : []).map((log, i) => ({
    'ক্রমিক': i + 1,
    'Punch Time': cell(formatTime(log?.punch_time), '-'),
    'Name': cell(log?.full_name, UNMATCHED_LABEL),
    'Employee ID': cell(log?.employee_id),
    'Department': cell(log?.department),
    'Device': cell(log?.device_name || log?.device_sn),
    'Location': cell(log?.device_location),
    'Method': cell(log?.verify_mode, 'Face'),
  }));
