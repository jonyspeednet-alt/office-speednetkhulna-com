const pool = require('../utilities/db'); // Your PostgreSQL connection pool
const { isSuperAdmin, resolvePermission } = require('../utilities/permissionRegistry');
const {
  getCleanDays,
  ensureTwoTierLeaveColumns,
  isMarriageLeaveName,
  lockMarriageLeaveForUser,
} = require('../utilities/leaveUtils');
const {
  syncApprovedLeaveToAttendance,
  revertLeaveFromAttendance,
  cleanShortenedLeaveFromAttendance
} = require('../utilities/attendanceCalculator');

// Escape LIKE wildcards so search input can't inject %/_ patterns
const escapeLike = (s) => String(s).replace(/([%_\\])/g, '\\$1');

const hasGlobalLeaveManage = (user) => isSuperAdmin(user) || resolvePermission(user, 'leave.manage');

const isDesignatedLeaveApprover = async (approverId, targetUserId = null) => {
  if (!approverId) return false;
  try {
    await ensureTwoTierLeaveColumns(pool);
    if (targetUserId) {
      const res = await pool.query(
        'SELECT 1 FROM users WHERE id = $1 AND (leave_approver_id = $2 OR final_leave_approver_id = $2) LIMIT 1',
        [targetUserId, approverId]
      );
      return res.rows.length > 0;
    }
    const res = await pool.query(
      "SELECT 1 FROM users WHERE (leave_approver_id = $1 OR final_leave_approver_id = $1) AND LOWER(COALESCE(status, 'active')) = 'active' LIMIT 1",
      [approverId]
    );
    return res.rows.length > 0;
  } catch {
    return false;
  }
};

/**
 * Update Leave Status
 * Replaces: update_status.php
 */
