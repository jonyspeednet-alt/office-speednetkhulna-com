const pool = require('../utilities/db');
const { ensureTwoTierLeaveColumns } = require('../utilities/leaveUtils');

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const toDateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const match = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
};

const countWorkingDays = (startIso, endIso, weeklyOff) => {
  if (!startIso || !endIso) return 0;
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  let cursor = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  if (endUtc < cursor) return 0;

  let days = 0;
  const normalizedOff = String(weeklyOff || '').trim().toLowerCase();
  while (cursor <= endUtc) {
    const dayName = WEEKDAY_NAMES[new Date(cursor).getUTCDay()].toLowerCase();
    if (!normalizedOff || dayName !== normalizedOff) {
      days += 1;
    }
    cursor += 86400000;
  }
  return days;
};

/**
 * Get My Leaves
 * Replaces logic in my_leaves.php
 */
const getMyLeaves = async (req, res) => {
  try {
    await ensureTwoTierLeaveColumns(pool);
    const userId = req.user.id;
    const query = `
      SELECT lr.*, lt.name AS leave_name,
             u.weekly_off,
             pa.full_name AS primary_approver_name,
             fa.full_name AS final_approver_name
      FROM leave_requests lr
      JOIN users u ON lr.user_id = u.id
      LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
      LEFT JOIN users pa ON lr.primary_approved_by = pa.id
      LEFT JOIN users fa ON lr.approved_by = fa.id
      WHERE lr.user_id = $1
      ORDER BY lr.applied_at DESC, lr.id DESC
    `;
    const result = await pool.query(query, [userId]);

    const rows = result.rows.map((row) => {
      const startIso = toDateOnly(row.start_date);
      const endIso = toDateOnly(row.end_date) || startIso;
      const isHalfDay = Number(row.leave_type_id) === 3 || row.leave_name === 'Half Day';
      const actualDays = isHalfDay ? 0.5 : countWorkingDays(startIso, endIso, row.weekly_off);
      return {
        ...row,
        start_date: startIso || row.start_date,
        end_date: endIso || row.end_date,
        leave_name: row.leave_name || 'Leave',
        actual_days: actualDays,
      };
    });

    res.json(rows);
  } catch (error) {
    console.error('Error fetching my leaves:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

const getDhakaCurrentYear = () => {
  try {
    const y = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
    }).format(new Date());
    const parsed = parseInt(y, 10);
    return Number.isFinite(parsed) ? parsed : new Date().getFullYear();
  } catch {
    return new Date().getFullYear();
  }
};

const roundHalf = (value) => Math.round(Number(value || 0) * 2) / 2;

/**
 * Get My Yearly Leave Summary
 * Returns per-leave-type quota, approved (used), pending, and remaining days for the logged-in user.
 */
const getMyLeavesSummary = async (req, res) => {
  try {
    const userId = req.user.id;
    const currentYear = getDhakaCurrentYear();
    const rawYear = req.query?.year;
    let selectedYear = currentYear;
    if (rawYear !== undefined && rawYear !== null && String(rawYear).trim() !== '') {
      const parsed = parseInt(String(rawYear), 10);
      if (!Number.isFinite(parsed) || parsed < 2000 || parsed > 2100) {
        return res.status(400).json({ message: 'Invalid year parameter.' });
      }
      selectedYear = parsed;
    }

    const [userRes, typesRes, entRes, reqRes, yearsRes] = await Promise.all([
      pool.query('SELECT weekly_off FROM users WHERE id = $1', [userId]),
      pool.query('SELECT id, name FROM leave_types ORDER BY id ASC'),
      pool.query(
        `SELECT leave_type_id, total_days
         FROM leave_entitlements
         WHERE user_id = $1 AND year = $2`,
        [userId, selectedYear]
      ),
      pool.query(
        `SELECT lr.leave_type_id, lt.name AS leave_name, lr.status, lr.start_date, lr.end_date
         FROM leave_requests lr
         LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
         WHERE lr.user_id = $1
           AND LOWER(COALESCE(lr.status, '')) <> 'rejected'
           AND EXTRACT(YEAR FROM lr.start_date) = $2`,
        [userId, selectedYear]
      ),
      pool.query(
        `SELECT DISTINCT yr FROM (
           SELECT year::int AS yr FROM leave_entitlements WHERE user_id = $1
           UNION
           SELECT EXTRACT(YEAR FROM start_date)::int AS yr
           FROM leave_requests
           WHERE user_id = $1 AND start_date IS NOT NULL
         ) y
         WHERE yr IS NOT NULL
         ORDER BY yr DESC`,
        [userId]
      ),
    ]);

    const weeklyOff = userRes.rows[0]?.weekly_off || 'Friday';

    const yearSet = new Set([currentYear, selectedYear]);
    yearsRes.rows.forEach((r) => {
      const y = Number(r.yr);
      if (Number.isFinite(y) && y >= 2000 && y <= 2100) yearSet.add(y);
    });
    const years = Array.from(yearSet).sort((a, b) => b - a);

    const quotaByType = new Map();
    entRes.rows.forEach((row) => {
      const tid = Number(row.leave_type_id);
      if (Number.isFinite(tid)) {
        quotaByType.set(tid, Number(row.total_days));
      }
    });

    const usageByType = new Map();
    reqRes.rows.forEach((row) => {
      const tid = Number(row.leave_type_id);
      if (!Number.isFinite(tid)) return;
      const startIso = toDateOnly(row.start_date);
      const endIso = toDateOnly(row.end_date) || startIso;
      const isHalfDay = tid === 3 || row.leave_name === 'Half Day';
      const days = isHalfDay ? 0.5 : countWorkingDays(startIso, endIso, weeklyOff);
      if (days <= 0) return;

      const entry = usageByType.get(tid) || { used: 0, pending: 0, approvedCount: 0, pendingCount: 0 };
      const st = String(row.status || '').trim().toLowerCase();
      if (st === 'approved') {
        entry.used = roundHalf(entry.used + days);
        entry.approvedCount += 1;
      } else if (st === 'pending' || st === 'primary approved') {
        entry.pending = roundHalf(entry.pending + days);
        entry.pendingCount += 1;
      }
      usageByType.set(tid, entry);
    });

    const items = typesRes.rows.map((lt) => {
      const tid = Number(lt.id);
      const quota = quotaByType.has(tid) ? quotaByType.get(tid) : null;
      const u = usageByType.get(tid) || { used: 0, pending: 0, approvedCount: 0, pendingCount: 0 };
      const remaining = quota !== null ? roundHalf(quota - u.used) : null;
      return {
        leave_type_id: tid,
        leave_name: lt.name,
        quota,
        used: u.used,
        pending: u.pending,
        remaining,
        approved_count: u.approvedCount,
        pending_count: u.pendingCount,
      };
    });

    const totals = items.reduce(
      (acc, item) => {
        if (item.quota !== null) {
          acc.configured_types += 1;
          acc.total_quota = roundHalf(acc.total_quota + item.quota);
          acc.total_remaining = roundHalf(acc.total_remaining + item.remaining);
        }
        acc.total_used = roundHalf(acc.total_used + item.used);
        acc.total_pending = roundHalf(acc.total_pending + item.pending);
        return acc;
      },
      {
        configured_types: 0,
        total_quota: 0,
        total_used: 0,
        total_pending: 0,
        total_remaining: 0,
      }
    );

    return res.json({
      year: selectedYear,
      currentYear,
      years,
      weeklyOff,
      items,
      totals,
    });
  } catch (error) {
    console.error('Error fetching my leave summary:', error);
    return res.status(500).json({ message: 'Server Error' });
  }
};

module.exports = { getMyLeaves, getMyLeavesSummary };
