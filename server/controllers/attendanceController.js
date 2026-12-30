// controllers/attendanceController.js
// Admin & Employee Attendance Reporting and Management

const pool = require('../utilities/db');
const { isSuperAdmin, resolvePermission } = require('../utilities/permissionRegistry');
const hasGlobalLeaveManage = (user) => isSuperAdmin(user) || resolvePermission(user, 'leave.manage');
const { 
  ensureLateApprovalColumns,
  ensureWeekendDutyRosterTable,
  getAttendanceSettings, 
  recalculateDailyAttendance,
  getDhakaTodayStr,
  getDhakaDayOfWeek,
  parseIsoDateUtc,
  formatIsoDateUtc,
  getShiftMinutes,
  isFullWeekendDuty,
  calculateNetLateMinutes,
  resolveDisplayLateMinutes,
  resolveDisplayAttendance
} = require('../utilities/attendanceCalculator');
const {
  listPendingDevices,
  getPendingDeviceById,
  deletePendingDeviceById,
  sanitizeText,
  SN_RE
} = require('../utilities/biometricPendingStore');
const { ensureEmployeeExemptionColumns } = require('../utilities/employeeExemptions');
const { ensureMissingOutRequestsTable } = require('../utilities/missingOutInit');

const TIME_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MISSING_OUT_ELIGIBLE_STATUSES = ['Present', 'Late', 'Half-Day', 'Weekend Duty', 'Overtime'];
const MAX_MISSING_OUT_SHIFT_MINUTES = 20 * 60; // 20h sanity limit

const buildDhakaDateTime = (dateStr, hhmm, addDays = 0) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) || !TIME_HHMM_RE.test(String(hhmm || ''))) {
    return null;
  }
  let targetDate = String(dateStr);
  if (addDays !== 0) {
    const dt = parseIsoDateUtc(targetDate);
    if (!dt) return null;
    dt.setUTCDate(dt.getUTCDate() + addDays);
    targetDate = formatIsoDateUtc(dt);
  }
  const ts = `${targetDate}T${hhmm}:00+06:00`;
  const parsed = new Date(ts);
  return Number.isNaN(parsed.getTime()) ? null : { iso: ts, date: parsed, dateStr: targetDate };
};

const computeEarlyExitForOut = ({
  lastOutDate,
  dateStr,
  shiftStartStr,
  shiftEndStr,
  isNightShift,
  halfDayPeriod
}) => {
  if (!lastOutDate || !dateStr || !shiftEndStr) return 0;
  const startParts = String(shiftStartStr || '09:30:00').split(':').map(Number);
  const endParts = String(shiftEndStr || '19:30:00').split(':').map(Number);
  if (!Number.isFinite(startParts[0]) || !Number.isFinite(endParts[0])) return 0;

  let effEndStr = String(shiftEndStr);
  const periodLower = String(halfDayPeriod || '').trim().toLowerCase();
  if (periodLower === 'evening') {
    const shiftMin = getShiftMinutes(shiftStartStr || '09:30:00', shiftEndStr || '19:30:00', 600);
    const startMin = startParts[0] * 60 + (startParts[1] || 0);
    const midMin = ((startMin + Math.floor(shiftMin / 2)) % 1440 + 1440) % 1440;
    effEndStr = `${String(Math.floor(midMin / 60)).padStart(2, '0')}:${String(midMin % 60).padStart(2, '0')}:00`;
  }

  const [eH, eM, eS] = effEndStr.split(':').map(Number);
  if (!Number.isFinite(eH)) return 0;
  const isOvernight = Boolean(isNightShift) || effEndStr < String(shiftStartStr || '09:30:00');
  let endDateStr = dateStr;
  if (isOvernight) {
    const nextDt = parseIsoDateUtc(dateStr);
    if (nextDt) {
      nextDt.setUTCDate(nextDt.getUTCDate() + 1);
      endDateStr = formatIsoDateUtc(nextDt);
    }
  }
  const expectedEnd = new Date(
    `${endDateStr}T${String(eH).padStart(2, '0')}:${String(eM || 0).padStart(2, '0')}:${String(eS || 0).padStart(2, '0')}+06:00`
  );
  if (Number.isNaN(expectedEnd.getTime())) return 0;
  return lastOutDate.getTime() < expectedEnd.getTime()
    ? Math.floor((expectedEnd.getTime() - lastOutDate.getTime()) / 60000)
    : 0;
};

/**
 * Get Daily Attendance Summary for all employees on a specific date
 */
const getDailySummary = async (req, res) => {
  try {
    await Promise.all([ensureLateApprovalColumns(), ensureWeekendDutyRosterTable(), ensureEmployeeExemptionColumns()]);
    const { date, department, workLocation, status, search } = req.query;
    const targetDate = date || getDhakaTodayStr();

    let query = `
      SELECT 
        u.id AS user_id,
        u.employee_id,
        u.full_name,
        u.department,
        u.designation,
        u.work_location,
        u.profile_pic,
        u.office_start_time,
        u.office_end_time,
        u.grace_period_minutes,
        u.weekly_off,
        u.is_night_shift,
        (NULLIF(BTRIM(u.biometric_pin), '') IS NOT NULL) AS has_biometric_pin,
        (wdr.id IS NOT NULL) AS is_weekend_duty_rostered,
        wdr.shift_start AS roster_shift_start,
        wdr.shift_end AS roster_shift_end,
        wdr.notes AS roster_notes,
        s.id AS summary_id,
        s.first_in,
        s.last_out,
        s.total_punches,
        s.work_minutes,
        s.late_minutes,
        s.early_exit_minutes,
        CASE 
          WHEN s.status IS NOT NULL THEN s.status
          WHEN lr.id IS NOT NULL THEN 'Leave'
          WHEN EXTRACT(DOW FROM $1::date) = 5 AND wdr.id IS NULL THEN 'Weekend'
          ELSE 'Absent'
        END AS status,
        s.is_manually_adjusted,
        s.notes,
        s.adjusted_by,
        u_adj.full_name AS adjusted_by_name,
        s.late_approval_status,
        s.late_approval_remark,
        s.late_reason,
        s.late_approved_at,
        u_late.full_name AS late_approved_by_name,
        lt.name AS leave_type,
        lr.half_day_period AS leave_half_day_period
      FROM users u
      LEFT JOIN weekend_duty_roster wdr
        ON u.id = wdr.user_id AND wdr.duty_date = $1::date
      LEFT JOIN attendance_daily_summary s 
        ON u.id = s.user_id AND s.attendance_date = $1::date
      LEFT JOIN leave_requests lr 
        ON (s.leave_request_id = lr.id OR (s.leave_request_id IS NULL AND lr.user_id = u.id AND lr.status = 'Approved' AND $1::date BETWEEN lr.start_date AND lr.end_date))
      LEFT JOIN leave_types lt
        ON lr.leave_type_id = lt.id
      LEFT JOIN users u_adj
        ON s.adjusted_by = u_adj.id
      LEFT JOIN users u_late
        ON s.late_approved_by = u_late.id
      WHERE u.status ILIKE 'active'
        AND COALESCE(u.exclude_from_attendance, FALSE) = FALSE
    `;
    const params = [targetDate];

    if (department) {
      params.push(department);
      query += ` AND BTRIM(u.department) = $${params.length}`;
    }

    if (workLocation) {
      params.push(workLocation);
      query += ` AND u.work_location ILIKE $${params.length}`;
    }

    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      query += ` AND (u.full_name ILIKE $${params.length} OR u.employee_id::text ILIKE $${params.length})`;
    }

    query += ` ORDER BY u.department ASC, u.full_name ASC`;

    const [result, deptResult, settings] = await Promise.all([
      pool.query(query, params),
      pool.query(`
        SELECT DISTINCT BTRIM(department) AS department
        FROM users
        WHERE status ILIKE 'active'
          AND COALESCE(exclude_from_attendance, FALSE) = FALSE
          AND BTRIM(COALESCE(department, '')) <> ''
        ORDER BY department ASC
      `),
      getAttendanceSettings()
    ]);

    const allRows = result.rows.map((row) => {
      const normalized = resolveDisplayAttendance({
        storedLateMinutes: row.late_minutes,
        firstIn: row.first_in,
        dateStr: targetDate,
        shiftStartStr: row.is_weekend_duty_rostered && row.roster_shift_start
          ? row.roster_shift_start
          : (row.office_start_time || settings.officeStartTime),
        shiftEndStr: row.is_weekend_duty_rostered && row.roster_shift_end
          ? row.roster_shift_end
          : (row.office_end_time || settings.officeEndTime),
        graceMinutes: row.grace_period_minutes,
        fallbackGraceMinutes: settings.gracePeriodMinutes,
        status: row.status,
        lateApprovalStatus: row.late_approval_status,
        halfDayPeriod: row.leave_half_day_period,
        isManuallyAdjusted: row.is_manually_adjusted
      });
      return {
        ...row,
        ...normalized
      };
    });

    // Summary statistics computed BEFORE status filtering so KPI cards remain accurate when filtering
    const stats = {
      totalEmployees: allRows.length,
      present: allRows.filter(r => r.status === 'Present').length,
      late: allRows.filter(r => r.status === 'Late').length,
      halfDay: allRows.filter(r => r.status === 'Half-Day').length,
      leave: allRows.filter(r => r.status === 'Leave').length,
      weekendDuty: allRows.filter(r => r.status === 'Weekend Duty' || r.status === 'Overtime').length,
      weekend: allRows.filter(r => r.status === 'Weekend').length,
      absent: allRows.filter(r => r.status === 'Absent').length,
      pendingLate: allRows.filter(r => r.late_approval_status === 'Pending').length,
      rosteredFridayDuty: allRows.filter(r => r.is_weekend_duty_rostered).length
    };

    let filteredRows = allRows;
    if (status) {
      if (status === 'PendingLate') {
        filteredRows = allRows.filter(r => r.late_approval_status === 'Pending');
      } else if (status === 'Weekend Duty') {
        filteredRows = allRows.filter(r => r.status === 'Weekend Duty' || r.status === 'Overtime');
      } else {
        filteredRows = allRows.filter(r => r.status === status);
      }
    }

    return res.json({
      success: true,
      date: targetDate,
      isFriday: getDhakaDayOfWeek(targetDate) === 5,
      stats,
      departments: deptResult.rows.map(r => r.department),
      data: filteredRows
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error getDailySummary:', err.message);
    return res.status(500).json({ message: 'Failed to fetch attendance summary' });
  }
};

/**
 * Get Raw Punch Logs / Door Access Logs (with device information and user counts)
 */
const getRawLogs = async (req, res) => {
  try {
    const { userId, date, department, deviceSn, search, page = 1, limit = 50 } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const targetDate = date || getDhakaTodayStr();

    const logSource = `
      FROM attendance_logs l
      LEFT JOIN biometric_devices d ON l.device_sn = d.serial_number
      LEFT JOIN users u ON l.user_id = u.id
    `;
    let filters = "WHERE (l.punch_time AT TIME ZONE 'Asia/Dhaka')::date = $1::date";
    const params = [targetDate];

    if (userId) {
      params.push(userId);
      filters += ` AND l.user_id = $${params.length}`;
    }

    if (deviceSn) {
      params.push(deviceSn);
      filters += ` AND l.device_sn = $${params.length}`;
    }

    if (department) {
      params.push(department);
      filters += ` AND BTRIM(u.department) = $${params.length}`;
    }

    if (typeof search === 'string' && search.trim()) {
      params.push(`%${search.trim().replace(/([%_\\])/g, '\\$1')}%`);
      const term = `$${params.length}`;
      filters += ` AND (u.full_name ILIKE ${term} OR u.employee_id::text ILIKE ${term} OR l.biometric_pin ILIKE ${term})`;
    }

    const query = `
      SELECT
        l.id,
        l.device_sn,
        d.device_name,
        d.location AS device_location,
        l.punch_time,
        l.punch_type,
        l.verify_mode,
        u.id AS user_id,
        u.employee_id,
        u.full_name,
        u.department,
        u.designation,
        u.profile_pic
      ${logSource}
      ${filters}
      ORDER BY l.punch_time DESC, l.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;
    const countRes = await pool.query(`SELECT COUNT(*) ${logSource} ${filters}`, params);
    const totalCount = parseInt(countRes.rows[0]?.count || 0, 10);

    const result = await pool.query(query, [...params, limit, offset]);

    // Also get daily summary per employee: Who entered how many times today
    const summaryQuery = `
      SELECT 
        u.id AS user_id,
        u.employee_id,
        u.full_name,
        u.department,
        u.designation,
        u.profile_pic,
        COUNT(l.id) AS total_entries,
        MIN(l.punch_time) AS first_entry,
        MAX(l.punch_time) AS last_entry,
        ARRAY_AGG(TO_CHAR(l.punch_time AT TIME ZONE 'Asia/Dhaka', 'HH12:MI:SS AM') ORDER BY l.punch_time ASC) AS entry_times,
        JSON_AGG(
          JSON_BUILD_OBJECT(
            'time', TO_CHAR(l.punch_time AT TIME ZONE 'Asia/Dhaka', 'HH12:MI:SS AM'),
            'device_sn', l.device_sn,
            'device_name', COALESCE(d.device_name, l.device_sn),
            'location', d.location
          ) ORDER BY l.punch_time ASC
        ) AS entry_details
      ${logSource}
      ${filters} AND u.id IS NOT NULL
      GROUP BY u.id, u.employee_id, u.full_name, u.department, u.designation, u.profile_pic
      ORDER BY total_entries DESC, u.full_name ASC
    `;
    const summaryRes = await pool.query(summaryQuery, params);
    const departments = await pool.query(`
      SELECT DISTINCT BTRIM(department) AS department
      FROM users
      WHERE BTRIM(department) <> ''
      ORDER BY department
    `);

    return res.json({ 
      success: true, 
      date: targetDate,
      totalCount,
      uniqueUsersCount: summaryRes.rows.length,
      departments: departments.rows.map(row => row.department),
      data: result.rows,
      userSummaries: summaryRes.rows
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error getRawLogs:', err.message);
    return res.status(500).json({ message: 'Failed to fetch raw punch logs' });
  }
};

/**
 * Send Remote Unlock Command to SenseFace 3A
 */
const remoteDoorUnlock = async (req, res) => {
  try {
    const { deviceSn } = req.body;
    const targetSn = deviceSn || (await pool.query('SELECT serial_number FROM biometric_devices LIMIT 1')).rows[0]?.serial_number;

    if (!targetSn) {
      return res.status(400).json({ message: 'No biometric device found' });
    }

    // Queue AC_UNCONDITIONAL_OPEN command for ZKTeco
    const result = await pool.query(
      `INSERT INTO biometric_device_commands (
        device_sn, command_type, command_payload, status, created_by
      ) VALUES ($1, 'UNLOCK_DOOR', 'AC_UNCONDITIONAL_OPEN', 'pending', $2)
      RETURNING id`,
      [targetSn, req.user?.id || null]
    );

    return res.json({
      success: true,
      message: 'Door unlock command queued successfully. Device will unlock on next sync.',
      commandId: result.rows[0].id
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error remoteDoorUnlock:', err.message);
    return res.status(500).json({ message: 'Failed to send remote door unlock command' });
  }
};

/**
 * Get / List Connected Biometric Devices
 * Computes live online status based on active heartbeat within the last 120 seconds.
 */
const getDevices = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT 
        id, 
        serial_number, 
        device_name, 
        model, 
        location, 
        purpose, 
        track_attendance, 
        ip_address, 
        last_heartbeat, 
        EXTRACT(EPOCH FROM (NOW() - last_heartbeat)) AS seconds_since_heartbeat,
        CASE 
          WHEN last_heartbeat IS NOT NULL AND EXTRACT(EPOCH FROM (NOW() - last_heartbeat)) <= 120 THEN 'online'
          ELSE 'offline'
        END AS status
       FROM biometric_devices 
       ORDER BY id ASC`
    );
    return res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('[ATTENDANCE] Error getDevices:', err.message);
    return res.status(500).json({ message: 'Failed to fetch devices' });
  }
};