const updateLeaveStatus = async (req, res) => {
  try {
    // 1. Permission Check
    const adminId = req.user?.id;
    const canManageLeaves = hasGlobalLeaveManage(req.user);
    if (!adminId) {
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    // 2. Collect Data
    await ensureTwoTierLeaveColumns(pool);
    const requestId = parseInt(req.params.id);
    const { status: newStatus, note: adminNote } = req.body;

    // 3. Validate Status
    const validStatuses = ['Approved', 'Primary Approved', 'Rejected', 'Pending'];
    if (!validStatuses.includes(newStatus)) {
      return res.status(400).json({ message: 'Invalid status request.' });
    }

    // 4. Fetch Request Info (to get user_id, applied_at, and designated approvers)
    const infoQuery = `
      SELECT lr.user_id, lr.leave_type_id, lt.name AS leave_type_name,
             lr.applied_at, lr.group_id, lr.status AS current_status,
             u.leave_approver_id, u.final_leave_approver_id
      FROM leave_requests lr
      JOIN users u ON lr.user_id = u.id
      LEFT JOIN leave_types lt ON lt.id = lr.leave_type_id
      WHERE lr.id = $1
    `;
    const infoResult = await pool.query(infoQuery, [requestId]);

    if (infoResult.rows.length === 0) {
      return res.status(404).json({ message: 'Leave request not found.' });
    }

    const {
      user_id,
      leave_type_id,
      leave_type_name,
      applied_at,
      group_id,
      current_status,
      leave_approver_id,
      final_leave_approver_id
    } = infoResult.rows[0];

    const isPrimaryApprover = Number(leave_approver_id) === Number(adminId);
    const isFinalApprover = Number(final_leave_approver_id) === Number(adminId);

    if (!canManageLeaves && !isPrimaryApprover && !isFinalApprover) {
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    // Self-approve block: a manager cannot approve/reject their own leave
    if (Number(user_id) === Number(adminId) && newStatus !== 'Pending') {
      return res.status(403).json({ message: 'You cannot approve your own leave request.' });
    }

    const currentLower = String(current_status || '').trim().toLowerCase();
    const hasSeparateFinal = Boolean(final_leave_approver_id) && Number(final_leave_approver_id) !== Number(adminId);

    // Prevent Primary Approver from acting again once Primary Approved (only Final Approver or Super Admin can act, or Primary can revert to Pending)
    if (!canManageLeaves && isPrimaryApprover && !isFinalApprover && hasSeparateFinal) {
      if (currentLower === 'primary approved' && newStatus !== 'Pending') {
        return res.status(403).json({ message: 'প্রাথমিক অনুমোদন ইতিমধ্যে সম্পন্ন হয়েছে। এখন চূড়ান্ত অনুমোদনকারী (Final Approver) সিদ্ধান্ত দেবেন।' });
      }
      if ((currentLower === 'approved' || currentLower === 'rejected') && newStatus === 'Pending') {
        return res.status(403).json({ message: 'চূড়ান্ত সিদ্ধান্ত হওয়ার পর প্রাথমিক অনুমোদনকারী আর পরিবর্তন করতে পারবেন না।' });
      }
    }

    // Determine effective status for two-tier approval:
    // - Primary Approver (when not also Final/Global) moves Pending -> Primary Approved
    //   unless no separate Final Approver is configured, in which case it becomes Approved.
    // - Final Approver or Global Admin moves to Approved (Final).
    let effectiveStatus = newStatus;
    if (newStatus === 'Approved' && isPrimaryApprover && !isFinalApprover && !canManageLeaves && hasSeparateFinal) {
      effectiveStatus = 'Primary Approved';
    }

    // 5. Update Query Logic
    const scopeWhere = group_id ? 'WHERE group_id = $' : 'WHERE user_id = $';
    let updateQuery;
    let queryParams;

    if (effectiveStatus === 'Pending') {
      if (group_id) {
        updateQuery = `
          UPDATE leave_requests
          SET status = $1,
              primary_approved_by = NULL, primary_action_at = NULL, primary_remark = NULL,
              approved_by = NULL, action_at = NULL, admin_remark = NULL
          ${scopeWhere}2
        `;
        queryParams = ['Pending', group_id];
      } else {
        updateQuery = `
          UPDATE leave_requests
          SET status = $1,
              primary_approved_by = NULL, primary_action_at = NULL, primary_remark = NULL,
              approved_by = NULL, action_at = NULL, admin_remark = NULL
          ${scopeWhere}2 AND applied_at = $3
        `;
        queryParams = ['Pending', user_id, applied_at];
      }
    } else if (effectiveStatus === 'Primary Approved') {
      if (group_id) {
        updateQuery = `
          UPDATE leave_requests
          SET status = $1, primary_approved_by = $2, primary_action_at = NOW(), primary_remark = $3
          ${scopeWhere}4
        `;
        queryParams = ['Primary Approved', adminId, adminNote || null, group_id];
      } else {
        updateQuery = `
          UPDATE leave_requests
          SET status = $1, primary_approved_by = $2, primary_action_at = NOW(), primary_remark = $3
          ${scopeWhere}4 AND applied_at = $5
        `;
        queryParams = ['Primary Approved', adminId, adminNote || null, user_id, applied_at];
      }
    } else if (effectiveStatus === 'Approved' && isPrimaryApprover && !hasSeparateFinal && !canManageLeaves) {
      // Single-tier fallback when no Final Approver is assigned
      if (group_id) {
        updateQuery = `
          UPDATE leave_requests
          SET status = $1,
              primary_approved_by = $2, primary_action_at = NOW(), primary_remark = $3,
              approved_by = $2, action_at = NOW(), admin_remark = $3
          ${scopeWhere}4
        `;
        queryParams = ['Approved', adminId, adminNote || null, group_id];
      } else {
        updateQuery = `
          UPDATE leave_requests
          SET status = $1,
              primary_approved_by = $2, primary_action_at = NOW(), primary_remark = $3,
              approved_by = $2, action_at = NOW(), admin_remark = $3
          ${scopeWhere}4 AND applied_at = $5
        `;
        queryParams = ['Approved', adminId, adminNote || null, user_id, applied_at];
      }
    } else {
      // Final Approved or Rejected
      if (group_id) {
        updateQuery = `
          UPDATE leave_requests
          SET status = $1, approved_by = $2, action_at = NOW(), admin_remark = $3
          ${scopeWhere}4
        `;
        queryParams = [effectiveStatus, adminId, adminNote || null, group_id];
      } else {
        updateQuery = `
          UPDATE leave_requests
          SET status = $1, approved_by = $2, action_at = NOW(), admin_remark = $3
          ${scopeWhere}4 AND applied_at = $5
        `;
        queryParams = [effectiveStatus, adminId, adminNote || null, user_id, applied_at];
      }
    }

    let result;
    const marriageApproval =
      ['Approved', 'Primary Approved'].includes(effectiveStatus) &&
      isMarriageLeaveName(leave_type_name);

    if (marriageApproval) {
      const approvalClient = await pool.connect();
      let inTransaction = false;
      try {
        await approvalClient.query('BEGIN');
        inTransaction = true;
        await lockMarriageLeaveForUser(approvalClient, user_id);
        const otherMarriageRequest = await approvalClient.query(
          `SELECT 1 FROM leave_requests
           WHERE user_id = $1
             AND leave_type_id = $2
             AND id <> $3
             AND LOWER(COALESCE(status, '')) <> 'rejected'
           LIMIT 1`,
          [user_id, leave_type_id, requestId]
        );
        if (otherMarriageRequest.rows.length > 0) {
          await approvalClient.query('ROLLBACK');
          inTransaction = false;
          return res.status(409).json({
            message: 'Marriage Leave is available once after joining; another active or approved application exists.',
          });
        }

        result = await approvalClient.query(updateQuery, queryParams);
        await approvalClient.query('COMMIT');
        inTransaction = false;
      } catch (error) {
        if (inTransaction) {
          try {
            await approvalClient.query('ROLLBACK');
          } catch (rollbackError) {
            console.error('[LEAVE] Marriage Leave approval rollback failed:', rollbackError.message);
          }
        }
        throw error;
      } finally {
        approvalClient.release();
      }
    } else {
      result = await pool.query(updateQuery, queryParams);
    }

    if (result.rowCount > 0) {
      // Synchronize with attendance_daily_summary only on Final Approval
      try {
        if (effectiveStatus === 'Approved') {
          const leaveItemsRes = group_id
            ? await pool.query('SELECT id, user_id, start_date, end_date, leave_type_id, half_day_period FROM leave_requests WHERE group_id = $1', [group_id])
            : await pool.query('SELECT id, user_id, start_date, end_date, leave_type_id, half_day_period FROM leave_requests WHERE user_id = $1 AND applied_at = $2', [user_id, applied_at]);
          await syncApprovedLeaveToAttendance(leaveItemsRes.rows);
        } else {
          const leaveItemsRes = group_id
            ? await pool.query('SELECT id FROM leave_requests WHERE group_id = $1', [group_id])
            : await pool.query('SELECT id FROM leave_requests WHERE user_id = $1 AND applied_at = $2', [user_id, applied_at]);
          const ids = leaveItemsRes.rows.map(r => r.id);
          await revertLeaveFromAttendance(ids);
        }
      } catch (syncErr) {
        console.error('[LEAVE_SYNC] Error synchronizing leave with attendance summary:', syncErr.message);
      }

      if (res.locals) {
        res.locals.auditAction = `LEAVE_${String(effectiveStatus || 'UPDATED').toUpperCase().replace(/\s+/g, '_')}`;
      }

      const statusMsg = effectiveStatus === 'Approved' ? 'Approved'
        : effectiveStatus === 'Primary Approved' ? 'Primary Approved'
          : (effectiveStatus === 'Rejected' ? 'Rejected' : 'Pending Review');

      return res.status(200).json({
        success: true,
        status: effectiveStatus,
        message: `Successfully updated to ${statusMsg}.`
      });
    } else {
      return res.status(500).json({ message: 'Update failed. No records modified.' });
    }

  } catch (error) {
    console.error('Database Error:', error);
    return res.status(500).json({ message: 'Internal server error.' });
  }
};

/**
 * Get Leave Requests (Grouped)
 * Replaces logic in manage_leaves.php
 */
const getLeaveRequests = async (req, res) => {
  try {
    // 1. Permission Check
    const canManageLeaves = hasGlobalLeaveManage(req.user);
    const isApprover = !canManageLeaves ? await isDesignatedLeaveApprover(req.user.id) : false;

    if (!canManageLeaves && !isApprover) {
      console.warn(`[GetLeaves] Unauthorized access attempt by ${req.user.id}`);
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    // 2. Filters
    const { search, month, year, status, page, limit } = req.query;
    console.log('[GetLeaves] req.query:', req.query);
    console.log(`[GetLeaves] Raw filters: search="${search}", month="${month}", year="${year}"`);

    const now = new Date();
    const defaultMonth = now.getMonth() + 1;
    const defaultYear = now.getFullYear();
    const selectedMonth = Math.min(Math.max(parseInt(month, 10) || defaultMonth, 1), 12);
    const selectedYear = Math.min(Math.max(parseInt(year, 10) || defaultYear, 2000), 2100);

    await ensureTwoTierLeaveColumns(pool);
    const params = [];
    let paramCount = 1;
    let whereClauses = [];
    if (!canManageLeaves && isApprover) {
      whereClauses.push(`(u.leave_approver_id = $${paramCount} OR u.final_leave_approver_id = $${paramCount})`);
      params.push(req.user.id);
      paramCount++;
    }
    const normalizedStatus = String(status || 'All').trim();
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(limit, 10) || 20, 5), 100);

    if (search && search.trim() !== '') {
      whereClauses.push(`(u.full_name ILIKE $${paramCount} ESCAPE '\\' OR u.employee_id ILIKE $${paramCount} ESCAPE '\\')`);
      params.push(`%${escapeLike(search.trim())}%`);
      paramCount++;
    }

    // Period logic:
    // - All tab: selected month/year + any pending / primary approved from any month.
    // - Pending tab: all pending (any month).
    // - Primary Approved tab: all primary approved (any month).
    // - Approved/Rejected tab: selected month/year only for that status.
    if (normalizedStatus === 'Pending') {
      whereClauses.push(`LOWER(COALESCE(lr.status,'')) = 'pending'`);
    } else if (normalizedStatus === 'Primary Approved') {
      whereClauses.push(`LOWER(COALESCE(lr.status,'')) = 'primary approved'`);
    } else if (normalizedStatus === 'All') {
      const monthParam = paramCount++;
      params.push(selectedMonth);
      const yearParam = paramCount++;
      params.push(selectedYear);
      whereClauses.push(
        `(
          (
            EXTRACT(MONTH FROM lr.start_date)::INTEGER = $${monthParam}
            AND EXTRACT(YEAR FROM lr.start_date)::INTEGER = $${yearParam}
          )
          OR LOWER(COALESCE(lr.status,'')) IN ('pending', 'primary approved')
        )`
      );
    } else {
      const statusParam = paramCount++;
      params.push(normalizedStatus);
      const monthParam = paramCount++;
      params.push(selectedMonth);
      const yearParam = paramCount++;
      params.push(selectedYear);
      whereClauses.push(`lr.status = $${statusParam}`);
      whereClauses.push(`EXTRACT(MONTH FROM lr.start_date)::INTEGER = $${monthParam}`);
      whereClauses.push(`EXTRACT(YEAR FROM lr.start_date)::INTEGER = $${yearParam}`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    // 3. Query
    const query = `
      SELECT lr.*,
             TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
             TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
             u.full_name, u.employee_id, u.profile_pic, u.weekly_off,
             u.leave_approver_id AS designated_primary_id,
             u.final_leave_approver_id AS designated_final_id,
             dpa.full_name AS designated_primary_name,
             dfa.full_name AS designated_final_name,
             lt.name as leave_type_name,
             pa.full_name as primary_approver_name, pa.employee_id as primary_approver_emp_id, pa.designation as primary_approver_desig,
             adm.full_name as approver_name, adm.employee_id as approver_emp_id, adm.designation as approver_desig
      FROM leave_requests lr 
      JOIN users u ON lr.user_id = u.id 
      LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id 
      LEFT JOIN users pa ON lr.primary_approved_by = pa.id
      LEFT JOIN users adm ON lr.approved_by = adm.id
      LEFT JOIN users dpa ON u.leave_approver_id = dpa.id
      LEFT JOIN users dfa ON u.final_leave_approver_id = dfa.id
      ${whereSql}
      ORDER BY lr.applied_at DESC, lr.id ASC
    `;

    const result = await pool.query(query, params);
    console.log(`[GetLeaves] Found ${result.rows.length} raw records.`);

    const allRequests = result.rows;

    // 4. Grouping Logic
    const actorId = Number(req.user.id);
    const groupedRequests = {};

    allRequests.forEach(req => {
      let groupKey;
      if (req.group_id && req.group_id.trim() !== '') {
        groupKey = req.group_id;
      } else {
        // Use a simpler string key for grouping if group_id is missing
        const appliedStr = req.applied_at ? req.applied_at.toString() : 'no-date';
        groupKey = `${req.user_id}_${appliedStr}`;
      }

      if (!groupedRequests[groupKey]) {
        const isOwn = Number(req.user_id) === actorId;
        const isPrimary = Number(req.designated_primary_id) === actorId;
        const isFinal = Number(req.designated_final_id) === actorId;
        const stLower = String(req.status || '').trim().toLowerCase();
        const canAct = !isOwn && (
          (stLower === 'pending' && (canManageLeaves || isPrimary || (!req.designated_primary_id && isFinal)))
          || (stLower === 'primary approved' && (canManageLeaves || isFinal))
        );
        const canRevert = !isOwn && (
          (stLower === 'primary approved' && (canManageLeaves || isPrimary || isFinal))
          || ((stLower === 'approved' || stLower === 'rejected') && (canManageLeaves || isFinal || (!req.designated_final_id && isPrimary)))
        );

        groupedRequests[groupKey] = {
          user_info: {
            id: req.user_id,
            full_name: req.full_name,
            employee_id: req.employee_id,
            profile_pic: req.profile_pic,
            weekly_off: req.weekly_off || 'Friday'
          },
          applied_at: req.applied_at,
          status: req.status,
          can_act: canAct,
          can_revert: canRevert,
          primary_approver_name: req.primary_approver_name,
          primary_action_at: req.primary_action_at,
          primary_remark: req.primary_remark,
          approver_name: req.approver_name,
          action_at: req.action_at,
          admin_remark: req.admin_remark,
          designated_primary_id: req.designated_primary_id,
          designated_primary_name: req.designated_primary_name,
          designated_final_id: req.designated_final_id,
          designated_final_name: req.designated_final_name,
          reason: req.reason,
          user_id: req.user_id,
          first_id: req.id,
          leaves: []
        };
      }

      // Calculate actual days
      let actualDays = 0;
      if (parseInt(req.leave_type_id) === 3) { // Half Day
        actualDays = 0.5;
      } else {
        actualDays = getCleanDays(req.start_date, req.end_date, req.weekly_off || 'Friday');
      }

      groupedRequests[groupKey].leaves.push({
        ...req,
        actual_days: actualDays
      });
    });

    const groupedArray = Object.values(groupedRequests).sort((a, b) => {
      return new Date(b.applied_at) - new Date(a.applied_at);
    });

    const totalItems = groupedArray.length;
    const totalPages = Math.max(Math.ceil(totalItems / pageSize), 1);
    const safePage = Math.min(pageNum, totalPages);
    const offset = (safePage - 1) * pageSize;
    const pagedItems = groupedArray.slice(offset, offset + pageSize);

    console.log(`[GetLeaves] Returning ${pagedItems.length}/${totalItems} groups (page ${safePage}/${totalPages}, limit ${pageSize}).`);
    res.json({
      items: pagedItems,
      pagination: {
        page: safePage,
        limit: pageSize,
        total_items: totalItems,
        total_pages: totalPages
      },
      filters: {
        month: selectedMonth,
        year: selectedYear,
        status: normalizedStatus
      }
    });

  } catch (error) {
    console.error('[GetLeaves] Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

/**
 * Update Leave End Date (Early Return)
 * Allows admins to shorten an approved leave when the employee returns early.
 */
const updateLeaveEndDate = async (req, res) => {
  try {
    const adminId = req.user?.id;
    const canManageLeaves = hasGlobalLeaveManage(req.user);
    if (!adminId) {
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    const leaveId = parseInt(req.params.id);
    const { end_date, reason } = req.body;

    if (!end_date) {
      return res.status(400).json({ message: 'end_date is required.' });
    }

    // Validate date format
    const parsedEnd = new Date(end_date);
    if (isNaN(parsedEnd.getTime())) {
      return res.status(400).json({ message: 'Invalid end_date format. Use YYYY-MM-DD.' });
    }

    // Fetch the leave request with designated approvers
    await ensureTwoTierLeaveColumns(pool);
    const leaveQuery = `
      SELECT lr.*, u.weekly_off, u.leave_approver_id, u.final_leave_approver_id
      FROM leave_requests lr
      JOIN users u ON lr.user_id = u.id
      WHERE lr.id = $1
    `;
    const leaveResult = await pool.query(leaveQuery, [leaveId]);
    if (leaveResult.rows.length === 0) {
      return res.status(404).json({ message: 'Leave request not found.' });
    }

    const leave = leaveResult.rows[0];
    if (!canManageLeaves) {
      const isPrimaryApprover = Number(leave.leave_approver_id) === Number(adminId);
      const isFinalApprover = Number(leave.final_leave_approver_id) === Number(adminId);
      if (!isPrimaryApprover && !isFinalApprover) {
        return res.status(403).json({ message: 'Unauthorized access.' });
      }
      const hasSeparateFinal =
        Boolean(leave.final_leave_approver_id) &&
        Number(leave.final_leave_approver_id) !== Number(adminId);
      if (isPrimaryApprover && !isFinalApprover && hasSeparateFinal) {
        return res.status(403).json({
          message: 'চূড়ান্ত সিদ্ধান্ত হওয়ার পর প্রাথমিক অনুমোদনকারী আর পরিবর্তন করতে পারবেন না।'
        });
      }
    }
    const startDate = new Date(leave.start_date);
    const weeklyOff = leave.weekly_off || 'Friday';

    // Self-edit block + status gate (mirrors updateLeaveStatus)
    if (Number(leave.user_id) === Number(adminId)) {
      return res.status(403).json({ message: 'You cannot modify your own leave request.' });
    }
    if (String(leave.status || '') !== 'Approved') {
      return res.status(400).json({ message: 'Only Approved leaves can be shortened.' });
    }

    // Validate: new end_date must be >= start_date
    if (parsedEnd < startDate) {
      return res.status(400).json({ message: 'End date cannot be before start date.' });
    }

    // Validate: new end_date must be <= original end_date
    const originalEnd = new Date(leave.end_date);
    if (parsedEnd > originalEnd) {
      return res.status(400).json({ message: 'End date cannot be later than the original end date.' });
    }

    // Calculate new actual days
    const newActualDays = parseInt(leave.leave_type_id) === 3
      ? 0.5
      : getCleanDays(leave.start_date, end_date, weeklyOff);

    if (newActualDays <= 0) {
      return res.status(400).json({ message: 'No working days in the selected range.' });
    }

    // Update the leave request (reason capped to prevent remark bloat)
    const updateResult = await pool.query(
      `UPDATE leave_requests SET end_date = $1, admin_remark = CASE WHEN $2::text IS NOT NULL THEN COALESCE(admin_remark, '') || ' | Short return: ' || $2::text ELSE COALESCE(admin_remark, '') || ' | Short return' END WHERE id = $3 RETURNING *`,
      [end_date, reason ? String(reason).slice(0, 500) : null, leaveId]
    );

    if (updateResult.rowCount > 0) {
      // Clean up attendance summary for dates that were freed up by shortening the leave
      try {
        await cleanShortenedLeaveFromAttendance(leaveId, end_date);
      } catch (cleanErr) {
        console.error('[LEAVE_SYNC] Error cleaning shortened leave from attendance summary:', cleanErr.message);
      }

      return res.status(200).json({
        success: true,
        message: `Leave end_date updated to ${end_date}. ${newActualDays} day(s) counted.`,
        leave: updateResult.rows[0]
      });
    } else {
      return res.status(500).json({ message: 'Update failed. No records modified.' });
    }
  } catch (error) {
    console.error('Error in updateLeaveEndDate:', error);
    return res.status(500).json({ message: 'Internal server error.' });
  }
};

module.exports = { updateLeaveStatus, getLeaveRequests, updateLeaveEndDate };
