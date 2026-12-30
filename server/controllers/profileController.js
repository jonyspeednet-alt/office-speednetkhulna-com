const pool = require('../utilities/db');
const { resolvePermission, isSuperAdmin } = require('../utilities/permissionRegistry');
const { ensurePublicEmployeeIds } = require('../utilities/publicEmployeeId');
const { stripSensitiveUserFields } = require('../utilities/sensitiveUserFields');

const DHAKA_TZ = 'Asia/Dhaka';
const DAY_NAME_TO_INDEX = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const getDhakaCurrentYear = () => {
  const yearStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
  }).format(new Date());
  return Number(yearStr) || new Date().getUTCFullYear();
};

const toCalendarUtcMs = (value) => {
  if (!value) return NaN;
  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return NaN;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  const [y, m, day] = parts.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
};

/**
 * Helper: Calculate actual leave days excluding the weekly off-day (pure calendar-day UTC math).
 */
const getCleanDays = (startStr, endStr, weeklyOffDay = 'Friday') => {
  const startMs = toCalendarUtcMs(startStr);
  const endMs = toCalendarUtcMs(endStr);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return 0;

  const offIndex = DAY_NAME_TO_INDEX[String(weeklyOffDay || 'Friday').trim().toLowerCase()] ?? 5;
  const ONE_DAY_MS = 86_400_000;
  let days = 0;

  for (let ms = startMs; ms <= endMs; ms += ONE_DAY_MS) {
    if (new Date(ms).getUTCDay() !== offIndex) {
      days++;
    }
  }
  return days;
};

/**
 * Get User Profile & Leave History
 * Replaces logic in profile.php
 */