/**
 * Manually Add Biometric Device
 */
const addDevice = async (req, res) => {
  try {
    const { serial_number, device_name, model, location, purpose, ip_address } = req.body;

    const sn = String(serial_number || '').trim();
    if (!sn) {
      return res.status(400).json({ message: 'Device serial number is required' });
    }
    if (!SN_RE.test(sn)) {
      return res.status(400).json({ message: 'Serial number must be 3-64 characters using letters, numbers, _ or -' });
    }

    const devName = device_name ? String(device_name).trim().slice(0, 120) : 'SenseFace Terminal';
    const devModel = model ? String(model).trim().slice(0, 120) : 'SenseFace 3A';
    const devLoc = location ? String(location).trim().slice(0, 120) : 'Main Office Entrance';
    const devPurpose = purpose === 'Access Only' ? 'Access Only' : 'Access & Attendance';
    const trackAttendance = devPurpose !== 'Access Only';
    const ip = ip_address ? sanitizeText(ip_address, 64) : null;

    const result = await pool.query(
      `INSERT INTO biometric_devices (
        serial_number, device_name, model, location, purpose, track_attendance, ip_address, status, last_heartbeat, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'offline', NULL, NOW(), NOW())
      ON CONFLICT (serial_number) DO UPDATE SET
        device_name = EXCLUDED.device_name,
        model = EXCLUDED.model,
        location = EXCLUDED.location,
        purpose = EXCLUDED.purpose,
        track_attendance = EXCLUDED.track_attendance,
        ip_address = COALESCE(EXCLUDED.ip_address, biometric_devices.ip_address),
        updated_at = NOW()
      RETURNING *`,
      [sn, devName, devModel, devLoc, devPurpose, trackAttendance, ip]
    );

    return res.status(201).json({
      success: true,
      message: 'Device added successfully',
      data: result.rows[0]
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error addDevice:', err.message);
    return res.status(500).json({ message: 'Failed to add device' });
  }
};

/**
 * List Unregistered Biometric Devices waiting for admin approval
 */
const getPendingDevices = async (req, res) => {
  try {
    const rows = await listPendingDevices();
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[ATTENDANCE] Error getPendingDevices:', err.message);
    return res.status(500).json({ message: 'Failed to fetch pending devices' });
  }
};

/**
 * Approve a pending unregistered device and register it in biometric_devices
 */
const approvePendingDevice = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'Invalid pending device ID' });
    }

    const pending = await getPendingDeviceById(id);
    if (!pending) {
      return res.status(404).json({ message: 'Pending device not found' });
    }

    const sn = String(pending.serial_number || '').trim();
    if (!SN_RE.test(sn)) {
      return res.status(400).json({ message: 'Invalid device serial number' });
    }

    const devModel = sanitizeText(req.body?.model || pending.model, 120) || 'SenseFace 3A';
    const devName = sanitizeText(req.body?.device_name, 120) || devModel;
    const devLoc = sanitizeText(req.body?.location, 120) || 'Main Office Entrance';
    const requestedPurpose = req.body?.purpose;
    const devPurpose =
      requestedPurpose === 'Access Only' || requestedPurpose === 'Access & Attendance'
        ? requestedPurpose
        : /MB10/i.test(devModel)
        ? 'Access Only'
        : 'Access & Attendance';
    const trackAttendance = devPurpose !== 'Access Only';
    const ip = sanitizeText(pending.ip_address, 64);

    const insertRes = await pool.query(
      `INSERT INTO biometric_devices (
        serial_number, device_name, model, location, purpose, track_attendance, ip_address, status, last_heartbeat, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'offline', NULL, NOW(), NOW())
      ON CONFLICT (serial_number) DO UPDATE SET
        device_name = EXCLUDED.device_name,
        model = EXCLUDED.model,
        location = EXCLUDED.location,
        purpose = EXCLUDED.purpose,
        track_attendance = EXCLUDED.track_attendance,
        ip_address = COALESCE(EXCLUDED.ip_address, biometric_devices.ip_address),
        updated_at = NOW()
      RETURNING *`,
      [sn, devName, devModel, devLoc, devPurpose, trackAttendance, ip]
    );

    await deletePendingDeviceById(id);

    return res.status(201).json({
      success: true,
      message: 'Device approved and added successfully',
      data: insertRes.rows[0]
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error approvePendingDevice:', err.message);
    return res.status(500).json({ message: 'Failed to approve pending device' });
  }
};

/**
 * Dismiss / Reject a pending unregistered device
 */
const dismissPendingDevice = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'Invalid pending device ID' });
    }

    const removed = await deletePendingDeviceById(id);
    if (!removed) {
      return res.status(404).json({ message: 'Pending device not found' });
    }

    return res.json({
      success: true,
      message: `Pending device ${removed.serial_number} dismissed`
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error dismissPendingDevice:', err.message);
    return res.status(500).json({ message: 'Failed to dismiss pending device' });
  }
};

/**
 * Update Biometric Device purpose / track_attendance toggle
 */
