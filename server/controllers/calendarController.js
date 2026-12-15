const pool = require('../utilities/db');
const { resolvePermission, isSuperAdmin } = require('../utilities/permissionRegistry');
const { ensureTwoTierLeaveColumns } = require('../utilities/leaveUtils');

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const toDateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(value).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
};

const normalizeQueryDate = (raw) => {
  const dateOnly = toDateOnly(raw);
  if (!dateOnly || !ISO_DATE_RE.test(dateOnly)) return null;
  return dateOnly;
};

const addDaysDateOnly = (isoDate, deltaDays) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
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

const getEventPalette = (leaveTypeId, leaveTypeName, status) => {
  const normalizedStatus = String(status || '').toLowerCase();
  if (normalizedStatus === 'pending' || normalizedStatus === 'primary approved') {
    return { bg: '#64748b', border: '#475569' };
  }

  const idNum = Number(leaveTypeId);
  const nameLower = String(leaveTypeName || '').toLowerCase();

  if (idNum === 1 || nameLower.includes('holiday') || nameLower.includes('general')) {
    return { bg: '#2563eb', border: '#1d4ed8' };
  }
  if (idNum === 2 || nameLower.includes('festival')) {
    return { bg: '#059669', border: '#047857' };
  }
  if (idNum === 3 || nameLower.includes('half')) {
    return { bg: '#d97706', border: '#b45309' };
  }
  if (idNum === 4 || nameLower.includes('unpaid')) {
    return { bg: '#dc2626', border: '#b91c1c' };
  }
  return { bg: '#0f766e', border: '#115e59' };
};

const computeApprovalCapability = (row, viewerId, isGlobalSuperAdmin) => {
  const statusLower = String(row.status || '').trim().toLowerCase();
  if (statusLower !== 'pending' && statusLower !== 'primary approved') {
    return { canAct: false, approveLabel: 'Approve' };
  }
  // Self-approval is always blocked in leaveController.js
  if (Number(row.user_id) === Number(viewerId)) {
    return { canAct: false, approveLabel: 'Approve' };
  }

  const isPrimary = Number(row.leave_approver_id) === Number(viewerId);
  const isFinal = Number(row.final_leave_approver_id) === Number(viewerId);
  if (!isGlobalSuperAdmin && !isPrimary && !isFinal) {
    return { canAct: false, approveLabel: 'Approve' };
  }

  const hasSeparateFinal =
    Boolean(row.final_leave_approver_id) && Number(row.final_leave_approver_id) !== Number(viewerId);

  if (!isGlobalSuperAdmin && isPrimary && !isFinal && hasSeparateFinal) {
    if (statusLower === 'primary approved') {
      return { canAct: false, approveLabel: 'Approve' };
    }
    return { canAct: true, approveLabel: 'Primary Approve' };
  }

  return {
    canAct: true,
    approveLabel: statusLower === 'primary approved' ? 'Final Approve' : 'Approve',
  };
};

/**
 * Get Leave Events for Calendar
 * Route: GET /api/calendar/events
 */
