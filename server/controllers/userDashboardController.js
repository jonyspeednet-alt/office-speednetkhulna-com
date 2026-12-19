const pool = require('../utilities/db');
const { getYearlyQuota } = require('../utilities/leaveUtils');

const getDhakaParts = (now = new Date()) => {
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const [year, month, day] = ymd.split('-').map(Number);
  return { today: ymd, year, month, day };
};

/**
 * Get User Dashboard Data
 * Provides data for the main user dashboard, including leave quotas.
 */
const getUserDashboardData = async (req, res) => {
  try {
    const userId = req.user.id;
    const { today, year: currentYear, month: currentMonth } = getDhakaParts();

    const onLeaveListQuery = `
      SELECT u.id AS user_id, u.full_name, lt.name AS leave_type, u.profile_pic
      FROM leave_requests lr
      JOIN users u ON lr.user_id = u.id
      LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
      WHERE lr.status = 'Approved'
        AND LOWER(COALESCE(u.status, 'active')) = 'active'
        AND $1::date BETWEEN lr.start_date AND lr.end_date
      ORDER BY u.full_name ASC
    `;

    // Fetch user info and entitlements in parallel
    const [userRes, entRes, onLeaveListRes] = await Promise.all([
      pool.query('SELECT weekly_off FROM users WHERE id = $1', [userId]),
      pool.query(
        `SELECT lt.name, le.total_days
         FROM leave_entitlements le
         JOIN leave_types lt ON le.leave_type_id = lt.id
         WHERE le.user_id = $1 AND le.year = $2`,
        [userId, currentYear],
      ),
      pool.query(onLeaveListQuery, [today]),
    ]);

    const weeklyOff = userRes.rows[0]?.weekly_off || 'Friday';
    const quotaUsage = await getYearlyQuota(pool, userId, currentYear, weeklyOff);

    const entitlements = {};
    entRes.rows.forEach(row => {
      entitlements[row.name] = parseFloat(row.total_days);
    });

    // Leave Planner Overview: previous, current, next month anchored to Asia/Dhaka
    const months = [
      { key: 'prev', d: new Date(currentYear, currentMonth - 2, 1) },
      { key: 'curr', d: new Date(currentYear, currentMonth - 1, 1) },
      { key: 'next', d: new Date(currentYear, currentMonth, 1) },
    ];

    const ymdLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const rangeStart = ymdLocal(months[0].d);
    const rangeEnd   = ymdLocal(new Date(currentYear, currentMonth + 1, 1));

    const planRes = await pool.query(
      `SELECT
         TO_CHAR(start_date, 'YYYY-MM') AS ym,
         SUM(CASE WHEN leave_type_id = 3 THEN 0.5
                  ELSE DATE_PART('day', end_date::timestamp - start_date::timestamp) + 1
             END) AS total_days
       FROM leave_requests
       WHERE user_id = $1
         AND status = 'Approved'
         AND start_date >= $2::date
         AND start_date <  $3::date
       GROUP BY TO_CHAR(start_date, 'YYYY-MM')`,
      [userId, rangeStart, rangeEnd],
    );

    const spentByMonth = {};
    for (const row of planRes.rows) spentByMonth[row.ym] = parseFloat(row.total_days || 0);

    const plannerData = {};
    for (const m of months) {
      const ym = ymdLocal(m.d).slice(0, 7);
      plannerData[m.key] = {
        month_name: m.d.toLocaleString('en-US', { month: 'long', year: 'numeric' }),
        spent: spentByMonth[ym] || 0,
      };
    }

    let isLeaveApprover = false;
    let pendingApprovalsCount = 0;
    try {
      const { getApproverStatusAndCounts } = require('../utilities/leaveUtils');
      const approverState = await getApproverStatusAndCounts(pool, userId);
      isLeaveApprover = approverState.isLeaveApprover;
      pendingApprovalsCount = approverState.pendingLeaveCount + approverState.pendingLateCount;
    } catch { /* non-blocking */ }

    res.json({ quotaUsage, entitlements, plannerData, onLeaveList: onLeaveListRes.rows, isLeaveApprover, pendingApprovalsCount });

  } catch (error) {
    console.error('User Dashboard Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

module.exports = { getUserDashboardData };