const updateDeviceConfig = async (req, res) => {
  try {
    const { id } = req.params;
    const { device_name, location, purpose, track_attendance } = req.body;

    const result = await pool.query(
      `UPDATE biometric_devices 
       SET device_name = COALESCE($1, device_name),
           location = COALESCE($2, location),
           purpose = COALESCE($3, purpose),
           track_attendance = COALESCE($4, track_attendance),
           updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [device_name, location, purpose, track_attendance, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Device not found' });
    }

    return res.json({ success: true, message: 'Device configuration updated', data: result.rows[0] });
  } catch (err) {
    console.error('[ATTENDANCE] Error updateDeviceConfig:', err.message);
    return res.status(500).json({ message: 'Failed to update device configuration' });
  }
};

/**
 * Delete Biometric Device
 */
const deleteDevice = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if device exists
    const deviceRes = await pool.query('SELECT serial_number, device_name FROM biometric_devices WHERE id = $1', [id]);
    if (deviceRes.rows.length === 0) {
      return res.status(404).json({ message: 'Device not found' });
    }
    const dev = deviceRes.rows[0];

    // Clean up pending commands for this device first
    await pool.query('DELETE FROM biometric_device_commands WHERE device_sn = $1', [dev.serial_number]);

    // Delete device from biometric_devices table
    await pool.query('DELETE FROM biometric_devices WHERE id = $1', [id]);

    return res.json({
      success: true,
      message: `Device ${dev.device_name || dev.serial_number} deleted successfully`
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error deleteDevice:', err.message);
    return res.status(500).json({ message: 'Failed to delete device' });
  }
};

/**
 * Send Biometric Device Command (Door Unlock, Reboot, Check, Sync Users)
 */
const sendDeviceCommand = async (req, res) => {
  try {
    const { deviceSn, commandType } = req.body;
    if (!deviceSn) {
      return res.status(400).json({ message: 'Device serial number is required' });
    }

    let payload = '';
    if (commandType === 'UNLOCK_DOOR') {
      payload = 'AC_UNCONDITIONAL_OPEN';
    } else if (commandType === 'REBOOT') {
      payload = 'REBOOT';
    } else if (commandType === 'CHECK') {
      payload = 'CHECK';
    } else if (commandType === 'SYNC_USERS') {
      payload = 'DATA QUERY USERINFO';
    } else {
      return res.status(400).json({ message: 'Invalid command type' });
    }

    const result = await pool.query(
      `INSERT INTO biometric_device_commands (
        device_sn, command_type, command_payload, status, created_by
      ) VALUES ($1, $2, $3, 'pending', $4)
      RETURNING id`,
      [deviceSn, commandType, payload, req.user?.id || null]
    );

    return res.json({
      success: true,
      message: `Command ${commandType} queued successfully for device ${deviceSn}`,
      commandId: result.rows[0].id
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error sendDeviceCommand:', err.message);
    return res.status(500).json({ message: 'Failed to send device command' });
  }
};

/**
 * Manual Attendance Adjustment (Admin / Manager Override)
 */
const adjustAttendance = async (req, res) => {
  try {
    const { userId, date, status, firstInTime, lastOutTime, notes } = req.body;
    const adminId = req.user?.id || null;

    if (!userId || !date) {
      return res.status(400).json({ message: 'User ID and date are required' });
    }

    const validStatuses = ['Present', 'Late', 'Half-Day', 'Absent', 'Leave', 'Holiday', 'Weekend', 'Weekend Duty', 'Overtime'];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({ message: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }

    // 0. Fetch user details to evaluate scheduled shift timings
    const userRes = await pool.query(
      `SELECT office_start_time, office_end_time, grace_period_minutes, weekly_off, is_night_shift 
       FROM users WHERE id = $1`,
      [userId]
    );
    const userRow = userRes.rows[0] || {};
    const settings = await getAttendanceSettings();
    const startTimeStr = userRow.office_start_time ? String(userRow.office_start_time) : settings.officeStartTime;
    const graceMin = userRow.grace_period_minutes !== null && userRow.grace_period_minutes !== undefined 
      ? Number(userRow.grace_period_minutes) 
      : settings.gracePeriodMinutes;

    // Construct full timestamptz strings if time provided (HH:MM or HH:MM:SS)
    let firstInTs = null;
    let lastOutTs = null;
    let workMinutes = 0;
    let lateMinutes = 0;

    if (firstInTime && String(firstInTime).trim() !== '') {
      firstInTs = `${date}T${String(firstInTime).trim()}:00+06:00`;
    }
    if (lastOutTime && String(lastOutTime).trim() !== '') {
      lastOutTs = `${date}T${String(lastOutTime).trim()}:00+06:00`;
    }

    if (firstInTs && lastOutTs) {
      const startMs = new Date(firstInTs).getTime();
      const endMs = new Date(lastOutTs).getTime();
      if (endMs > startMs) {
        workMinutes = Math.floor((endMs - startMs) / (1000 * 60));
      }
    }

    await ensureWeekendDutyRosterTable();
    let resolvedStatus = status;

    const dayOfWeek = getDhakaDayOfWeek(date);
    const isWeeklyHoliday = settings.weekendDays.includes(dayOfWeek);
    let isRosteredFriday = false;
    if (isWeeklyHoliday) {
      const rosterCheck = await pool.query(
        `SELECT 1 FROM weekend_duty_roster WHERE user_id = $1 AND duty_date = $2::date LIMIT 1`,
        [userId, date]
      );
      isRosteredFriday = rosterCheck.rows.length > 0;
    }

    if (firstInTs) {
      if (isWeeklyHoliday) {
        if (status === 'Weekend Duty' || status === 'Weekend') {
          resolvedStatus = status;
        } else {
          resolvedStatus = isRosteredFriday ? 'Weekend Duty' : 'Weekend';
        }
      } else if (status === 'Weekend Duty' || status === 'Overtime') {
        resolvedStatus = status;
      } else if (!status || status === 'Present' || status === 'Late' || status === 'Half-Day' || status === 'Absent' || status === 'Leave' || status === 'Weekend') {
        const leaveCheckRes = await pool.query(
          `SELECT half_day_period FROM leave_requests
           WHERE user_id = $1 AND status = 'Approved' AND $2::date BETWEEN start_date AND end_date
           LIMIT 1`,
          [userId, date]
        );
        const approvedHalfDay = leaveCheckRes.rows[0]?.half_day_period || null;
        const endTimeStr = userRow.office_end_time ? String(userRow.office_end_time) : settings.officeEndTime;
        lateMinutes = calculateNetLateMinutes(firstInTs, date, startTimeStr, graceMin, endTimeStr, approvedHalfDay);
        resolvedStatus = approvedHalfDay ? 'Half-Day' : (lateMinutes > 0 ? 'Late' : 'Present');
      }
    } else {
      if (!resolvedStatus) {
        resolvedStatus = isWeeklyHoliday && !isRosteredFriday ? 'Weekend' : 'Absent';
      }
    }

    const lateApprovalStatus =
      resolvedStatus === 'Late' && lateMinutes > 0 ? 'Pending' : null;

    const query = `
      INSERT INTO attendance_daily_summary (
        user_id,
        attendance_date,
        first_in,
        last_out,
        total_punches,
        work_minutes,
        late_minutes,
        status,
        leave_request_id,
        late_approval_status,
        notes,
        is_manually_adjusted,
        adjusted_by,
        updated_at
      ) VALUES (
        $1, 
        $2::date, 
        $3::timestamptz, 
        $4::timestamptz, 
        CASE WHEN $3::timestamptz IS NOT NULL THEN GREATEST(1, CASE WHEN $4::timestamptz IS NOT NULL THEN 2 ELSE 1 END) ELSE 0 END,
        $5, 
        $6, 
        $7, 
        (SELECT lr.id FROM leave_requests lr WHERE lr.user_id = $1 AND LOWER(COALESCE(lr.status, '')) = 'approved' AND lr.start_date <= $2::date AND lr.end_date >= $2::date ORDER BY lr.id DESC LIMIT 1),
        $8,
        $9, 
        TRUE, 
        $10, 
        NOW()
      )
      ON CONFLICT (user_id, attendance_date) DO UPDATE SET
        first_in = EXCLUDED.first_in,
        last_out = EXCLUDED.last_out,
        total_punches = CASE WHEN EXCLUDED.total_punches > 0 THEN EXCLUDED.total_punches ELSE attendance_daily_summary.total_punches END,
        work_minutes = EXCLUDED.work_minutes,
        late_minutes = EXCLUDED.late_minutes,
        status = EXCLUDED.status,
        leave_request_id = COALESCE(EXCLUDED.leave_request_id, attendance_daily_summary.leave_request_id),
        late_approval_status = CASE
          WHEN EXCLUDED.late_approval_status = 'Pending' AND attendance_daily_summary.late_approval_status = 'Approved' THEN 'Approved'
          ELSE EXCLUDED.late_approval_status
        END,
        notes = EXCLUDED.notes,
        is_manually_adjusted = TRUE,
        adjusted_by = EXCLUDED.adjusted_by,
        updated_at = NOW()
      RETURNING *
    `;

    const result = await pool.query(query, [
      userId,
      date,
      firstInTs,
      lastOutTs,
      workMinutes,
      lateMinutes,
      resolvedStatus,
      lateApprovalStatus,
      notes ? String(notes).trim() : null,
      adminId
    ]);

    return res.json({
      success: true,
      message: 'Attendance successfully adjusted',
      data: result.rows[0]
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error adjustAttendance:', err.message);
    return res.status(500).json({ message: 'Failed to adjust attendance' });
  }
};

/**
 * Get Monthly Attendance Matrix for all employees in a given month (YYYY-MM)
 */
const getMonthlyMatrix = async (req, res) => {
  try {
    await Promise.all([ensureLateApprovalColumns(), ensureWeekendDutyRosterTable(), ensureEmployeeExemptionColumns()]);
    const { month, department, workLocation, search } = req.query;
    // Format YYYY-MM e.g. '2026-11'
    const targetMonth = month || getDhakaTodayStr().slice(0, 7);
    const startDate = `${targetMonth}-01`;

    // 1. Fetch active employees
    let userQuery = `
      SELECT 
        u.id AS user_id,
        u.employee_id,
        u.full_name,
        u.department,
        u.designation,
        u.work_location,
        u.office_start_time,
        u.office_end_time,
        u.grace_period_minutes,
        u.weekly_off,
        u.is_night_shift,
        u.profile_pic,
        TO_CHAR(u.joining_date, 'YYYY-MM-DD') AS joining_date
      FROM users u
      WHERE u.status ILIKE 'active'
        AND COALESCE(u.exclude_from_attendance, FALSE) = FALSE
    `;
    const params = [];
    if (department) {
      params.push(department);
      userQuery += ` AND BTRIM(u.department) = $${params.length}`;
    }
    if (workLocation) {
      params.push(workLocation);
      userQuery += ` AND u.work_location ILIKE $${params.length}`;
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      userQuery += ` AND (u.full_name ILIKE $${params.length} OR u.employee_id::text ILIKE $${params.length})`;
    }
    userQuery += ` ORDER BY u.department ASC, u.full_name ASC`;

    const [usersRes, deptRes, settings] = await Promise.all([
      pool.query(userQuery, params),
      pool.query(`
        SELECT DISTINCT BTRIM(department) AS department
        FROM users
        WHERE status ILIKE 'active'
          AND COALESCE(exclude_from_attendance, FALSE) = FALSE
          AND BTRIM(COALESCE(department, '')) <> ''
        ORDER BY department ASC
      `),
      getAttendanceSettings()
    ]);
    const users = usersRes.rows;
    const departmentsList = deptRes.rows.map(r => r.department);

    // Determine total days in this target month using UTC to avoid timezone drift
    const [yearNum, monthNum] = targetMonth.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();

    if (users.length === 0) {
      return res.json({
        success: true,
        month: targetMonth,
        daysInMonth,
        departments: departmentsList,
        employees: [],
        attendance: {},
        fridayRoster: {}
      });
    }

    const userIds = users.map(u => u.user_id);

    // 2. Fetch daily summary records, approved leaves, and Friday duty roster for that month
    const [summaryRes, leavesRes, rosterRes] = await Promise.all([
      pool.query(
        `SELECT 
          s.id AS summary_id,
          s.user_id,
          TO_CHAR(s.attendance_date, 'YYYY-MM-DD') AS date_str,
          s.first_in,
          s.last_out,
          s.total_punches,
          s.work_minutes,
          s.late_minutes,
          s.early_exit_minutes,
          s.status,
          s.is_manually_adjusted,
          s.notes,
          s.late_reason,
          s.late_approval_status,
          s.late_approval_remark,
          u_late.full_name AS late_approved_by_name,
          lt.name AS leave_type,
          lt.is_paid AS leave_is_paid,
          lr.half_day_period AS leave_half_day_period
         FROM attendance_daily_summary s
         LEFT JOIN leave_requests lr ON s.leave_request_id = lr.id
         LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
         LEFT JOIN users u_late ON s.late_approved_by = u_late.id
         WHERE s.user_id = ANY($1::int[])
           AND s.attendance_date >= $2::date
           AND s.attendance_date < ($2::date + INTERVAL '1 month')
         ORDER BY s.attendance_date ASC`,
        [userIds, startDate]
      ),
      pool.query(
        `SELECT 
          lr.user_id,
          TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
          TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
          lr.half_day_period,
          lt.name AS leave_type,
          lt.is_paid AS leave_is_paid
         FROM leave_requests lr
         JOIN leave_types lt ON lr.leave_type_id = lt.id
         WHERE lr.user_id = ANY($1::int[])
           AND lr.status = 'Approved'
           AND lr.end_date >= $2::date
           AND lr.start_date < ($2::date + INTERVAL '1 month')`,
        [userIds, startDate]
      ),
      pool.query(
        `SELECT
          wdr.user_id,
          TO_CHAR(wdr.duty_date, 'YYYY-MM-DD') AS date_str,
          wdr.shift_start,
          wdr.shift_end,
          wdr.notes
         FROM weekend_duty_roster wdr
         WHERE wdr.user_id = ANY($1::int[])
           AND wdr.duty_date >= $2::date
           AND wdr.duty_date < ($2::date + INTERVAL '1 month')`,
        [userIds, startDate]
      )
    ]);

    // 3. Map Friday duty roster by userId -> { dateStr: entry }
    const fridayRosterMap = {};
    for (const r of rosterRes.rows) {
      if (!fridayRosterMap[r.user_id]) fridayRosterMap[r.user_id] = {};
      fridayRosterMap[r.user_id][r.date_str] = {
        shift_start: r.shift_start,
        shift_end: r.shift_end,
        notes: r.notes
      };
    }

    // 4. Map attendance records by userId -> { dateStr: record }
    const usersById = {};
    for (const u of users) {
      usersById[u.user_id] = u;
    }
    const attendanceMap = {};
    for (const row of summaryRes.rows) {
      if (!attendanceMap[row.user_id]) attendanceMap[row.user_id] = {};
      const emp = usersById[row.user_id];
      const rosterEntry = fridayRosterMap[row.user_id]?.[row.date_str];
      const normalized = resolveDisplayAttendance({
        storedLateMinutes: row.late_minutes,
        firstIn: row.first_in,
        dateStr: row.date_str,
        shiftStartStr: rosterEntry?.shift_start || emp?.office_start_time || settings.officeStartTime,
        shiftEndStr: rosterEntry?.shift_end || emp?.office_end_time || settings.officeEndTime,
        graceMinutes: emp?.grace_period_minutes,
        fallbackGraceMinutes: settings.gracePeriodMinutes,
        status: row.status,
        lateApprovalStatus: row.late_approval_status,
        halfDayPeriod: row.leave_half_day_period,
        isManuallyAdjusted: row.is_manually_adjusted
      });
      attendanceMap[row.user_id][row.date_str] = {
        ...row,
        ...normalized
      };
    }

    // Overlay approved leaves using UTC-noon calendar stepping (timezone-safe on any server)
    const dhakaToday = getDhakaTodayStr();
    for (const lRow of leavesRes.rows) {
      const uId = lRow.user_id;
      if (!attendanceMap[uId]) attendanceMap[uId] = {};

      const cur = parseIsoDateUtc(lRow.start_date);
      const endDt = parseIsoDateUtc(lRow.end_date);
      if (!cur || !endDt) continue;
      while (cur <= endDt) {
        const dStr = formatIsoDateUtc(cur);
        if (dStr.startsWith(`${targetMonth}-`)) {
          const isUnrosteredFriday = getDhakaDayOfWeek(dStr) === 5 && !fridayRosterMap[uId]?.[dStr];
          if (!isUnrosteredFriday && (!attendanceMap[uId][dStr] || attendanceMap[uId][dStr].status === 'Absent')) {
            const isHalf = Boolean(lRow.half_day_period);
            attendanceMap[uId][dStr] = {
              user_id: uId,
              date_str: dStr,
              status: isHalf ? 'Half-Day' : 'Leave',
              leave_type: lRow.leave_type,
              leave_is_paid: lRow.leave_is_paid,
              leave_half_day_period: lRow.half_day_period || null,
              half_day_no_punch: Boolean(isHalf && dStr < dhakaToday),
              notes: 'Approved Leave'
            };
          }
        }
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }

    return res.json({
      success: true,
      month: targetMonth,
      daysInMonth,
      departments: departmentsList,
      employees: users,
      attendance: attendanceMap,
      fridayRoster: fridayRosterMap
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error getMonthlyMatrix:', err.message);
    return res.status(500).json({ message: 'Failed to fetch monthly attendance matrix' });
  }
};


const getLateApprovals = async (req, res) => {
  try {
    await ensureLateApprovalColumns();
    const userId = req.user?.id;
    if (!userId) return res.status(403).json({ message: 'Unauthorized' });

    const isGlobal = hasGlobalLeaveManage(req.user);
    if (!isGlobal) {
      const actorName = String(req.user?.full_name || '').trim().toLowerCase();
      const appRes = actorName
        ? await pool.query(
            "SELECT 1 FROM users WHERE (leave_approver_id = $1 OR final_leave_approver_id = $1 OR LOWER(TRIM(COALESCE(reporting_manager, ''))) = $2) AND LOWER(COALESCE(status, 'active')) = 'active' LIMIT 1",
            [userId, actorName]
          )
        : await pool.query(
            "SELECT 1 FROM users WHERE (leave_approver_id = $1 OR final_leave_approver_id = $1) AND LOWER(COALESCE(status, 'active')) = 'active' LIMIT 1",
            [userId]
          );
      if (appRes.rows.length === 0) {
        return res.status(403).json({ message: 'Unauthorized' });
      }
    }

    const statusFilter = String(req.query.status || 'Pending').trim();
    const params = [];
    const conditions = ['s.late_approval_status IS NOT NULL'];

    if (!isGlobal) {
      params.push(userId);
      const idParam = params.length;
      const actorName = String(req.user?.full_name || '').trim().toLowerCase();
      if (actorName) {
        params.push(actorName);
        conditions.push(`(u.leave_approver_id = $${idParam} OR u.final_leave_approver_id = $${idParam} OR LOWER(TRIM(COALESCE(u.reporting_manager, ''))) = $${params.length})`);
      } else {
        conditions.push(`(u.leave_approver_id = $${idParam} OR u.final_leave_approver_id = $${idParam})`);
      }
    }

    if (statusFilter && statusFilter !== 'All') {
      params.push(statusFilter);
      conditions.push(`s.late_approval_status = $${params.length}`);
    }

    const query = `
      SELECT
        s.id,
        s.user_id,
        TO_CHAR(s.attendance_date, 'YYYY-MM-DD') AS attendance_date,
        s.first_in,
        s.last_out,
        s.work_minutes,
        s.late_minutes,
        s.status,
        s.is_manually_adjusted,
        s.late_approval_status,
        s.late_approval_remark,
        s.late_reason,
        s.late_approved_at,
        u.employee_id,
        u.full_name,
        u.department,
        u.designation,
        u.office_start_time,
        u.office_end_time,
        u.grace_period_minutes,
        u.profile_pic,
        wdr.shift_start AS roster_shift_start,
        wdr.shift_end AS roster_shift_end,
        lr.half_day_period AS leave_half_day_period,
        la.full_name AS late_approved_by_name
      FROM attendance_daily_summary s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN weekend_duty_roster wdr ON wdr.user_id = s.user_id AND wdr.duty_date = s.attendance_date
      LEFT JOIN leave_requests lr ON s.leave_request_id = lr.id
      LEFT JOIN users la ON s.late_approved_by = la.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY s.attendance_date DESC, s.first_in DESC
    `;

    const [result, settings] = await Promise.all([
      pool.query(query, params),
      getAttendanceSettings()
    ]);
    const items = result.rows
      .map((row) => {
        const normalized = resolveDisplayAttendance({
          storedLateMinutes: row.late_minutes,
          firstIn: row.first_in,
          dateStr: row.attendance_date,
          shiftStartStr: row.roster_shift_start || row.office_start_time || settings.officeStartTime,
          shiftEndStr: row.roster_shift_end || row.office_end_time || settings.officeEndTime,
          graceMinutes: row.grace_period_minutes,
          fallbackGraceMinutes: settings.gracePeriodMinutes,
          status: row.status,
          lateApprovalStatus: row.late_approval_status,
          halfDayPeriod: row.leave_half_day_period,
          isManuallyAdjusted: row.is_manually_adjusted
        });
        return {
          ...row,
          ...normalized
        };
      })
      .filter((row) => !(statusFilter === 'Pending' && row.leave_half_day_period && row.late_minutes === 0));
    return res.json({ success: true, items });
  } catch (err) {
    console.error('[ATTENDANCE] Error getLateApprovals:', err.message);
    return res.status(500).json({ message: 'Failed to load late approvals' });
  }
};

const approveLateArrival = async (req, res) => {
  try {
    const actorId = req.user?.id;
    if (!actorId) return res.status(403).json({ message: 'Unauthorized' });

    const summaryId = parseInt(req.params.id, 10);
    if (Number.isNaN(summaryId)) {
      return res.status(400).json({ message: 'Invalid attendance record ID' });
    }

    const remark = String(req.body?.remark || '').trim();
    if (!remark) {
      return res.status(400).json({ message: 'কারণ / রিমার্ক লেখা বাধ্যতামূলক।' });
    }

    const recRes = await pool.query(
      `SELECT s.id, s.user_id, s.late_approval_status, u.leave_approver_id, u.final_leave_approver_id, u.reporting_manager
       FROM attendance_daily_summary s
       JOIN users u ON s.user_id = u.id
       WHERE s.id = $1`,
      [summaryId]
    );
    if (recRes.rows.length === 0) {
      return res.status(404).json({ message: 'Attendance record not found' });
    }

    const record = recRes.rows[0];
    if (Number(record.user_id) === Number(actorId)) {
      return res.status(403).json({ message: 'নিজের দেরিতে উপস্থিতি নিজে অনুমোদন করা যাবে না।' });
    }

    const isGlobal = hasGlobalLeaveManage(req.user);
    const actorName = String(req.user?.full_name || '').trim().toLowerCase();
    const reportingManagerName = String(record.reporting_manager || '').trim().toLowerCase();
    const isReportingManager = Boolean(actorName && reportingManagerName && actorName === reportingManagerName);
    const isApprover =
      Number(record.leave_approver_id) === Number(actorId) ||
      Number(record.final_leave_approver_id) === Number(actorId) ||
      isReportingManager;
    if (!isGlobal && !isApprover) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    await pool.query(
      `UPDATE attendance_daily_summary
       SET status = 'Present',
           late_approval_status = 'Approved',
           late_approved_by = $2,
           late_approved_at = NOW(),
           late_approval_remark = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [summaryId, actorId, remark]
    );

    return res.json({ success: true, message: 'দেরিতে উপস্থিতি অনুমোদিত (Present) হয়েছে।' });
  } catch (err) {
    console.error('[ATTENDANCE] Error approveLateArrival:', err.message);
    return res.status(500).json({ message: 'Failed to approve late arrival' });
  }
};

