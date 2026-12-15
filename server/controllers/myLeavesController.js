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

module.exports = { getMyLeaves };
