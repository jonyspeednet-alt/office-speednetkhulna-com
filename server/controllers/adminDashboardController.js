const pool = require('../utilities/db');
const { isSuperAdmin, resolvePermission } = require('../utilities/permissionRegistry');

const ALLOWED_PERMISSIONS = [
  'users.manage',
  'leave.manage',
  'reports.view',
  'system.all_access',
];

const hasDashboardAccess = (user) => {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  return ALLOWED_PERMISSIONS.some((perm) => resolvePermission(user, perm));
};

const getDhakaDateInfo = (now = new Date()) => {
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    weekday: 'long',
  }).format(now);

  return { today: dateStr, todayDay: weekday };
};

const buildLast7Days = (todayStr) => {
  const [y, m, d] = String(todayStr).split('-').map(Number);
  const baseUtc = Date.UTC(y, m - 1, d);
  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    const dt = new Date(baseUtc - i * 86400000);
    const iso = dt.toISOString().slice(0, 10);
    days.push(iso);
  }
  return days;
};

/**
 * Get Admin Dashboard Data
 * Parity with route guard (users.manage | leave.manage | reports.view | system.all_access).
 * Filters workforce counts strictly to active employees and uses Asia/Dhaka date.
 */
const getAdminDashboardData = async (req, res) => {
  try {
    if (!hasDashboardAccess(req.user)) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    const { today, todayDay } = getDhakaDateInfo();
    const last7Days = buildLast7Days(today);
    const trendStart = last7Days[0];

    const pendingQuery = `
      SELECT COUNT(*) AS count, MIN(applied_at) AS oldest_pending_at
      FROM leave_requests
      WHERE status IN ('Pending', 'Primary Approved')
    `;

    const onLeaveQuery = `
      SELECT COUNT(DISTINCT lr.user_id) AS count
      FROM leave_requests lr
      JOIN users u ON lr.user_id = u.id
      WHERE lr.status = 'Approved'
        AND LOWER(COALESCE(u.status, 'active')) = 'active'
        AND $1::date BETWEEN lr.start_date AND lr.end_date
    `;

    const totalStaffQuery = `
      SELECT COUNT(*) AS count
      FROM users
      WHERE LOWER(COALESCE(status, 'active')) = 'active'
    `;

    const offDayQuery = `
      SELECT COUNT(*) AS count
      FROM users
      WHERE LOWER(COALESCE(status, 'active')) = 'active'
        AND LOWER(TRIM(COALESCE(weekly_off, ''))) = LOWER($1)
    `;

    // Union count avoids double-counting employees who are both on leave and on weekly off today.
    const unavailableQuery = `
      SELECT COUNT(*) AS count
      FROM users u
      WHERE LOWER(COALESCE(u.status, 'active')) = 'active'
        AND (
          LOWER(TRIM(COALESCE(u.weekly_off, ''))) = LOWER($2)
          OR EXISTS (
            SELECT 1
            FROM leave_requests lr
            WHERE lr.user_id = u.id
              AND lr.status = 'Approved'
              AND $1::date BETWEEN lr.start_date AND lr.end_date
          )
        )
    `;

    const onLeaveListQuery = `
      SELECT lr.id, u.id AS user_id, u.full_name, u.employee_id, u.profile_pic,
             lt.name AS leave_type, lr.start_date, lr.end_date
      FROM leave_requests lr
      JOIN users u ON lr.user_id = u.id
      LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
      WHERE lr.status = 'Approved'
        AND LOWER(COALESCE(u.status, 'active')) = 'active'
        AND $1::date BETWEEN lr.start_date AND lr.end_date
      ORDER BY u.full_name ASC
      LIMIT 10
    `;

    const recentLeavesQuery = `
      SELECT lr.id, lr.user_id, lr.start_date, lr.end_date, lr.status, lr.applied_at,
             u.full_name, u.employee_id, u.profile_pic, lt.name AS type_name
      FROM leave_requests lr
      JOIN users u ON lr.user_id = u.id
      LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
      ORDER BY lr.applied_at DESC
      LIMIT 8
    `;

    const attendanceTodayQuery = `
      SELECT
        COUNT(*) FILTER (WHERE s.status IN ('Present', 'Late', 'Weekend Duty', 'Half-Day')) AS punched,
        COUNT(*) FILTER (WHERE s.status = 'Late' OR COALESCE(s.late_minutes, 0) > 0) AS late,
        COUNT(*) FILTER (WHERE s.status = 'Absent') AS absent,
        COUNT(*) AS tracked
      FROM attendance_daily_summary s
      JOIN users u ON s.user_id = u.id
      WHERE s.attendance_date = $1::date
        AND LOWER(COALESCE(u.status, 'active')) = 'active'
    `;

    const trend7dQuery = `
      SELECT
        TO_CHAR(lr.applied_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS day,
        COUNT(*) AS count
      FROM leave_requests lr
      WHERE (lr.applied_at AT TIME ZONE 'Asia/Dhaka')::date BETWEEN $1::date AND $2::date
      GROUP BY 1
      ORDER BY 1 ASC
    `;

    const [
      pendingRes,
      onLeaveRes,
      totalStaffRes,
      offDayRes,
      unavailableRes,
      onLeaveListRes,
      recentLeavesRes,
      attendanceTodayRes,
      trend7dRes,
    ] = await Promise.all([
      pool.query(pendingQuery),
      pool.query(onLeaveQuery, [today]),
      pool.query(totalStaffQuery),
      pool.query(offDayQuery, [todayDay]),
      pool.query(unavailableQuery, [today, todayDay]),
      pool.query(onLeaveListQuery, [today]),
      pool.query(recentLeavesQuery),
      pool.query(attendanceTodayQuery, [today]).catch(() => null),
      pool.query(trend7dQuery, [trendStart, today]).catch(() => null),
    ]);

    const totalStaff = parseInt(totalStaffRes.rows[0]?.count || 0, 10);
    const pending = parseInt(pendingRes.rows[0]?.count || 0, 10);
    const onLeave = parseInt(onLeaveRes.rows[0]?.count || 0, 10);
    const offDay = parseInt(offDayRes.rows[0]?.count || 0, 10);
    const unavailable = parseInt(unavailableRes.rows[0]?.count || 0, 10);
    const available = Math.max(totalStaff - unavailable, 0);
    const oldestPendingAt = pendingRes.rows[0]?.oldest_pending_at || null;

    let attendanceToday = null;
    if (attendanceTodayRes?.rows?.[0]) {
      const row = attendanceTodayRes.rows[0];
      const tracked = parseInt(row.tracked || 0, 10);
      if (tracked > 0) {
        attendanceToday = {
          punched: parseInt(row.punched || 0, 10),
          late: parseInt(row.late || 0, 10),
          absent: parseInt(row.absent || 0, 10),
          tracked,
        };
      }
    }

    const trendMap = new Map();
    if (Array.isArray(trend7dRes?.rows)) {
      for (const row of trend7dRes.rows) {
        if (row.day) {
          trendMap.set(String(row.day).slice(0, 10), parseInt(row.count || 0, 10));
        }
      }
    }
    const trend7d = last7Days.map((date) => ({
      date,
      count: trendMap.get(date) || 0,
    }));

    return res.json({
      asOfDate: today,
      weekday: todayDay,
      stats: {
        pending,
        onLeave,
        totalStaff,
        offDay,
        available,
        oldestPendingAt,
      },
      attendanceToday,
      trend7d,
      onLeaveList: onLeaveListRes.rows,
      recentLeaves: recentLeavesRes.rows,
    });
  } catch (error) {
    console.error('Admin Dashboard Error:', error);
    return res.status(500).json({ message: 'Server Error' });
  }
};

module.exports = { getAdminDashboardData };
