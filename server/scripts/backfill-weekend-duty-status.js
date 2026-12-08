#!/usr/bin/env node

/**
 * One-time data backfill for Weekend Duty.
 *
 * Policy: Weekend Duty counts as a normal working day only when a full shift
 * (minus the employee's grace period) was worked. Older rows were marked
 * 'Weekend Duty' for any weekend punch, so short visits are reclassified to
 * 'Weekend'.
 *
 * Data-only backfill: no schema change is required.
 *
 * Usage:
 *   node server/scripts/backfill-weekend-duty-status.js                         # dry run (all dates)
 *   node server/scripts/backfill-weekend-duty-status.js --from=2026-12-01       # dry run for a range
 *   node server/scripts/backfill-weekend-duty-status.js --from=2026-12-01 --to=2026-12-31 --apply
 *   node server/scripts/backfill-weekend-duty-status.js --apply --log=/tmp/backfill.json
 *   node server/scripts/backfill-weekend-duty-status.js --revert=/tmp/backfill.json
 *
 * Only rows that have both first_in and last_out are considered, so a missing
 * out-punch never demotes someone who actually worked a full day.
 *
 * Every --apply writes a JSON audit log (default: server/scripts/backfill-logs/).
 * Revert with --revert=<file>; rows changed again since then are left untouched.
 */

const fs = require('fs');
const path = require('path');

require('../config/env');
const pool = require('../utilities/db');
const {
  getAttendanceSettings,
  getShiftMinutes,
  isFullWeekendDuty
} = require('../utilities/attendanceCalculator');

const AUDIT_DIR = path.join(__dirname, 'backfill-logs');

const writeAuditLog = (rows, meta, filePath) => {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = filePath || path.join(AUDIT_DIR, `weekend-duty-${stamp}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const payload = {
    createdAt: new Date().toISOString(),
    ...meta,
    rows: rows.map((r) => ({
      id: r.id,
      user_id: r.user_id,
      date_str: r.date_str,
      work_minutes: r.work_minutes,
      prevStatus: 'Weekend Duty',
      newStatus: 'Weekend'
    }))
  };
  fs.writeFileSync(file, JSON.stringify(payload, null, 2));
  return file;
};

const revertFromLog = async (file) => {
  const audit = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = Array.isArray(audit.rows) ? audit.rows : [];
  if (rows.length === 0) {
    console.log('Audit log has no rows; nothing to revert.');
    return;
  }

  // Only revert rows that still hold the value this backfill wrote, so later
  // manual edits are never clobbered.
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.prevStatus}|||${r.newStatus}`;
    if (!groups.has(key)) {
      groups.set(key, { prevStatus: r.prevStatus, newStatus: r.newStatus, ids: [] });
    }
    groups.get(key).ids.push(r.id);
  }

  let reverted = 0;
  for (const g of groups.values()) {
    const res = await pool.query(
      `UPDATE attendance_daily_summary
          SET status = $1, updated_at = NOW()
        WHERE id = ANY($2::bigint[]) AND status = $3`,
      [g.prevStatus, g.ids, g.newStatus]
    );
    reverted += res.rowCount;
    console.log(`Reverted ${res.rowCount} row(s) ${g.newStatus} -> ${g.prevStatus}.`);
  }

  const skipped = rows.length - reverted;
  if (skipped > 0) {
    console.log(`Skipped ${skipped} row(s) whose status changed since the backfill.`);
  }
};

async function main() {
  const args = process.argv.slice(2);

  const revertArg = args.find((a) => a.startsWith('--revert='));
  if (revertArg) {
    const file = revertArg.slice('--revert='.length);
    console.log(`Reverting from audit log: ${file}`);
    await revertFromLog(file);
    return;
  }

  const apply = args.includes('--apply');
  const fromArg = args.find((a) => a.startsWith('--from='));
  const toArg = args.find((a) => a.startsWith('--to='));
  const logArg = args.find((a) => a.startsWith('--log='));
  const from = fromArg ? fromArg.slice('--from='.length) : null;
  const to = toArg ? toArg.slice('--to='.length) : null;

  const settings = await getAttendanceSettings();

  const conditions = [
    "s.status = 'Weekend Duty'",
    's.is_manually_adjusted = FALSE',
    's.first_in IS NOT NULL',
    's.last_out IS NOT NULL'
  ];
  const params = [];
  if (from) { params.push(from); conditions.push(`s.attendance_date >= $${params.length}::date`); }
  if (to) { params.push(to); conditions.push(`s.attendance_date <= $${params.length}::date`); }

  const { rows } = await pool.query(`
    SELECT
      s.id,
      s.user_id,
      TO_CHAR(s.attendance_date, 'YYYY-MM-DD') AS date_str,
      s.work_minutes,
      u.office_start_time,
      u.office_end_time,
      u.grace_period_minutes
    FROM attendance_daily_summary s
    JOIN users u ON u.id = s.user_id
    WHERE ${conditions.join('\n      AND ')}
    ORDER BY s.attendance_date, s.user_id
  `, params);

  if (from || to) {
    console.log(`Date range: ${from || '(start)'} .. ${to || '(end)'}`);
  }

  const toFix = [];
  for (const r of rows) {
    const shiftMinutes = getShiftMinutes(
      r.office_start_time ? String(r.office_start_time) : settings.officeStartTime,
      r.office_end_time ? String(r.office_end_time) : settings.officeEndTime
    );
    const grace = (r.grace_period_minutes !== null && r.grace_period_minutes !== undefined)
      ? Number(r.grace_period_minutes)
      : settings.gracePeriodMinutes;

    if (!isFullWeekendDuty(r.work_minutes, shiftMinutes, grace)) {
      toFix.push({ ...r, shiftMinutes, grace });
    }
  }

  console.log(`Checked ${rows.length} non-manual 'Weekend Duty' row(s).`);
  console.log(`Rows to reclassify as 'Weekend': ${toFix.length}`);

  for (const r of toFix) {
    console.log(
      `  user=${r.user_id} date=${r.date_str} work=${r.work_minutes}m ` +
      `shift=${r.shiftMinutes}m grace=${r.grace}m -> Weekend`
    );
  }

  if (!apply) {
    console.log('\nDry run. Re-run with --apply to update these rows.');
    return;
  }

  if (toFix.length === 0) {
    console.log('Nothing to update.');
    return;
  }

  const auditFile = writeAuditLog(
    toFix,
    { from, to },
    logArg ? logArg.slice('--log='.length) : null
  );
  console.log(`Audit log: ${auditFile}`);

  const ids = toFix.map((r) => r.id);
  const result = await pool.query(
    `UPDATE attendance_daily_summary
       SET status = 'Weekend', updated_at = NOW()
     WHERE id = ANY($1::bigint[]) AND status = 'Weekend Duty' AND is_manually_adjusted = FALSE`,
    [ids]
  );
  console.log(`Updated ${result.rowCount} row(s) to 'Weekend'.`);
  console.log(`To undo: node server/scripts/backfill-weekend-duty-status.js --revert=${auditFile}`);
}

main()
  .catch((err) => {
    console.error('[BACKFILL] Error:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