const getUserProfile = async (req, res) => {
  try {
    // Determine target user ID: provided in params or from auth token.
    // Non-integer ids (e.g. /profile/abc → NaN) are a 400, never a PG 500.
    let targetUserId = req.params.id ? parseInt(req.params.id, 10) : req.user.id;
    if (!Number.isInteger(targetUserId)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }
    const currentUserId = req.user.id;
    const isOwnProfile = targetUserId === currentUserId;

    // IDOR guard: others' profiles need explicit permission
    if (!isOwnProfile) {
      const canViewOthers = resolvePermission(req.user, 'users.manage')
        || resolvePermission(req.user, 'users.edit.any')
        || resolvePermission(req.user, 'p_employees')
        || resolvePermission(req.user, 'employees.view');
      if (!canViewOthers) {
        return res.status(403).json({ message: 'Not allowed to view this profile' });
      }
    }
    await ensurePublicEmployeeIds();

    // 1. Fetch User Details (explicit allowlist — never SELECT *)
    const pinStatus = isSuperAdmin(req.user)
      ? ", NULLIF(BTRIM(biometric_pin), '') IS NOT NULL AS device_pin_set"
      : '';
    const userQuery = `SELECT id, public_id, employee_id, full_name, father_name, email, phone, emergency_phone,
      designation, department, role, role_id,
      (SELECT r.name FROM roles r WHERE r.id = users.role_id) AS role_name,
      status, joining_date, weekly_off, blood_group, work_location, employment_type,
      reporting_manager, leave_approver_id, final_leave_approver_id,
      (SELECT la.full_name FROM users la WHERE la.id = users.leave_approver_id) AS leave_approver_name,
      (SELECT fla.full_name FROM users fla WHERE fla.id = users.final_leave_approver_id) AS final_leave_approver_name,
      nid_number, nid_pic, present_address, permanent_address,
      profile_pic, office_start_time, office_end_time, grace_period_minutes,
      is_night_shift,
      created_at${pinStatus} FROM users WHERE id = $1`;
    const userResult = await pool.query(userQuery, [targetUserId]);

    if (userResult.rows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    const user = stripSensitiveUserFields(userResult.rows[0]);
    if (user.role_id && user.role_name) user.role = user.role_name;
    // Never expose secrets/hashes/session state, even to managers.
    delete user.password; // Security: remove password hash
    delete user.token_version; // Security: session-invalidaton counter, not profile data

    // Mask employee_id if viewer doesn't have permission.
    // Visible to: own profile, users with 'users.edit.any', 'users.manage', OR 'p_employees' permission.
    const viewerIsManager = resolvePermission(req.user, 'users.manage');
    const canSeeId = isOwnProfile ||
      viewerIsManager ||
      resolvePermission(req.user, 'users.edit.any') ||
      resolvePermission(req.user, 'p_employees');
    if (!canSeeId) {
      user.employee_id = null;
    }
    // S1/S17 (mirror maskEmployeeRow): never expose NID / addresses of OTHER
    // users to non-managers — nid_pic filename alone enables /uploads access.
    const canViewRestricted = isOwnProfile || viewerIsManager;
    if (!canViewRestricted) {
      user.nid_number = null;
      user.nid_pic = null;
      user.present_address = null;
      user.permanent_address = null;
    }

    // 2. Filter Parameters for Leaves (invalid month/year → 400, never a PG 500)
    const { month, year } = req.query;
    const currentYear = getDhakaCurrentYear();
    if (month !== undefined && month !== '' && !(Number.isInteger(Number(month)) && Number(month) >= 1 && Number(month) <= 12)) {
      return res.status(400).json({ message: 'Invalid month (1-12)', field: 'month' });
    }
    if (year !== undefined && year !== '' && !(Number.isInteger(Number(year)) && Number(year) >= 2000 && Number(year) <= 2100)) {
      return res.status(400).json({ message: 'Invalid year', field: 'year' });
    }
    const filterYear = year || currentYear;
    const isAssignedApprover = [user.leave_approver_id, user.final_leave_approver_id]
      .some(approverId => approverId != null && Number(approverId) === Number(currentUserId));
    const hasLeaveViewPermission = [
      'leave.manage',
      'leave.approvals.view',
      'leave.entitlements.manage',
      'reports.view',
      'attendance.manage',
    ].some((perm) => resolvePermission(req.user, perm));
    const canViewLeaves = isOwnProfile || isSuperAdmin(req.user) || isAssignedApprover || hasLeaveViewPermission;

    const viewerAccess = {
      isOwnProfile,
      canViewEmployeeId: canSeeId,
      canViewRestricted,
      canViewLeaves,
    };

    if (!canViewLeaves) {
      return res.json({ user, leaves: [], filteredTotalDays: 0, filters: { month, year: filterYear }, viewerAccess });
    }

    // 3. Fetch Leave History
    let leaveQuery = `
      SELECT lr.*,
             TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
             TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
             lt.name as type_name
      FROM leave_requests lr 
      LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id 
      WHERE lr.user_id = $1
    `;
    const queryParams = [targetUserId];
    let paramCount = 1;

    if (month) {
      paramCount++;
      leaveQuery += ` AND EXTRACT(MONTH FROM lr.start_date) = $${paramCount}`;
      queryParams.push(Number(month));
    }

    if (filterYear) {
      paramCount++;
      leaveQuery += ` AND EXTRACT(YEAR FROM lr.start_date) = $${paramCount}`;
      queryParams.push(Number(filterYear));
    }

    leaveQuery += ' ORDER BY lr.start_date DESC LIMIT 500';

    const leaveResult = await pool.query(leaveQuery, queryParams);
    const leaves = leaveResult.rows;

    // Approver status & pending counts for own profile
    try {
      const { getApproverStatusAndCounts } = require('../utilities/leaveUtils');
      const approverState = await getApproverStatusAndCounts(pool, targetUserId);
      user.is_leave_approver = approverState.isLeaveApprover;
      if (isOwnProfile && user.is_leave_approver) {
        user.pending_leave_approvals = approverState.pendingLeaveCount;
        user.pending_late_approvals = approverState.pendingLateCount;
      }
    } catch { /* non-blocking if columns not yet migrated */ }

    // 4. Calculate Filtered Total Days (Approved only — Universal Friday weekly off)
    let filteredTotalDays = 0;
    const weeklyOff = 'Friday';

    leaves.forEach(leave => {
      if (leave.status === 'Approved') {
        if (parseInt(leave.leave_type_id, 10) === 3) { // Half Day
          filteredTotalDays += 0.5;
        } else {
          filteredTotalDays += getCleanDays(leave.start_date, leave.end_date, weeklyOff);
        }
      }
    });

    res.json({
      user,
      leaves,
      filteredTotalDays,
      filters: { month, year: filterYear },
      viewerAccess,
    });

  } catch (error) {
    console.error('Profile Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

const getProfilePresence = async (req, res) => {
  try {
    const presenceStore = require('../utilities/presenceStore');
    const targetUserId = req.params.id ? parseInt(req.params.id, 10) : req.user.id;
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }
    const isOwnProfile = targetUserId === Number(req.user.id);
    const canAdminSessions =
      isSuperAdmin(req.user) ||
      resolvePermission(req.user, 'audit.system_logs.view') ||
      resolvePermission(req.user, 'p_system_logs');

    if (!isOwnProfile && !canAdminSessions) {
      const canViewOthers =
        resolvePermission(req.user, 'users.manage') ||
        resolvePermission(req.user, 'users.edit.any') ||
        resolvePermission(req.user, 'p_employees') ||
        resolvePermission(req.user, 'employees.view');
      if (!canViewOthers) {
        return res.status(403).json({ message: 'Not allowed to view this profile presence' });
      }
    }

    const detail = await presenceStore.getUserPresenceDetail(targetUserId, {
      includeSensitive: isOwnProfile || Boolean(canAdminSessions),
      includeRecentHours: 72,
    });
    return res.json({
      ...detail,
      is_own_profile: isOwnProfile,
      can_manage_sessions: isOwnProfile || Boolean(canAdminSessions),
      can_admin_revoke_all: Boolean(canAdminSessions) && !isOwnProfile,
      current_session_id: isOwnProfile ? (req.sessionId || null) : null,
    });
  } catch (error) {
    console.error('getProfilePresence Error:', error.message);
    return res.status(500).json({ message: 'Failed to load presence details' });
  }
};

const revokeOwnSession = async (req, res) => {
  try {
    const presenceStore = require('../utilities/presenceStore');
    const sessionId = String(req.params.sessionId || '').trim();
    if (!sessionId || sessionId.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(sessionId)) {
      return res.status(400).json({ message: 'Invalid session ID' });
    }
    if (req.sessionId && req.sessionId === sessionId) {
      return res.status(400).json({ message: 'Cannot revoke your current active session here. Use Logout instead.' });
    }
    const owned = await presenceStore.isSessionOwnedByUser(sessionId, req.user.id);
    if (!owned) {
      return res.status(404).json({ message: 'Session not found' });
    }
    await presenceStore.revokeSession(sessionId, {
      revokedBy: req.user.id,
      reason: 'Revoked by account owner',
    });
    res.locals.auditAction = 'OWN_SESSION_REVOKED';
    res.locals.auditUserId = req.user.id;
    res.locals.auditUserName = req.user.full_name || null;
    res.locals.auditRoleName = req.user.role || null;
    return res.json({ revoked: true, session_id: sessionId });
  } catch (error) {
    console.error('revokeOwnSession Error:', error.message);
    return res.status(500).json({ message: 'Failed to revoke session' });
  }
};

module.exports = { getUserProfile, getProfilePresence, revokeOwnSession };