const getMyAttendance = async (req, res) => {
  try {
    await Promise.all([ensureLateApprovalColumns(), ensureWeekendDutyRosterTable()]);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const dhakaNow = getDhakaTodayStr();
    const targetMonth = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
      ? String(req.query.month)
      : dhakaNow.slice(0, 7);
    const startDate = `${targetMonth}-01`;

    const [settings, userRes, summaryRes, leavesRes, monthRosterRes, upcomingRosterRes] = await Promise.all([
      getAttendanceSettings(),
      pool.query(
        `SELECT id, employee_id, full_name, department, designation, office_start_time, office_end_time,
                grace_period_minutes, weekly_off, is_night_shift
         FROM users WHERE id = $1`,
        [userId]
      ),
      pool.query(
        `SELECT
           s.id,
           TO_CHAR(s.attendance_date, 'YYYY-MM-DD') AS date_str,
           s.first_in,
           s.last_out,
           s.total_punches,
           s.work_minutes,
           s.late_minutes,
           s.early_exit_minutes,
           s.status,
           s.is_manually_adjusted,
           s.notes,
           s.late_approval_status,
           s.late_approval_remark,
           s.late_reason,
           s.late_approved_at,
           la.full_name AS late_approved_by_name,
           lt.name AS leave_type,
           lr.half_day_period AS leave_half_day_period
         FROM attendance_daily_summary s
         LEFT JOIN leave_requests lr ON s.leave_request_id = lr.id
         LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
         LEFT JOIN users la ON s.late_approved_by = la.id
         WHERE s.user_id = $1
           AND s.attendance_date >= $2::date
           AND s.attendance_date < ($2::date + INTERVAL '1 month')
         ORDER BY s.attendance_date DESC`,
        [userId, startDate]
      ),
      pool.query(
        `SELECT
           TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
           TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
           lr.half_day_period,
           lt.name AS leave_type
         FROM leave_requests lr
         JOIN leave_types lt ON lr.leave_type_id = lt.id
         WHERE lr.user_id = $1
           AND lr.status = 'Approved'
           AND lr.end_date >= $2::date
           AND lr.start_date < ($2::date + INTERVAL '1 month')`,
        [userId, startDate]
      ),
      pool.query(
        `SELECT
           TO_CHAR(duty_date, 'YYYY-MM-DD') AS duty_date,
           shift_start,
           shift_end,
           notes
         FROM weekend_duty_roster
         WHERE user_id = $1
           AND duty_date >= $2::date
           AND duty_date < ($2::date + INTERVAL '1 month')
         ORDER BY duty_date ASC`,
        [userId, startDate]
      ),
      pool.query(
        `SELECT
           TO_CHAR(duty_date, 'YYYY-MM-DD') AS duty_date,
           shift_start,
           shift_end,
           notes
         FROM weekend_duty_roster
         WHERE user_id = $1
           AND duty_date >= $2::date
         ORDER BY duty_date ASC
         LIMIT 6`,
        [userId, dhakaNow]
      )
    ]);

    if (userRes.rows.length === 0) return res.status(404).json({ message: 'User not found' });
    const emp = userRes.rows[0];

    const rosterByDate = {};
    for (const r of monthRosterRes.rows) {
      rosterByDate[r.duty_date] = r;
    }

    const byDate = {};
    for (const row of summaryRes.rows) {
      const rosterInfo = rosterByDate[row.date_str];
      const normalized = resolveDisplayAttendance({
        storedLateMinutes: row.late_minutes,
        firstIn: row.first_in,
        dateStr: row.date_str,
        shiftStartStr: rosterInfo?.shift_start || emp.office_start_time || settings.officeStartTime,
        shiftEndStr: rosterInfo?.shift_end || emp.office_end_time || settings.officeEndTime,
        graceMinutes: emp.grace_period_minutes,
        fallbackGraceMinutes: settings.gracePeriodMinutes,
        status: row.status,
        lateApprovalStatus: row.late_approval_status,
        halfDayPeriod: row.leave_half_day_period,
        isManuallyAdjusted: row.is_manually_adjusted
      });
      byDate[row.date_str] = {
        ...row,
        ...normalized,
        is_weekend_duty_rostered: Boolean(rosterInfo),
        roster_notes: rosterInfo?.notes || null,
        roster_shift_start: rosterInfo?.shift_start || null,
        roster_shift_end: rosterInfo?.shift_end || null
      };
    }

    // Timezone-safe UTC-noon stepping for approved leaves
    for (const lv of leavesRes.rows) {
      const cur = parseIsoDateUtc(lv.start_date);
      const endDt = parseIsoDateUtc(lv.end_date);
      if (!cur || !endDt) continue;
      while (cur <= endDt) {
        const dStr = formatIsoDateUtc(cur);
        const isUnrosteredFriday = getDhakaDayOfWeek(dStr) === 5 && !rosterByDate[dStr];
        if (dStr.startsWith(`${targetMonth}-`) && !isUnrosteredFriday && (!byDate[dStr] || byDate[dStr].status === 'Absent')) {
          const rosterInfo = rosterByDate[dStr];
          const isHalf = Boolean(lv.half_day_period);
          byDate[dStr] = {
            date_str: dStr,
            status: isHalf ? 'Half-Day' : 'Leave',
            leave_type: lv.leave_type,
            leave_half_day_period: lv.half_day_period,
            half_day_no_punch: Boolean(isHalf && dStr < dhakaNow),
            notes: 'Approved Leave',
            is_weekend_duty_rostered: Boolean(rosterInfo),
            roster_notes: rosterInfo?.notes || null
          };
        }
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }

    // Fill all dates of the month up to today (Dhaka):
    // Friday without roster = Weekend; rostered Friday without punch = Absent; Sat–Thu without punch = Absent
    const [yearNum, monthNum] = targetMonth.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const dStr = `${targetMonth}-${String(d).padStart(2, '0')}`;
      if (dStr > dhakaNow) break;
      if (!byDate[dStr]) {
        const isFriday = getDhakaDayOfWeek(dStr) === 5;
        const rosterInfo = rosterByDate[dStr];
        const isOffDay = isFriday && !rosterInfo;
        byDate[dStr] = {
          date_str: dStr,
          status: isOffDay ? 'Weekend' : 'Absent',
          is_weekend_duty_rostered: Boolean(rosterInfo),
          roster_notes: rosterInfo?.notes || null,
          roster_shift_start: rosterInfo?.shift_start || null,
          roster_shift_end: rosterInfo?.shift_end || null
        };
      }
    }

    const records = Object.values(byDate).sort((a, b) => b.date_str.localeCompare(a.date_str));
    return res.json({
      success: true,
      month: targetMonth,
      employee: emp,
      settings: {
        office_start_time: settings.officeStartTime,
        office_end_time: settings.officeEndTime,
        grace_period_minutes: settings.gracePeriodMinutes
      },
      records,
      fridayDuties: monthRosterRes.rows,
      upcomingFridayDuties: upcomingRosterRes.rows
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error getMyAttendance:', err.message);
    return res.status(500).json({ message: 'Failed to load attendance' });
  }
};

const submitLateReason = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const summaryId = parseInt(req.params.id, 10);
    if (Number.isNaN(summaryId)) return res.status(400).json({ message: 'Invalid ID' });

    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ message: 'দেরির কারণ লেখা বাধ্যতামূলক।' });
    if (reason.length > 1000) {
      return res.status(400).json({ message: 'কারণটি সর্বোচ্চ ১০০০ অক্ষরের মধ্যে লিখুন।' });
    }

    const resUpdate = await pool.query(
      `UPDATE attendance_daily_summary
       SET late_reason = $3,
           late_approval_status = COALESCE(late_approval_status, 'Pending'),
           updated_at = NOW()
       WHERE id = $1
         AND user_id = $2
         AND (
           late_approval_status = 'Pending'
           OR (
             COALESCE(late_minutes, 0) > 0
             AND COALESCE(late_approval_status, '') <> 'Approved'
             AND status IN ('Late', 'Absent')
           )
         )
       RETURNING id`,
      [summaryId, userId, reason]
    );
    if (resUpdate.rowCount === 0) {
      return res.status(404).json({ message: 'Pending late record not found' });
    }
    return res.json({ success: true, message: 'দেরির কারণ অ্যাপ্রুভারের জন্য সংরক্ষিত হয়েছে।' });
  } catch (err) {
    console.error('[ATTENDANCE] Error submitLateReason:', err.message);
    return res.status(500).json({ message: 'Failed to submit late reason' });
  }
};

/**
 * Helper: list all Fridays (YYYY-MM-DD) in a given YYYY-MM month
 */
const getFridaysInMonth = (targetMonth) => {
  const [y, m] = String(targetMonth).split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return [];
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const fridays = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (getDhakaDayOfWeek(iso) === 5) {
      fridays.push(iso);
    }
  }
  return fridays;
};

/**
 * Helper: validate HH:MM or HH:MM:SS string (nullable)
 */
const normalizeTimeInput = (val) => {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const s = String(val).trim();
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(s)) return undefined;
  const [h, m, sec = 0] = s.split(':').map(Number);
  if (h > 23 || m > 59 || sec > 59) return undefined;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

/**
 * Helper: sync daily attendance summary for users whose Friday duty roster changed
 */
const syncAttendanceAfterRosterChange = async (userIds, dutyDate) => {
  const today = getDhakaTodayStr();
  if (!dutyDate || dutyDate > today || !Array.isArray(userIds) || userIds.length === 0) return;

  for (const uid of userIds) {
    try {
      await recalculateDailyAttendance(uid, dutyDate);
    } catch (err) {
      console.error(`[ATTENDANCE] Roster recalc failed for user ${uid} on ${dutyDate}:`, err.message);
    }
  }
};

const VALID_DUTY_GROUPS = new Set(['day_support', 'night_support', 'technician']);
const DEFAULT_NOTICE_TITLE = 'শুক্রবারে ডিউটির তালিকা';
const DEFAULT_NOTICE_SUBTITLE = 'উক্ত তারিখে কেউ ডিউটি না করলে তার পরবর্তী ৩ (তিন) দিন অনুপস্থিত হিসেবে গণ্য হবে।';
const DEFAULT_NOTICE_SIGNATORIES = ['সি.ই.ও', 'অপারেশন ব্যবস্থাপক', 'ম্যানেজমেন্ট'];

const normalizeDutyGroup = (val) => {
  if (val === undefined) return undefined;
  if (val === null || String(val).trim() === '') return null;
  const g = String(val).trim().toLowerCase();
  if (VALID_DUTY_GROUPS.has(g)) return g;
  return false;
};

const normalizeDisplayName = (val) => {
  if (val === undefined) return undefined;
  if (val === null) return null;
  const s = String(val).trim().slice(0, 60);
  return s || null;
};

const parseSignatories = (raw) => {
  const arr = Array.isArray(raw) ? raw : DEFAULT_NOTICE_SIGNATORIES;
  const cleaned = arr
    .map((s) => String(s || '').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 5);
  return cleaned.length > 0 ? cleaned : [...DEFAULT_NOTICE_SIGNATORIES];
};

const bumpNoticeRevision = async (client, month, actorId, note = null) => {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) return 1;
  const cleanedNote = note ? String(note).trim().slice(0, 300) : null;
  const r = await client.query(
    `INSERT INTO weekend_duty_notice_meta (
       month, title, subtitle, signatories, revision_no, last_updated_note, updated_by, updated_at
     ) VALUES ($1, $2, $3, $4::jsonb, 1, $5, $6, NOW())
     ON CONFLICT (month) DO UPDATE SET
       revision_no = weekend_duty_notice_meta.revision_no + 1,
       last_updated_note = COALESCE($5, weekend_duty_notice_meta.last_updated_note),
       updated_by = $6,
       updated_at = NOW()
     RETURNING revision_no`,
    [
      month,
      DEFAULT_NOTICE_TITLE,
      DEFAULT_NOTICE_SUBTITLE,
      JSON.stringify(DEFAULT_NOTICE_SIGNATORIES),
      cleanedNote,
      actorId || null
    ]
  );
  return Number(r.rows[0]?.revision_no || 1);
};

const upsertNamePref = async (client, userId, displayName, dutyGroup) => {
  const hasName = typeof displayName === 'string' && displayName.length > 0;
  const hasGroup = typeof dutyGroup === 'string' && VALID_DUTY_GROUPS.has(dutyGroup);
  if (!hasName && !hasGroup) return;
  await client.query(
    `INSERT INTO weekend_duty_name_prefs (user_id, short_name, default_group, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       short_name = COALESCE(EXCLUDED.short_name, weekend_duty_name_prefs.short_name),
       default_group = COALESCE(EXCLUDED.default_group, weekend_duty_name_prefs.default_group),
       updated_at = NOW()`,
    [userId, hasName ? displayName : null, hasGroup ? dutyGroup : null]
  );
};