const getLeaveEvents = async (req, res) => {
  try {
    const startParam = normalizeQueryDate(req.query.start);
    const endParam = normalizeQueryDate(req.query.end);
    const statusParam = String(req.query.status || 'Approved').trim();
    const includeMeta = req.query.include_meta === '1' || req.query.include_meta === 'true';

    const { id: userId } = req.user;
    const isGlobalSuperAdmin = isSuperAdmin(req.user);
    const hasGlobalViewAccess = isGlobalSuperAdmin || resolvePermission(req.user, 'leave.manage');

    try {
      await ensureTwoTierLeaveColumns(pool);
    } catch {
      // Non-fatal if columns already exist on restricted connection
    }

    const whereClauses = [];
    const params = [];
    let paramIdx = 1;

    if (statusParam === 'Pending') {
      whereClauses.push(`LOWER(COALESCE(lr.status, '')) IN ('pending', 'primary approved')`);
    } else if (statusParam === 'All') {
      whereClauses.push(`LOWER(COALESCE(lr.status, '')) IN ('approved', 'pending', 'primary approved')`);
    } else {
      whereClauses.push(`lr.status = 'Approved'`);
    }

    // Visibility:
    // - Global leave managers / super admins see all employees
    // - Designated primary/final leave approvers see their own leaves + their assigned team
    // - Regular employees see their own leaves
    if (!hasGlobalViewAccess) {
      whereClauses.push(
        `(lr.user_id = $${paramIdx} OR u.leave_approver_id = $${paramIdx} OR u.final_leave_approver_id = $${paramIdx})`
      );
      params.push(userId);
      paramIdx += 1;
    }

    // Overlap check: FullCalendar sends inclusive `start` and exclusive `end`.
    if (startParam && endParam) {
      whereClauses.push(`(lr.start_date < $${paramIdx + 1}::date AND lr.end_date >= $${paramIdx}::date)`);
      params.push(startParam, endParam);
      paramIdx += 2;
    }

    const query = `
      SELECT lr.id, lr.user_id, lr.start_date, lr.end_date, lr.reason, lr.status,
             lr.leave_type_id, lr.half_day_period,
             u.full_name, u.employee_id, u.department, u.designation, u.weekly_off,
             u.leave_approver_id, u.final_leave_approver_id,
             lt.name AS leave_type_name
      FROM leave_requests lr
      JOIN users u ON lr.user_id = u.id
      LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY lr.start_date ASC, lr.id ASC
    `;

    const [result, viewerRes] = await Promise.all([
      pool.query(query, params),
      includeMeta
        ? pool.query('SELECT weekly_off FROM users WHERE id = $1 LIMIT 1', [userId])
        : Promise.resolve({ rows: [] }),
    ]);

    const events = result.rows
      .map((row) => {
        const startIso = toDateOnly(row.start_date);
        const endIso = toDateOnly(row.end_date) || startIso;
        if (!startIso || !endIso) return null;

        const safeEndIso = endIso < startIso ? startIso : endIso;
        const exclusiveEndIso = addDaysDateOnly(safeEndIso, 1);
        const isHalfDay = Number(row.leave_type_id) === 3;
        const leaveTypeName = row.leave_type_name || 'Leave';
        const actualDays = isHalfDay ? 0.5 : countWorkingDays(startIso, safeEndIso, row.weekly_off);
        const palette = getEventPalette(row.leave_type_id, leaveTypeName, row.status);
        const halfDaySuffix =
          isHalfDay && row.half_day_period
            ? ` · ${row.half_day_period === 'Evening' ? 'Afternoon' : row.half_day_period}`
            : '';
        const { canAct, approveLabel } = computeApprovalCapability(row, userId, isGlobalSuperAdmin);

        return {
          id: String(row.id),
          title: `${row.full_name} (${leaveTypeName}${halfDaySuffix})`,
          start: startIso,
          end: exclusiveEndIso,
          allDay: true,
          backgroundColor: palette.bg,
          borderColor: palette.border,
          textColor: '#ffffff',
          extendedProps: {
            leave_id: row.id,
            user_id: row.user_id,
            employee_id: row.employee_id || '',
            employee_name: row.full_name,
            department: row.department || '',
            designation: row.designation || '',
            leave_type_id: Number(row.leave_type_id),
            leave_type_name: leaveTypeName,
            half_day_period: row.half_day_period || null,
            start_date: startIso,
            original_end_date: safeEndIso,
            actual_days: actualDays,
            weekly_off: row.weekly_off || '',
            reason: row.reason || '',
            status: row.status,
            can_act: canAct,
            approve_label: approveLabel,
          },
        };
      })
      .filter(Boolean);

    if (includeMeta) {
      return res.json({
        events,
        meta: {
          weeklyOff: viewerRes.rows[0]?.weekly_off || '',
          hasGlobalViewAccess,
        },
      });
    }

    return res.json(events);
  } catch (error) {
    console.error('Calendar Events Error:', error);
    return res.status(500).json({ message: 'Server Error' });
  }
};

module.exports = { getLeaveEvents };