/**
 * GET /api/attendance/weekend-duty-roster
 * Returns all Fridays in targetMonth with counts, full monthly roster matrix, notice meta,
 * and all active employees with roster & live attendance status for selectedDate
 */
const getWeekendDutyRoster = async (req, res) => {
  try {
    await Promise.all([ensureWeekendDutyRosterTable(), ensureEmployeeExemptionColumns(pool)]);
    const today = getDhakaTodayStr();
    const targetMonth = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
      ? String(req.query.month)
      : today.slice(0, 7);

    const fridays = getFridaysInMonth(targetMonth);
    if (fridays.length === 0) {
      return res.status(400).json({ message: 'Invalid month format' });
    }

    let selectedDate = String(req.query.date || '').trim();
    if (!fridays.includes(selectedDate)) {
      selectedDate = fridays.find((f) => f >= today) || fridays[fridays.length - 1];
    }

    const startDate = `${targetMonth}-01`;

    const [monthCountsRes, monthRowsRes, noticeMetaRes, employeesRes, deptRes, settings] = await Promise.all([
      pool.query(
        `SELECT
           TO_CHAR(wdr.duty_date, 'YYYY-MM-DD') AS duty_date,
           COUNT(*)::int AS assigned_count,
           COUNT(*) FILTER (WHERE s.status IN ('Weekend Duty', 'Overtime', 'Present', 'Late', 'Half-Day'))::int AS worked_count,
           COUNT(*) FILTER (WHERE wdr.duty_date <= $2::date AND (s.status IS NULL OR s.status = 'Absent'))::int AS missed_count
         FROM weekend_duty_roster wdr
         JOIN users u ON u.id = wdr.user_id AND u.status ILIKE 'active' AND COALESCE(u.exclude_from_attendance, FALSE) = FALSE
         LEFT JOIN attendance_daily_summary s
           ON s.user_id = wdr.user_id AND s.attendance_date = wdr.duty_date
         WHERE wdr.duty_date >= $1::date
           AND wdr.duty_date < ($1::date + INTERVAL '1 month')
         GROUP BY wdr.duty_date`,
        [startDate, today]
      ),
      pool.query(
        `SELECT
           wdr.id AS roster_id,
           TO_CHAR(wdr.duty_date, 'YYYY-MM-DD') AS duty_date,
           wdr.user_id,
           wdr.duty_group,
           wdr.display_name,
           wdr.shift_start AS roster_shift_start,
           wdr.shift_end AS roster_shift_end,
           wdr.notes AS roster_notes,
           wdr.updated_at AS roster_updated_at,
           u_by.full_name AS assigned_by_name,
           u.employee_id,
           u.full_name,
           u.department,
           u.designation,
           u.work_location,
           u.profile_pic,
           u.office_start_time,
           u.office_end_time,
           u.grace_period_minutes,
           pref.short_name AS default_short_name,
           pref.default_group AS default_duty_group,
           s.status AS summary_status,
           s.is_manually_adjusted,
           s.first_in,
           s.last_out,
           s.work_minutes,
           s.late_minutes,
           lt.name AS leave_type,
           lr.half_day_period AS leave_half_day_period
         FROM weekend_duty_roster wdr
         JOIN users u ON u.id = wdr.user_id AND COALESCE(u.exclude_from_attendance, FALSE) = FALSE
         LEFT JOIN weekend_duty_name_prefs pref ON pref.user_id = u.id
         LEFT JOIN users u_by ON u_by.id = wdr.assigned_by
         LEFT JOIN attendance_daily_summary s
           ON s.user_id = wdr.user_id AND s.attendance_date = wdr.duty_date
         LEFT JOIN leave_requests lr
           ON lr.user_id = wdr.user_id AND lr.status = 'Approved' AND wdr.duty_date BETWEEN lr.start_date AND lr.end_date
         LEFT JOIN leave_types lt
           ON lt.id = lr.leave_type_id
         WHERE wdr.duty_date >= $1::date
           AND wdr.duty_date < ($1::date + INTERVAL '1 month')
         ORDER BY wdr.duty_date ASC, wdr.id ASC`,
        [startDate]
      ),
      pool.query(
        `SELECT
           m.month,
           m.title,
           m.subtitle,
           m.signatories,
           m.revision_no,
           m.last_updated_note,
           m.updated_at,
           u.full_name AS updated_by_name
         FROM weekend_duty_notice_meta m
         LEFT JOIN users u ON u.id = m.updated_by
         WHERE m.month = $1`,
        [targetMonth]
      ),
      pool.query(
        `SELECT
           u.id AS user_id,
           u.employee_id,
           u.full_name,
           u.department,
           u.designation,
           u.work_location,
           u.profile_pic,
           u.office_start_time,
           u.office_end_time,
           u.grace_period_minutes,
           pref.short_name AS default_short_name,
           pref.default_group AS default_duty_group,
           (wdr.id IS NOT NULL) AS is_rostered,
           wdr.id AS roster_id,
           wdr.duty_group,
           wdr.display_name,
           wdr.shift_start AS roster_shift_start,
           wdr.shift_end AS roster_shift_end,
           wdr.notes AS roster_notes,
           wdr.updated_at AS roster_updated_at,
           u_by.full_name AS assigned_by_name,
           s.status AS summary_status,
           s.is_manually_adjusted,
           s.first_in,
           s.last_out,
           s.work_minutes,
           s.late_minutes,
           lt.name AS leave_type,
           lr.half_day_period AS leave_half_day_period
         FROM users u
         LEFT JOIN weekend_duty_name_prefs pref ON pref.user_id = u.id
         LEFT JOIN weekend_duty_roster wdr
           ON wdr.user_id = u.id AND wdr.duty_date = $1::date
         LEFT JOIN users u_by
           ON u_by.id = wdr.assigned_by
         LEFT JOIN attendance_daily_summary s
           ON s.user_id = u.id AND s.attendance_date = $1::date
         LEFT JOIN leave_requests lr
           ON lr.user_id = u.id AND lr.status = 'Approved' AND $1::date BETWEEN lr.start_date AND lr.end_date
         LEFT JOIN leave_types lt
           ON lt.id = lr.leave_type_id
         WHERE u.status ILIKE 'active'
           AND COALESCE(u.exclude_from_attendance, FALSE) = FALSE
         ORDER BY (wdr.id IS NOT NULL) DESC, COALESCE(wdr.id, 999999999) ASC, u.department ASC, u.full_name ASC`,
        [selectedDate]
      ),
      pool.query(`
        SELECT DISTINCT BTRIM(department) AS department
        FROM users
        WHERE status ILIKE 'active'
          AND COALESCE(exclude_from_attendance, FALSE) = FALSE
          AND BTRIM(COALESCE(department, '')) <> ''
        ORDER BY department ASC
      `),
      getAttendanceSettings()
    ]);

    const countsByDate = {};
    for (const row of monthCountsRes.rows) {
      countsByDate[row.duty_date] = {
        assignedCount: row.assigned_count,
        workedCount: row.worked_count,
        missedCount: row.missed_count
      };
    }

    const entriesByDate = {};
    for (const f of fridays) entriesByDate[f] = [];
    let latestRosterUpdate = null;

    for (const row of monthRowsRes.rows) {
      const dateStr = row.duty_date;
      if (!entriesByDate[dateStr]) entriesByDate[dateStr] = [];
      const isFutureDate = dateStr > today;
      let effectiveStatus = 'Scheduled';
      if (row.summary_status) {
        effectiveStatus = row.summary_status;
      } else if (row.leave_type) {
        effectiveStatus = 'Leave';
      } else {
        effectiveStatus = isFutureDate ? 'Scheduled' : 'Absent';
      }
      const normalized = resolveDisplayAttendance({
        storedLateMinutes: row.late_minutes,
        firstIn: row.first_in,
        dateStr,
        shiftStartStr: row.roster_shift_start || row.office_start_time || settings.officeStartTime,
        shiftEndStr: row.roster_shift_end || row.office_end_time || settings.officeEndTime,
        graceMinutes: row.grace_period_minutes,
        fallbackGraceMinutes: settings.gracePeriodMinutes,
        status: effectiveStatus,
        halfDayPeriod: row.leave_half_day_period,
        isManuallyAdjusted: row.is_manually_adjusted
      });
      if (row.roster_updated_at) {
        const ts = new Date(row.roster_updated_at).getTime();
        if (!Number.isNaN(ts) && (!latestRosterUpdate || ts > latestRosterUpdate)) {
          latestRosterUpdate = ts;
        }
      }
      entriesByDate[dateStr].push({
        roster_id: row.roster_id,
        duty_date: dateStr,
        user_id: row.user_id,
        employee_id: row.employee_id,
        full_name: row.full_name,
        department: row.department,
        designation: row.designation,
        work_location: row.work_location,
        profile_pic: row.profile_pic,
        duty_group: row.duty_group || null,
        display_name: row.display_name || row.default_short_name || null,
        roster_shift_start: row.roster_shift_start,
        roster_shift_end: row.roster_shift_end,
        roster_notes: row.roster_notes,
        roster_updated_at: row.roster_updated_at,
        assigned_by_name: row.assigned_by_name,
        first_in: row.first_in,
        last_out: row.last_out,
        work_minutes: row.work_minutes,
        late_minutes: normalized.late_minutes,
        leave_type: row.leave_type,
        effective_status: normalized.status
      });
    }

    const fridaySummaries = fridays.map((dateStr) => ({
      date: dateStr,
      isPast: dateStr < today,
      isToday: dateStr === today,
      isFuture: dateStr > today,
      assignedCount: countsByDate[dateStr]?.assignedCount || 0,
      workedCount: countsByDate[dateStr]?.workedCount || 0,
      missedCount: countsByDate[dateStr]?.missedCount || 0
    }));

    const monthSchedule = fridays.map((dateStr) => {
      const items = entriesByDate[dateStr] || [];
      return {
        date: dateStr,
        isPast: dateStr < today,
        isToday: dateStr === today,
        isFuture: dateStr > today,
        assignedCount: items.length,
        workedCount: items.filter((e) =>
          ['Weekend Duty', 'Overtime', 'Present', 'Late', 'Half-Day'].includes(e.effective_status)
        ).length,
        missedCount: dateStr <= today ? items.filter((e) => e.effective_status === 'Absent').length : 0,
        entries: items
      };
    });

    const metaRow = noticeMetaRes.rows[0] || null;
    const noticeMeta = {
      month: targetMonth,
      title: metaRow?.title || DEFAULT_NOTICE_TITLE,
      subtitle: metaRow?.subtitle || DEFAULT_NOTICE_SUBTITLE,
      signatories: parseSignatories(metaRow?.signatories),
      revisionNo: Number(metaRow?.revision_no || 1),
      lastUpdatedNote: metaRow?.last_updated_note || '',
      updatedAt: metaRow?.updated_at || (latestRosterUpdate ? new Date(latestRosterUpdate).toISOString() : null),
      updatedByName: metaRow?.updated_by_name || null
    };

    const isFutureSelected = selectedDate > today;
    const employees = employeesRes.rows.map((row) => {
      let effectiveStatus = 'Weekend';
      if (row.summary_status) {
        effectiveStatus = row.summary_status;
      } else if (row.leave_type && row.is_rostered) {
        effectiveStatus = 'Leave';
      } else if (row.is_rostered) {
        effectiveStatus = isFutureSelected ? 'Scheduled' : 'Absent';
      }
      const normalized = resolveDisplayAttendance({
        storedLateMinutes: row.late_minutes,
        firstIn: row.first_in,
        dateStr: selectedDate,
        shiftStartStr: row.is_rostered && row.roster_shift_start
          ? row.roster_shift_start
          : (row.office_start_time || settings.officeStartTime),
        shiftEndStr: row.is_rostered && row.roster_shift_end
          ? row.roster_shift_end
          : (row.office_end_time || settings.officeEndTime),
        graceMinutes: row.grace_period_minutes,
        fallbackGraceMinutes: settings.gracePeriodMinutes,
        status: effectiveStatus,
        halfDayPeriod: row.leave_half_day_period,
        isManuallyAdjusted: row.is_manually_adjusted
      });
      return {
        ...row,
        display_name: row.display_name || row.default_short_name || null,
        late_minutes: normalized.late_minutes,
        half_day_no_punch: normalized.half_day_no_punch,
        effective_status: normalized.status
      };
    });

    const assignedEmployees = employees.filter((e) => e.is_rostered);
    const workedCount = assignedEmployees.filter((e) =>
      ['Weekend Duty', 'Overtime', 'Present', 'Late', 'Half-Day'].includes(e.effective_status)
    ).length;
    const missedCount = !isFutureSelected
      ? assignedEmployees.filter((e) => e.effective_status === 'Absent').length
      : 0;

    return res.json({
      success: true,
      month: targetMonth,
      selectedDate,
      today,
      fridays: fridaySummaries,
      monthSchedule,
      noticeMeta,
      departments: deptRes.rows.map((r) => r.department),
      summary: {
        totalEmployees: employees.length,
        assignedCount: assignedEmployees.length,
        workedCount,
        missedCount,
        regularOffCount: employees.length - assignedEmployees.length
      },
      employees
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error getWeekendDutyRoster:', err.message);
    return res.status(500).json({ message: 'Failed to load Friday duty roster' });
  }
};

/**
 * PUT /api/attendance/weekend-duty-roster
 * Replaces the assigned employee roster for a single Friday atomically and recalculates attendance for changed employees
 */
const saveWeekendDutyRoster = async (req, res) => {
  const client = await pool.connect();
  try {
    await ensureWeekendDutyRosterTable();
    const actorId = req.user?.id || null;
    const dutyDate = String(req.body?.dutyDate || '').trim();
    const rawEntries = req.body?.entries;
    const updateNote = req.body?.updateNote ? String(req.body.updateNote).trim().slice(0, 300) : null;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dutyDate) || !parseIsoDateUtc(dutyDate)) {
      return res.status(400).json({ message: 'সঠিক তারিখ (YYYY-MM-DD) প্রদান করুন।' });
    }
    if (getDhakaDayOfWeek(dutyDate) !== 5) {
      return res.status(400).json({ message: 'শুধুমাত্র শুক্রবারের জন্য উইকেন্ড ডিউটি রস্টার সেট করা যাবে।' });
    }
    if (!Array.isArray(rawEntries)) {
      return res.status(400).json({ message: 'Invalid entries list' });
    }
    if (rawEntries.length > 500) {
      return res.status(400).json({ message: 'একবারে সর্বোচ্চ ৫০০ জন কর্মী নির্ধারণ করা যাবে।' });
    }

    // Deduplicate & validate entries
    const cleanedMap = new Map();
    for (const item of rawEntries) {
      const uid = parseInt(item?.userId, 10);
      if (!Number.isInteger(uid) || uid <= 0) {
        return res.status(400).json({ message: 'অবৈধ কর্মী আইডি পাওয়া গেছে।' });
      }
      const shiftStart = item?.shiftStart === undefined ? undefined : normalizeTimeInput(item?.shiftStart);
      const shiftEnd = item?.shiftEnd === undefined ? undefined : normalizeTimeInput(item?.shiftEnd);
      if (shiftStart === undefined && item?.shiftStart !== undefined) {
        return res.status(400).json({ message: 'সঠিক শিফট সময় (HH:MM) প্রদান করুন।' });
      }
      if (shiftEnd === undefined && item?.shiftEnd !== undefined) {
        return res.status(400).json({ message: 'সঠিক শিফট সময় (HH:MM) প্রদান করুন।' });
      }
      const dutyGroup = normalizeDutyGroup(item?.dutyGroup);
      if (dutyGroup === false) {
        return res.status(400).json({ message: 'অবৈধ ডিউটি গ্রুপ পাওয়া গেছে।' });
      }
      const displayName = normalizeDisplayName(item?.displayName);
      const notes = item?.notes === undefined
        ? undefined
        : (item?.notes ? String(item.notes).trim().slice(0, 300) : null);
      cleanedMap.set(uid, { userId: uid, shiftStart, shiftEnd, notes, dutyGroup, displayName });
    }
    const cleanedEntries = Array.from(cleanedMap.values());
    const nextUserIds = cleanedEntries.map((e) => e.userId);

    await client.query('BEGIN');

    const prevRes = await client.query(
      `SELECT user_id FROM weekend_duty_roster WHERE duty_date = $1::date`,
      [dutyDate]
    );
    const prevUserIds = prevRes.rows.map((r) => Number(r.user_id));

    if (nextUserIds.length === 0) {
      await client.query(`DELETE FROM weekend_duty_roster WHERE duty_date = $1::date`, [dutyDate]);
    } else {
      await client.query(
        `DELETE FROM weekend_duty_roster
         WHERE duty_date = $1::date AND NOT (user_id = ANY($2::int[]))`,
        [dutyDate, nextUserIds]
      );

      for (const entry of cleanedEntries) {
        await client.query(
          `INSERT INTO weekend_duty_roster (
             user_id, duty_date, shift_start, shift_end, notes, duty_group, display_name, assigned_by, created_at, updated_at
           ) VALUES ($1, $2::date, $3::time, $4::time, $5, $6, $7, $8, NOW(), NOW())
           ON CONFLICT (user_id, duty_date) DO UPDATE SET
             shift_start = CASE WHEN $9::boolean THEN EXCLUDED.shift_start ELSE weekend_duty_roster.shift_start END,
             shift_end = CASE WHEN $10::boolean THEN EXCLUDED.shift_end ELSE weekend_duty_roster.shift_end END,
             notes = CASE WHEN $11::boolean THEN EXCLUDED.notes ELSE weekend_duty_roster.notes END,
             duty_group = CASE WHEN $12::boolean THEN EXCLUDED.duty_group ELSE weekend_duty_roster.duty_group END,
             display_name = CASE WHEN $13::boolean THEN EXCLUDED.display_name ELSE weekend_duty_roster.display_name END,
             assigned_by = EXCLUDED.assigned_by,
             updated_at = NOW()`,
          [
            entry.userId,
            dutyDate,
            entry.shiftStart === undefined ? null : entry.shiftStart,
            entry.shiftEnd === undefined ? null : entry.shiftEnd,
            entry.notes === undefined ? null : entry.notes,
            entry.dutyGroup === undefined ? null : entry.dutyGroup,
            entry.displayName === undefined ? null : entry.displayName,
            actorId,
            entry.shiftStart !== undefined,
            entry.shiftEnd !== undefined,
            entry.notes !== undefined,
            entry.dutyGroup !== undefined,
            entry.displayName !== undefined
          ]
        );
        await upsertNamePref(client, entry.userId, entry.displayName, entry.dutyGroup);
      }
    }

    const revisionNo = await bumpNoticeRevision(client, dutyDate.slice(0, 7), actorId, updateNote);
    await client.query('COMMIT');

    const affectedUserIds = Array.from(new Set([...prevUserIds, ...nextUserIds]));
    await syncAttendanceAfterRosterChange(affectedUserIds, dutyDate);

    return res.json({
      success: true,
      message: `${dutyDate} তারিখের শুক্রবারের ডিউটি রস্টার সংরক্ষিত হয়েছে (${cleanedEntries.length} জন)।`,
      dutyDate,
      assignedCount: cleanedEntries.length,
      revisionNo
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      // ignore rollback errors
    }
    console.error('[ATTENDANCE] Error saveWeekendDutyRoster:', err.message);
    return res.status(500).json({ message: 'শুক্রবারের ডিউটি রস্টার সংরক্ষণ করা যায়নি।' });
  } finally {
    client.release();
  }
};

/**
 * PUT /api/attendance/weekend-duty-roster/month
 * Saves an entire month's Friday schedules in a single atomic transaction
 */
const saveMonthlyWeekendDutyRoster = async (req, res) => {
  const client = await pool.connect();
  try {
    await ensureWeekendDutyRosterTable();
    const actorId = req.user?.id || null;
    const targetMonth = String(req.body?.month || '').trim();
    const rawSchedules = req.body?.schedules;
    const updateNote = req.body?.updateNote ? String(req.body.updateNote).trim().slice(0, 300) : null;

    if (!/^\d{4}-\d{2}$/.test(targetMonth)) {
      return res.status(400).json({ message: 'সঠিক মাস (YYYY-MM) প্রদান করুন।' });
    }
    const validFridays = new Set(getFridaysInMonth(targetMonth));
    if (validFridays.size === 0) {
      return res.status(400).json({ message: 'অবৈধ মাস।' });
    }
    if (!Array.isArray(rawSchedules) || rawSchedules.length === 0) {
      return res.status(400).json({ message: 'কমপক্ষে একটি শুক্রবারের শিডিউল প্রদান করুন।' });
    }

    const parsedSchedules = [];
    for (const day of rawSchedules) {
      const dutyDate = String(day?.dutyDate || '').trim();
      if (!validFridays.has(dutyDate)) {
        return res.status(400).json({ message: `${dutyDate} তারিখটি ${targetMonth} মাসের শুক্রবার নয়।` });
      }
      if (!Array.isArray(day?.entries)) {
        return res.status(400).json({ message: `${dutyDate} এর তালিকা সঠিক নয়।` });
      }
      if (day.entries.length > 500) {
        return res.status(400).json({ message: 'একদিনে সর্বোচ্চ ৫০০ জন কর্মী নির্ধারণ করা যাবে।' });
      }
      const cleanedMap = new Map();
      for (const item of day.entries) {
        const uid = parseInt(item?.userId, 10);
        if (!Number.isInteger(uid) || uid <= 0) {
          return res.status(400).json({ message: 'অবৈধ কর্মী আইডি পাওয়া গেছে।' });
        }
        const dutyGroup = normalizeDutyGroup(item?.dutyGroup);
        if (dutyGroup === false) {
          return res.status(400).json({ message: 'অবৈধ ডিউটি গ্রুপ পাওয়া গেছে।' });
        }
        const displayName = normalizeDisplayName(item?.displayName);
        const shiftStart = item?.shiftStart === undefined ? undefined : normalizeTimeInput(item?.shiftStart);
        const shiftEnd = item?.shiftEnd === undefined ? undefined : normalizeTimeInput(item?.shiftEnd);
        if (shiftStart === undefined && item?.shiftStart !== undefined) {
          return res.status(400).json({ message: 'সঠিক শিফট সময় (HH:MM) প্রদান করুন।' });
        }
        if (shiftEnd === undefined && item?.shiftEnd !== undefined) {
          return res.status(400).json({ message: 'সঠিক শিফট সময় (HH:MM) প্রদান করুন।' });
        }
        const notes = item?.notes === undefined
          ? undefined
          : (item?.notes ? String(item.notes).trim().slice(0, 300) : null);
        cleanedMap.set(uid, { userId: uid, dutyGroup, displayName, shiftStart, shiftEnd, notes });
      }
      parsedSchedules.push({ dutyDate, entries: Array.from(cleanedMap.values()) });
    }

    await client.query('BEGIN');
    const affectedByDate = [];

    for (const day of parsedSchedules) {
      const prevRes = await client.query(
        `SELECT user_id FROM weekend_duty_roster WHERE duty_date = $1::date`,
        [day.dutyDate]
      );
      const prevUserIds = prevRes.rows.map((r) => Number(r.user_id));
      const nextUserIds = day.entries.map((e) => e.userId);

      if (nextUserIds.length === 0) {
        await client.query(`DELETE FROM weekend_duty_roster WHERE duty_date = $1::date`, [day.dutyDate]);
      } else {
        await client.query(
          `DELETE FROM weekend_duty_roster
           WHERE duty_date = $1::date AND NOT (user_id = ANY($2::int[]))`,
          [day.dutyDate, nextUserIds]
        );
        for (const entry of day.entries) {
          await client.query(
            `INSERT INTO weekend_duty_roster (
               user_id, duty_date, shift_start, shift_end, notes, duty_group, display_name, assigned_by, created_at, updated_at
             ) VALUES ($1, $2::date, $3::time, $4::time, $5, $6, $7, $8, NOW(), NOW())
             ON CONFLICT (user_id, duty_date) DO UPDATE SET
               shift_start = CASE WHEN $9::boolean THEN EXCLUDED.shift_start ELSE weekend_duty_roster.shift_start END,
               shift_end = CASE WHEN $10::boolean THEN EXCLUDED.shift_end ELSE weekend_duty_roster.shift_end END,
               notes = CASE WHEN $11::boolean THEN EXCLUDED.notes ELSE weekend_duty_roster.notes END,
               duty_group = CASE WHEN $12::boolean THEN EXCLUDED.duty_group ELSE weekend_duty_roster.duty_group END,
               display_name = CASE WHEN $13::boolean THEN EXCLUDED.display_name ELSE weekend_duty_roster.display_name END,
               assigned_by = EXCLUDED.assigned_by,
               updated_at = NOW()`,
            [
              entry.userId,
              day.dutyDate,
              entry.shiftStart === undefined ? null : entry.shiftStart,
              entry.shiftEnd === undefined ? null : entry.shiftEnd,
              entry.notes === undefined ? null : entry.notes,
              entry.dutyGroup === undefined ? null : entry.dutyGroup,
              entry.displayName === undefined ? null : entry.displayName,
              actorId,
              entry.shiftStart !== undefined,
              entry.shiftEnd !== undefined,
              entry.notes !== undefined,
              entry.dutyGroup !== undefined,
              entry.displayName !== undefined
            ]
          );
          await upsertNamePref(client, entry.userId, entry.displayName, entry.dutyGroup);
        }
      }

      affectedByDate.push({
        dutyDate: day.dutyDate,
        userIds: Array.from(new Set([...prevUserIds, ...nextUserIds]))
      });
    }

    const revisionNo = await bumpNoticeRevision(client, targetMonth, actorId, updateNote);
    await client.query('COMMIT');

    for (const item of affectedByDate) {
      await syncAttendanceAfterRosterChange(item.userIds, item.dutyDate);
    }

    return res.json({
      success: true,
      message: `${targetMonth} মাসের ডিউটি রস্টার সংরক্ষিত হয়েছে (সংস্করণ ${revisionNo})।`,
      month: targetMonth,
      updatedFridays: parsedSchedules.length,
      revisionNo
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      // ignore rollback errors
    }
    console.error('[ATTENDANCE] Error saveMonthlyWeekendDutyRoster:', err.message);
    return res.status(500).json({ message: 'মাসিক ডিউটি রস্টার সংরক্ষণ করা যায়নি।' });
  } finally {
    client.release();
  }
};

/**
 * PUT /api/attendance/weekend-duty-roster/notice-meta
 * Updates customizable Bengali notice heading, subtitle, signatories, and revision note for a month
 */
const saveWeekendDutyNoticeMeta = async (req, res) => {
  try {
    await ensureWeekendDutyRosterTable();
    const actorId = req.user?.id || null;
    const targetMonth = String(req.body?.month || '').trim();
    if (!/^\d{4}-\d{2}$/.test(targetMonth)) {
      return res.status(400).json({ message: 'সঠিক মাস (YYYY-MM) প্রদান করুন।' });
    }
    const title = String(req.body?.title || '').trim().slice(0, 140) || DEFAULT_NOTICE_TITLE;
    const subtitle = String(req.body?.subtitle || '').trim().slice(0, 400) || DEFAULT_NOTICE_SUBTITLE;
    const signatories = parseSignatories(req.body?.signatories);
    const lastUpdatedNote = req.body?.lastUpdatedNote
      ? String(req.body.lastUpdatedNote).trim().slice(0, 300)
      : null;

    const r = await pool.query(
      `INSERT INTO weekend_duty_notice_meta (
         month, title, subtitle, signatories, revision_no, last_updated_note, updated_by, updated_at
       ) VALUES ($1, $2, $3, $4::jsonb, 1, $5, $6, NOW())
       ON CONFLICT (month) DO UPDATE SET
         title = EXCLUDED.title,
         subtitle = EXCLUDED.subtitle,
         signatories = EXCLUDED.signatories,
         last_updated_note = EXCLUDED.last_updated_note,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()
       RETURNING month, title, subtitle, signatories, revision_no, last_updated_note, updated_at`,
      [targetMonth, title, subtitle, JSON.stringify(signatories), lastUpdatedNote, actorId]
    );
    const row = r.rows[0];
    return res.json({
      success: true,
      message: 'নোটিশের তথ্য সংরক্ষিত হয়েছে।',
      noticeMeta: {
        month: row.month,
        title: row.title,
        subtitle: row.subtitle,
        signatories: parseSignatories(row.signatories),
        revisionNo: Number(row.revision_no || 1),
        lastUpdatedNote: row.last_updated_note || '',
        updatedAt: row.updated_at
      }
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error saveWeekendDutyNoticeMeta:', err.message);
    return res.status(500).json({ message: 'নোটিশের তথ্য সংরক্ষণ করা যায়নি।' });
  }
};

/**
 * GET /api/attendance/weekend-duty-roster/history
 * Returns summary list of all months with saved Friday duty rosters
 */
const getWeekendDutyRosterHistory = async (req, res) => {
  try {
    await Promise.all([ensureWeekendDutyRosterTable(), ensureEmployeeExemptionColumns(pool)]);
    const today = getDhakaTodayStr();

    const histRes = await pool.query(
      `SELECT
         TO_CHAR(wdr.duty_date, 'YYYY-MM') AS month,
         COUNT(DISTINCT wdr.duty_date)::int AS fridays_count,
         COUNT(*)::int AS total_assignments,
         COUNT(DISTINCT wdr.user_id)::int AS unique_employees,
         COUNT(*) FILTER (WHERE s.status IN ('Weekend Duty', 'Overtime', 'Present', 'Late', 'Half-Day'))::int AS worked_count,
         COUNT(*) FILTER (WHERE wdr.duty_date <= $1::date AND (s.status IS NULL OR s.status = 'Absent'))::int AS missed_count,
         MAX(wdr.updated_at) AS last_roster_update,
         m.revision_no,
         m.last_updated_note,
         m.updated_at AS meta_updated_at,
         u_by.full_name AS updated_by_name
       FROM weekend_duty_roster wdr
       JOIN users u ON u.id = wdr.user_id AND COALESCE(u.exclude_from_attendance, FALSE) = FALSE
       LEFT JOIN attendance_daily_summary s
         ON s.user_id = wdr.user_id AND s.attendance_date = wdr.duty_date
       LEFT JOIN weekend_duty_notice_meta m
         ON m.month = TO_CHAR(wdr.duty_date, 'YYYY-MM')
       LEFT JOIN users u_by ON u_by.id = m.updated_by
       GROUP BY TO_CHAR(wdr.duty_date, 'YYYY-MM'), m.revision_no, m.last_updated_note, m.updated_at, u_by.full_name
       ORDER BY month DESC
       LIMIT 36`,
      [today]
    );

    return res.json({
      success: true,
      history: histRes.rows.map((r) => ({
        month: r.month,
        fridaysCount: r.fridays_count,
        totalAssignments: r.total_assignments,
        uniqueEmployees: r.unique_employees,
        workedCount: r.worked_count,
        missedCount: r.missed_count,
        revisionNo: Number(r.revision_no || 1),
        lastUpdatedNote: r.last_updated_note || '',
        updatedAt: r.meta_updated_at || r.last_roster_update || null,
        updatedByName: r.updated_by_name || null
      }))
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error getWeekendDutyRosterHistory:', err.message);
    return res.status(500).json({ message: 'ইতিহাস লোড করতে সমস্যা হয়েছে।' });
  }
};

/**
 * POST /api/attendance/weekend-duty-roster/copy
 * Copies active employee roster entries from one Friday to another Friday
 */
const copyWeekendDutyRoster = async (req, res) => {
  const client = await pool.connect();
  try {
    await ensureWeekendDutyRosterTable();
    const actorId = req.user?.id || null;
    const sourceDate = String(req.body?.sourceDate || '').trim();
    const targetDate = String(req.body?.targetDate || '').trim();

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(sourceDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(targetDate) ||
      !parseIsoDateUtc(sourceDate) ||
      !parseIsoDateUtc(targetDate)
    ) {
      return res.status(400).json({ message: 'সঠিক তারিখ প্রদান করুন।' });
    }
    if (sourceDate === targetDate) {
      return res.status(400).json({ message: 'একই তারিখে কপি করা যাবে না।' });
    }
    if (getDhakaDayOfWeek(sourceDate) !== 5 || getDhakaDayOfWeek(targetDate) !== 5) {
      return res.status(400).json({ message: 'উৎস এবং লক্ষ্য উভয় তারিখই শুক্রবার হতে হবে।' });
    }

    await client.query('BEGIN');

    const sourceRowsRes = await client.query(
      `SELECT wdr.user_id, wdr.shift_start, wdr.shift_end, wdr.notes, wdr.duty_group, wdr.display_name
       FROM weekend_duty_roster wdr
       JOIN users u ON u.id = wdr.user_id AND u.status ILIKE 'active' AND COALESCE(u.exclude_from_attendance, FALSE) = FALSE
       WHERE wdr.duty_date = $1::date
       ORDER BY wdr.id ASC`,
      [sourceDate]
    );

    if (sourceRowsRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: `${sourceDate} তারিখে কোনো ডিউটি রস্টার পাওয়া যায়নি।` });
    }

    const prevTargetRes = await client.query(
      `SELECT user_id FROM weekend_duty_roster WHERE duty_date = $1::date`,
      [targetDate]
    );
    const prevTargetIds = prevTargetRes.rows.map((r) => Number(r.user_id));

    await client.query(`DELETE FROM weekend_duty_roster WHERE duty_date = $1::date`, [targetDate]);

    const copiedUserIds = [];
    for (const row of sourceRowsRes.rows) {
      copiedUserIds.push(Number(row.user_id));
      await client.query(
        `INSERT INTO weekend_duty_roster (
           user_id, duty_date, shift_start, shift_end, notes, duty_group, display_name, assigned_by, created_at, updated_at
         ) VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, NOW(), NOW())
         ON CONFLICT (user_id, duty_date) DO UPDATE SET
           shift_start = EXCLUDED.shift_start,
           shift_end = EXCLUDED.shift_end,
           notes = EXCLUDED.notes,
           duty_group = EXCLUDED.duty_group,
           display_name = EXCLUDED.display_name,
           assigned_by = EXCLUDED.assigned_by,
           updated_at = NOW()`,
        [row.user_id, targetDate, row.shift_start, row.shift_end, row.notes, row.duty_group, row.display_name, actorId]
      );
    }

    const revisionNo = await bumpNoticeRevision(client, targetDate.slice(0, 7), actorId, null);
    await client.query('COMMIT');

    const affectedIds = Array.from(new Set([...prevTargetIds, ...copiedUserIds]));
    await syncAttendanceAfterRosterChange(affectedIds, targetDate);

    return res.json({
      success: true,
      message: `${sourceDate} থেকে ${copiedUserIds.length} জনের রস্টার ${targetDate} তারিখে কপি করা হয়েছে।`,
      copiedCount: copiedUserIds.length,
      revisionNo
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      // ignore rollback errors
    }
    console.error('[ATTENDANCE] Error copyWeekendDutyRoster:', err.message);
    return res.status(500).json({ message: 'রস্টার কপি করতে সমস্যা হয়েছে।' });
  } finally {
    client.release();
  }
};

/**
 * Get logged-in employee's past working days with missing out-punch (last 30 days).
 * Excludes today's ongoing shift, full-day approved leaves, holidays, weekends, and unrostered Fridays.
 */
const getMyMissingOut = async (req, res) => {
  try {
    await Promise.all([
      ensureLateApprovalColumns(),
      ensureWeekendDutyRosterTable(),
      ensureMissingOutRequestsTable()
    ]);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const dhakaToday = getDhakaTodayStr();
    const settings = await getAttendanceSettings();
    const weekendDays = Array.isArray(settings.weekendDays) ? settings.weekendDays : [5];

    const result = await pool.query(
      `SELECT
        s.id AS summary_id,
        TO_CHAR(s.attendance_date, 'YYYY-MM-DD') AS attendance_date,
        s.first_in,
        s.status,
        s.notes,
        u.office_start_time,
        u.office_end_time,
        u.is_night_shift,
        (wdr.id IS NOT NULL) AS is_rostered,
        wdr.shift_start AS roster_shift_start,
        wdr.shift_end AS roster_shift_end,
        lr.half_day_period AS leave_half_day_period,
        mor.id AS request_id,
        mor.requested_out_time,
        mor.reason AS request_reason,
        mor.status AS request_status,
        mor.review_remark,
        mor.reviewed_at,
        ru.full_name AS reviewed_by_name
       FROM attendance_daily_summary s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN weekend_duty_roster wdr
         ON wdr.user_id = s.user_id AND wdr.duty_date = s.attendance_date
       LEFT JOIN leave_requests lr
         ON lr.id = s.leave_request_id
       LEFT JOIN missing_out_requests mor
         ON mor.summary_id = s.id
       LEFT JOIN users ru
         ON ru.id = mor.reviewed_by
       WHERE s.user_id = $1
         AND s.attendance_date < $2::date
         AND s.attendance_date >= ($2::date - INTERVAL '30 days')
         AND s.first_in IS NOT NULL
         AND s.last_out IS NULL
         AND s.status = ANY($3::text[])
         AND NOT (lr.id IS NOT NULL AND lr.half_day_period IS NULL)
       ORDER BY s.attendance_date DESC
       LIMIT 30`,
      [userId, dhakaToday, MISSING_OUT_ELIGIBLE_STATUSES]
    );

    const items = result.rows
      .filter((row) => {
        const dow = getDhakaDayOfWeek(row.attendance_date);
        const isWeeklyOff = weekendDays.includes(dow);
        if (isWeeklyOff && !row.is_rostered) return false;
        return true;
      })
      .map((row) => ({
        summary_id: row.summary_id,
        attendance_date: row.attendance_date,
        first_in: row.first_in,
        status: row.status,
        is_rostered: Boolean(row.is_rostered),
        is_night_shift: Boolean(row.is_night_shift),
        shift_start: row.roster_shift_start || row.office_start_time || settings.officeStartTime,
        shift_end: row.roster_shift_end || row.office_end_time || settings.officeEndTime,
        leave_half_day_period: row.leave_half_day_period || null,
        request_id: row.request_id || null,
        requested_out_time: row.requested_out_time || null,
        request_reason: row.request_reason || null,
        request_status: row.request_status || null,
        review_remark: row.review_remark || null,
        reviewed_at: row.reviewed_at || null,
        reviewed_by_name: row.reviewed_by_name || null
      }));

    const unsubmittedCount = items.filter((i) => !i.request_status || i.request_status === 'Rejected').length;
    const pendingCount = items.filter((i) => i.request_status === 'Pending').length;

    return res.json({
      success: true,
      today: dhakaToday,
      items,
      unsubmittedCount,
      pendingCount
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error getMyMissingOut:', err.message);
    return res.status(500).json({ message: 'Failed to load missing out-punch records' });
  }
};

/**
 * Submit (or resubmit after rejection) a missing out-punch correction request for own record.
 */
const submitMissingOutRequest = async (req, res) => {
  try {
    await Promise.all([
      ensureWeekendDutyRosterTable(),
      ensureMissingOutRequestsTable()
    ]);
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const summaryId = parseInt(req.params.summaryId, 10);
    if (!Number.isInteger(summaryId) || summaryId <= 0) {
      return res.status(400).json({ message: 'Invalid attendance record ID' });
    }

    const outTime = String(req.body?.outTime || '').trim();
    const reason = String(req.body?.reason || '').trim();
    const nextDay = Boolean(req.body?.nextDay);

    if (!TIME_HHMM_RE.test(outTime)) {
      return res.status(400).json({ message: 'সঠিক আউট-টাইম (HH:MM) নির্বাচন করুন।' });
    }
    if (reason.length < 3 || reason.length > 500) {
      return res.status(400).json({ message: 'কারণ ৩ থেকে ৫০০ অক্ষরের মধ্যে লিখুন।' });
    }

    const dhakaToday = getDhakaTodayStr();
    const settings = await getAttendanceSettings();
    const weekendDays = Array.isArray(settings.weekendDays) ? settings.weekendDays : [5];

    const checkRes = await pool.query(
      `SELECT
        s.id AS summary_id,
        s.user_id,
        TO_CHAR(s.attendance_date, 'YYYY-MM-DD') AS attendance_date,
        s.first_in,
        s.last_out,
        s.status,
        u.is_night_shift,
        (wdr.id IS NOT NULL) AS is_rostered,
        lr.id AS leave_request_id,
        lr.half_day_period AS leave_half_day_period,
        mor.id AS existing_req_id,
        mor.status AS existing_req_status
       FROM attendance_daily_summary s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN weekend_duty_roster wdr
         ON wdr.user_id = s.user_id AND wdr.duty_date = s.attendance_date
       LEFT JOIN leave_requests lr
         ON lr.id = s.leave_request_id
       LEFT JOIN missing_out_requests mor
         ON mor.summary_id = s.id
       WHERE s.id = $1 AND s.user_id = $2`,
      [summaryId, userId]
    );

    if (checkRes.rows.length === 0) {
      return res.status(404).json({ message: 'রেকর্ডটি পাওয়া যায়নি।' });
    }
    const rec = checkRes.rows[0];
    if (rec.existing_req_status === 'Approved') {
      return res.status(409).json({ message: 'এই অনুরোধটি ইতিমধ্যে অনুমোদিত হয়েছে।' });
    }
    if (rec.attendance_date >= dhakaToday) {
      return res.status(400).json({ message: 'আজকের বা ভবিষ্যৎ দিনের জন্য আবেদন করা যাবে না।' });
    }
    if (!rec.first_in || rec.last_out) {
      return res.status(400).json({ message: 'এই দিনে আউট-পাঞ্চ মিসিং নেই।' });
    }
    if (!MISSING_OUT_ELIGIBLE_STATUSES.includes(rec.status)) {
      return res.status(400).json({ message: 'এই স্ট্যাটাসের দিনে আউট-পাঞ্চ সংশোধনের আবেদন প্রযোজ্য নয়।' });
    }
    if (rec.leave_request_id && !rec.leave_half_day_period) {
      return res.status(400).json({ message: 'পূর্ণ ছুটির দিনে আউট-পাঞ্চ আবেদন প্রযোজ্য নয়।' });
    }
    const dow = getDhakaDayOfWeek(rec.attendance_date);
    if (weekendDays.includes(dow) && !rec.is_rostered) {
      return res.status(400).json({ message: 'সাপ্তাহিক ছুটির দিনে আউট-পাঞ্চ আবেদন প্রযোজ্য নয়।' });
    }

    const firstInMs = new Date(rec.first_in).getTime();
    let targetOut = buildDhakaDateTime(rec.attendance_date, outTime, nextDay ? 1 : 0);
    if (!targetOut) {
      return res.status(400).json({ message: 'আউট-টাইম সঠিকভাবে তৈরি করা যায়নি।' });
    }
    if (!nextDay && rec.is_night_shift && targetOut.date.getTime() <= firstInMs) {
      targetOut = buildDhakaDateTime(rec.attendance_date, outTime, 1);
    }
    const diffMinutes = Math.floor((targetOut.date.getTime() - firstInMs) / 60000);
    if (diffMinutes <= 0) {
      return res.status(400).json({ message: 'আউট-টাইম অবশ্যই ইন-টাইমের পরের সময় হতে হবে।' });
    }
    if (diffMinutes > MAX_MISSING_OUT_SHIFT_MINUTES) {
      return res.status(400).json({ message: 'ইন ও আউট-টাইমের ব্যবধান সর্বোচ্চ ২০ ঘণ্টার মধ্যে হতে হবে।' });
    }

    const upsertRes = await pool.query(
      `INSERT INTO missing_out_requests (
        summary_id, user_id, attendance_date, requested_out_time, reason, status,
        reviewed_by, reviewed_at, review_remark, updated_at
      ) VALUES ($1, $2, $3::date, $4::timestamptz, $5, 'Pending', NULL, NULL, NULL, NOW())
      ON CONFLICT (summary_id) DO UPDATE SET
        requested_out_time = EXCLUDED.requested_out_time,
        reason = EXCLUDED.reason,
        status = 'Pending',
        reviewed_by = NULL,
        reviewed_at = NULL,
        review_remark = NULL,
        updated_at = NOW()
      WHERE missing_out_requests.status <> 'Approved'
      RETURNING id, summary_id, TO_CHAR(attendance_date, 'YYYY-MM-DD') AS attendance_date,
                requested_out_time, reason, status`,
      [summaryId, userId, rec.attendance_date, targetOut.iso, reason]
    );

    if (upsertRes.rows.length === 0) {
      return res.status(409).json({ message: 'এই অনুরোধটি ইতিমধ্যে অনুমোদিত হয়েছে।' });
    }

    return res.json({
      success: true,
      message: 'আউট-পাঞ্চ সংশোধনের অনুরোধ সফলভাবে জমা হয়েছে।',
      request: upsertRes.rows[0]
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error submitMissingOutRequest:', err.message);
    return res.status(500).json({ message: 'অনুরোধ জমা দিতে সমস্যা হয়েছে।' });
  }
};

/**
 * HR / Approver queue: list missing out-punch correction requests.
 */
const getMissingOutRequests = async (req, res) => {
  try {
    await Promise.all([
      ensureWeekendDutyRosterTable(),
      ensureMissingOutRequestsTable()
    ]);
    const actorId = req.user?.id;
    if (!actorId) return res.status(403).json({ message: 'Unauthorized' });

    const isGlobal = hasGlobalLeaveManage(req.user);
    if (!isGlobal) {
      const appRes = await pool.query(
        "SELECT 1 FROM users WHERE (leave_approver_id = $1 OR final_leave_approver_id = $1) AND LOWER(COALESCE(status, 'active')) = 'active' LIMIT 1",
        [actorId]
      );
      if (appRes.rows.length === 0) {
        return res.status(403).json({ message: 'Unauthorized' });
      }
    }

    const statusFilter = String(req.query.status || 'Pending').trim();
    const allowedFilters = new Set(['Pending', 'Approved', 'Rejected', 'All']);
    const normalizedFilter = allowedFilters.has(statusFilter) ? statusFilter : 'Pending';

    const params = [];
    const conditions = ['1=1'];
    if (!isGlobal) {
      params.push(actorId);
      conditions.push(`(u.leave_approver_id = $${params.length} OR u.final_leave_approver_id = $${params.length})`);
    }
    if (normalizedFilter !== 'All') {
      params.push(normalizedFilter);
      conditions.push(`mor.status = $${params.length}`);
    }

    const result = await pool.query(
      `SELECT
        mor.id,
        mor.summary_id,
        mor.user_id,
        TO_CHAR(mor.attendance_date, 'YYYY-MM-DD') AS attendance_date,
        mor.requested_out_time,
        mor.reason,
        mor.status,
        mor.review_remark,
        mor.reviewed_at,
        mor.created_at,
        s.first_in,
        s.last_out,
        s.work_minutes,
        s.status AS attendance_status,
        u.employee_id,
        u.full_name,
        u.department,
        u.designation,
        u.office_start_time,
        u.office_end_time,
        u.is_night_shift,
        wdr.shift_start AS roster_shift_start,
        wdr.shift_end AS roster_shift_end,
        lr.half_day_period AS leave_half_day_period,
        ru.full_name AS reviewed_by_name
       FROM missing_out_requests mor
       JOIN attendance_daily_summary s ON s.id = mor.summary_id
       JOIN users u ON u.id = mor.user_id
       LEFT JOIN weekend_duty_roster wdr
         ON wdr.user_id = mor.user_id AND wdr.duty_date = mor.attendance_date
       LEFT JOIN leave_requests lr
         ON lr.id = s.leave_request_id
       LEFT JOIN users ru
         ON ru.id = mor.reviewed_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY
         CASE WHEN mor.status = 'Pending' THEN 0 ELSE 1 END,
         mor.attendance_date DESC,
         mor.created_at DESC
       LIMIT 200`,
      params
    );

    const pendingCountRes = await pool.query(
      isGlobal
        ? `SELECT COUNT(*)::int AS cnt FROM missing_out_requests WHERE status = 'Pending'`
        : `SELECT COUNT(*)::int AS cnt
           FROM missing_out_requests mor
           JOIN users u ON u.id = mor.user_id
           WHERE mor.status = 'Pending'
             AND (u.leave_approver_id = $1 OR u.final_leave_approver_id = $1)`,
      isGlobal ? [] : [actorId]
    );

    return res.json({
      success: true,
      items: result.rows,
      pendingCount: pendingCountRes.rows[0]?.cnt || 0
    });
  } catch (err) {
    console.error('[ATTENDANCE] Error getMissingOutRequests:', err.message);
    return res.status(500).json({ message: 'Failed to load missing out-punch requests' });
  }
};

/**
 * HR / Approver action: approve or reject a missing out-punch request atomically inside a transaction.
 */
const reviewMissingOutRequest = async (req, res) => {
  const client = await pool.connect();
  try {
    await Promise.all([
      ensureWeekendDutyRosterTable(),
      ensureMissingOutRequestsTable()
    ]);

    const actorId = req.user?.id;
    if (!actorId) return res.status(403).json({ message: 'Unauthorized' });

    const requestId = parseInt(req.params.id, 10);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ message: 'Invalid request ID' });
    }

    const action = String(req.body?.action || '').trim().toLowerCase();
    if (action !== 'approve' && action !== 'reject') {
      return res.status(400).json({ message: 'Action must be approve or reject' });
    }

    const remark = String(req.body?.remark || '').trim();
    if (remark.length > 500) {
      return res.status(400).json({ message: 'রিমার্ক সর্বোচ্চ ৫০০ অক্ষরের হতে হবে।' });
    }
    if (action === 'reject' && remark.length < 3) {
      return res.status(400).json({ message: 'বাতিল করার কারণ (কমপক্ষে ৩ অক্ষর) লেখা বাধ্যতামূলক।' });
    }

    const approvedOutTime = req.body?.approvedOutTime ? String(req.body.approvedOutTime).trim() : '';
    const nextDay = Boolean(req.body?.nextDay);
    if (approvedOutTime && !TIME_HHMM_RE.test(approvedOutTime)) {
      return res.status(400).json({ message: 'সঠিক আউট-টাইম (HH:MM) দিন।' });
    }

    await client.query('BEGIN');

    const recRes = await client.query(
      `SELECT
        mor.id,
        mor.summary_id,
        mor.user_id,
        TO_CHAR(mor.attendance_date, 'YYYY-MM-DD') AS attendance_date,
        mor.requested_out_time,
        mor.status AS req_status,
        s.first_in,
        s.last_out,
        s.notes,
        u.office_start_time,
        u.office_end_time,
        u.is_night_shift,
        u.leave_approver_id,
        u.final_leave_approver_id,
        wdr.shift_start AS roster_shift_start,
        wdr.shift_end AS roster_shift_end,
        lr.half_day_period AS leave_half_day_period
       FROM missing_out_requests mor
       JOIN attendance_daily_summary s ON s.id = mor.summary_id
       JOIN users u ON u.id = mor.user_id
       LEFT JOIN weekend_duty_roster wdr
         ON wdr.user_id = mor.user_id AND wdr.duty_date = mor.attendance_date
       LEFT JOIN leave_requests lr
         ON lr.id = s.leave_request_id
       WHERE mor.id = $1
       FOR UPDATE OF mor, s`,
      [requestId]
    );

    if (recRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'অনুরোধটি পাওয়া যায়নি।' });
    }

    const rec = recRes.rows[0];
    if (Number(rec.user_id) === Number(actorId)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'নিজের আউট-পাঞ্চ অনুরোধ নিজে অনুমোদন/বাতিল করা যাবে না।' });
    }

    const isGlobal = hasGlobalLeaveManage(req.user);
    const isApprover =
      Number(rec.leave_approver_id) === Number(actorId) ||
      Number(rec.final_leave_approver_id) === Number(actorId);
    if (!isGlobal && !isApprover) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Unauthorized' });
    }

    if (rec.req_status !== 'Pending') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'এই অনুরোধটি ইতিমধ্যে রিভিউ করা হয়েছে।' });
    }

    if (action === 'reject') {
      await client.query(
        `UPDATE missing_out_requests
         SET status = 'Rejected',
             reviewed_by = $2,
             reviewed_at = NOW(),
             review_remark = $3,
             updated_at = NOW()
         WHERE id = $1`,
        [requestId, actorId, remark]
      );
      await client.query('COMMIT');
      return res.json({ success: true, message: 'আউট-পাঞ্চ অনুরোধটি বাতিল করা হয়েছে।' });
    }

    // Approve branch: validate final out-time and update daily summary atomically
    if (!rec.first_in) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'ইন-টাইম ছাড়া আউট-পাঞ্চ অনুমোদন করা যাবে না।' });
    }
    if (rec.last_out) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'এই দিনে ইতিমধ্যে আউট-পাঞ্চ পাওয়া গেছে।' });
    }
    const firstInDate = new Date(rec.first_in);
    let finalOutDate = new Date(rec.requested_out_time);
    let finalOutIso = finalOutDate.toISOString();

    if (approvedOutTime) {
      let built = buildDhakaDateTime(rec.attendance_date, approvedOutTime, nextDay ? 1 : 0);
      if (!built) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'আউট-টাইম সঠিকভাবে তৈরি করা যায়নি।' });
      }
      if (!nextDay && rec.is_night_shift && built.date.getTime() <= firstInDate.getTime()) {
        built = buildDhakaDateTime(rec.attendance_date, approvedOutTime, 1);
      }
      finalOutDate = built.date;
      finalOutIso = built.iso;
    }

    const workMinutes = Math.floor((finalOutDate.getTime() - firstInDate.getTime()) / 60000);
    if (workMinutes <= 0 || workMinutes > MAX_MISSING_OUT_SHIFT_MINUTES) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'আউট-টাইম অবশ্যই ইন-টাইমের পরের ও ২০ ঘণ্টার মধ্যে হতে হবে।' });
    }

    const settings = await getAttendanceSettings();
    const earlyExitMinutes = computeEarlyExitForOut({
      lastOutDate: finalOutDate,
      dateStr: rec.attendance_date,
      shiftStartStr: rec.roster_shift_start || rec.office_start_time || settings.officeStartTime,
      shiftEndStr: rec.roster_shift_end || rec.office_end_time || settings.officeEndTime,
      isNightShift: Boolean(rec.is_night_shift),
      halfDayPeriod: rec.leave_half_day_period
    });

    const cleanedNote = String(rec.notes || '')
      .replace(/আউট পাঞ্চ অনুপস্থিত \(Missing Out\)/g, '')
      .trim();
    const finalNote = [cleanedNote, remark ? `Missing Out অনুমোদিত: ${remark}` : 'Missing Out অনুমোদিত']
      .filter(Boolean)
      .join(' | ');

    await client.query(
      `UPDATE attendance_daily_summary
       SET last_out = $2::timestamptz,
           work_minutes = $3,
           early_exit_minutes = $4,
           total_punches = GREATEST(COALESCE(total_punches, 0), 2),
           is_manually_adjusted = TRUE,
           adjusted_by = $5,
           notes = $6,
           updated_at = NOW()
       WHERE id = $1`,
      [rec.summary_id, finalOutIso, workMinutes, earlyExitMinutes, actorId, finalNote]
    );

    await client.query(
      `UPDATE missing_out_requests
       SET status = 'Approved',
           requested_out_time = $2::timestamptz,
           reviewed_by = $3,
           reviewed_at = NOW(),
           review_remark = $4,
           updated_at = NOW()
       WHERE id = $1`,
      [requestId, finalOutIso, actorId, remark || 'অনুমোদিত']
    );

    await client.query('COMMIT');
    return res.json({
      success: true,
      message: 'আউট-পাঞ্চ সংশোধন অনুমোদিত হয়েছে এবং কর্মঘণ্টা আপডেট হয়েছে।'
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      // ignore rollback errors
    }
    console.error('[ATTENDANCE] Error reviewMissingOutRequest:', err.message);
    return res.status(500).json({ message: 'রিভিউ সংরক্ষণ করতে সমস্যা হয়েছে।' });
  } finally {
    client.release();
  }
};

module.exports = {
  getDailySummary,
  getMonthlyMatrix,
  getMyAttendance,
  submitLateReason,
  getMyMissingOut,
  submitMissingOutRequest,
  getMissingOutRequests,
  reviewMissingOutRequest,
  getRawLogs,
  remoteDoorUnlock,
  getDevices,
  addDevice,
  getPendingDevices,
  approvePendingDevice,
  dismissPendingDevice,
  updateDeviceConfig,
  deleteDevice,
  sendDeviceCommand,
  adjustAttendance,
  getLateApprovals,
  approveLateArrival,
  getWeekendDutyRoster,
  getWeekendDutyRosterHistory,
  saveWeekendDutyRoster,
  saveMonthlyWeekendDutyRoster,
  saveWeekendDutyNoticeMeta,
  copyWeekendDutyRoster
};
