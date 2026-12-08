// controllers/attendanceController.js
// Admin & Employee Attendance Reporting and Management

const pool = require('../utilities/db');
const { isSuperAdmin } = require('../utilities/permissionRegistry');
const { 
  ensureLateApprovalColumns,
  getAttendanceSettings, 
  recalculateDailyAttendance,
  getDhakaTodayStr,
  getDhakaDayOfWeek,
  getShiftMinutes,
  isFullWeekendDuty
} = require('../utilities/attendanceCalculator');

/**
 * Get Daily Attendance Summary for all employees on a specific date
 */
const getDailySummary = async (req, res) => {
  try {
    await ensureLateApprovalColumns();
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
          WHEN TRIM(LOWER(COALESCE(u.weekly_off, 'Friday'))) = TRIM(LOWER(TO_CHAR($1::date, 'FMDay'))) 
            OR EXTRACT(DOW FROM $1::date) = ANY(ARRAY[5]) THEN 'Weekend'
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
      LEFT JOIN attendance_daily_summary s 
        ON u.id = s.user_id AND s.attendance_date = $1::date
      LEFT JOIN leave_requests lr 
        ON (s.leave_request_id = lr.id OR (s.id IS NULL AND lr.user_id = u.id AND lr.status = 'Approved' AND $1::date BETWEEN lr.start_date AND lr.end_date))
      LEFT JOIN leave_types lt
        ON lr.leave_type_id = lt.id
      LEFT JOIN users u_adj
        ON s.adjusted_by = u_adj.id
      LEFT JOIN users u_late
        ON s.late_approved_by = u_late.id
      WHERE u.status ILIKE 'active'
    `;
    const params = [targetDate];

    if (department) {
      params.push(department);
      query += ` AND u.department = $${params.length}`;
    }

    if (workLocation) {
      params.push(workLocation);
      query += ` AND u.work_location ILIKE $${params.length}`;
    }

    if (status) {
      params.push(status);
      query += ` AND (
        CASE 
          WHEN s.status IS NOT NULL THEN s.status
          WHEN lr.id IS NOT NULL THEN 'Leave'
          WHEN TRIM(LOWER(COALESCE(u.weekly_off, 'Friday'))) = TRIM(LOWER(TO_CHAR($1::date, 'FMDay'))) 
            OR EXTRACT(DOW FROM $1::date) = ANY(ARRAY[5]) THEN 'Weekend'
          ELSE 'Absent'
        END = $${params.length}
      )`;
    }

    if (search) {
      params.push(`%${search.trim()}%`);
      query += ` AND (u.full_name ILIKE $${params.length} OR u.employee_id ILIKE $${params.length})`;
    }

    query += ` ORDER BY u.department ASC, u.full_name ASC`;

    const result = await pool.query(query, params);

    // Summary statistics for the date
    const stats = {
      totalEmployees: result.rows.length,
      present: result.rows.filter(r => r.status === 'Present').length,
      late: result.rows.filter(r => r.status === 'Late').length,
      halfDay: result.rows.filter(r => r.status === 'Half-Day').length,
      leave: result.rows.filter(r => r.status === 'Leave').length,
      weekendDuty: result.rows.filter(r => r.status === 'Weekend Duty' || r.status === 'Overtime').length,
      weekend: result.rows.filter(r => r.status === 'Weekend').length,
      absent: result.rows.filter(r => r.status === 'Absent').length
    };

    return res.json({
      success: true,
      date: targetDate,
      stats,
      data: result.rows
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

    if (!serial_number || !String(serial_number).trim()) {
      return res.status(400).json({ message: 'Device serial number is required' });
    }

    const sn = String(serial_number).trim();
    const devName = device_name ? String(device_name).trim() : 'SenseFace Terminal';
    const devModel = model ? String(model).trim() : 'SenseFace 3A';
    const devLoc = location ? String(location).trim() : 'Main Office Entrance';
    const devPurpose = purpose === 'Access Only' ? 'Access Only' : 'Access & Attendance';
    const trackAttendance = devPurpose !== 'Access Only';
    const ip = ip_address ? String(ip_address).trim() : null;

    const result = await pool.query(
      `INSERT INTO biometric_devices (
        serial_number, device_name, model, location, purpose, track_attendance, ip_address, status, last_heartbeat, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'offline', NOW(), NOW(), NOW())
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

    // Intelligent Status Resolution:
    // If times are provided, calculate whether employee is Late, Half-Day, Weekend Duty, or Present
    let resolvedStatus = status;

    const dayOfWeek = getDhakaDayOfWeek(date);
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const currentDayName = dayNames[dayOfWeek];
    const isCompanyWeekend = settings.weekendDays.includes(dayOfWeek);
    const userWeeklyOff = (userRow.weekly_off || 'Friday').trim();
    const isOffDay = isCompanyWeekend || (userWeeklyOff.toLowerCase() === currentDayName.toLowerCase());

    if (firstInTs) {
      if (isOffDay) {
        if (status === 'Weekend Duty' || status === 'Weekend') {
          // Admin explicitly picked the off-day status; honor it.
          resolvedStatus = status;
        } else {
          // Otherwise derive it: Weekend Duty needs a full shift, else Weekend.
          const shiftM = getShiftMinutes(
            startTimeStr,
            userRow.office_end_time ? String(userRow.office_end_time) : settings.officeEndTime
          );
          resolvedStatus = isFullWeekendDuty(workMinutes, shiftM, graceMin) ? 'Weekend Duty' : 'Weekend';
        }
      } else if (!status || status === 'Present' || status === 'Late' || status === 'Half-Day' || status === 'Absent' || status === 'Leave' || status === 'Weekend') {
        const [startH, startM] = startTimeStr.split(':').map(Number);
        const expectedStartTs = `${date}T${String(startH).padStart(2, '0')}:${String(startM || 0).padStart(2, '0')}:00+06:00`;
        const diffMs = new Date(firstInTs).getTime() - new Date(expectedStartTs).getTime();
        const diffMin = Math.floor(diffMs / (1000 * 60));
        
        if (diffMin > graceMin) {
          lateMinutes = diffMin;
          resolvedStatus = 'Late';
        } else {
          resolvedStatus = 'Present';
        }
      }
    } else {
      // If no times provided and no status provided, fallback to Absent or Weekend
      if (!resolvedStatus) {
        resolvedStatus = isOffDay ? 'Weekend' : 'Absent';
      }
    }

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
        $8, 
        TRUE, 
        $9, 
        NOW()
      )
      ON CONFLICT (user_id, attendance_date) DO UPDATE SET
        first_in = EXCLUDED.first_in,
        last_out = EXCLUDED.last_out,
        total_punches = CASE WHEN EXCLUDED.total_punches > 0 THEN EXCLUDED.total_punches ELSE attendance_daily_summary.total_punches END,
        work_minutes = EXCLUDED.work_minutes,
        late_minutes = EXCLUDED.late_minutes,
        status = EXCLUDED.status,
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
    await ensureLateApprovalColumns();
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
        u.profile_pic
      FROM users u
      WHERE u.status ILIKE 'active'
    `;
    const params = [];
    if (department) {
      params.push(department);
      userQuery += ` AND u.department = $${params.length}`;
    }
    if (workLocation) {
      params.push(workLocation);
      userQuery += ` AND u.work_location ILIKE $${params.length}`;
    }
    if (search) {
      params.push(`%${search.trim()}%`);
      userQuery += ` AND (u.full_name ILIKE $${params.length} OR u.employee_id ILIKE $${params.length})`;
    }
    userQuery += ` ORDER BY u.department ASC, u.full_name ASC`;
    const usersRes = await pool.query(userQuery, params);
    const users = usersRes.rows;

    if (users.length === 0) {
      return res.json({
        success: true,
        month: targetMonth,
        daysInMonth: 0,
        employees: [],
        attendance: {}
      });
    }

    const userIds = users.map(u => u.user_id);

    // 2. Fetch daily summary records for that month
    const summaryRes = await pool.query(
      `SELECT 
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
        s.late_approval_status,
        s.late_approval_remark,
        u_late.full_name AS late_approved_by_name,
        lt.name AS leave_type
       FROM attendance_daily_summary s
       LEFT JOIN leave_requests lr ON s.leave_request_id = lr.id
       LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
       LEFT JOIN users u_late ON s.late_approved_by = u_late.id
       WHERE s.user_id = ANY($1::int[])
         AND s.attendance_date >= $2::date
         AND s.attendance_date < ($2::date + INTERVAL '1 month')
       ORDER BY s.attendance_date ASC`,
      [userIds, startDate]
    );

    // Also fetch approved leave requests in this month for all active users
    const leavesRes = await pool.query(
      `SELECT 
        lr.user_id,
        TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
        TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
        lt.name AS leave_type
       FROM leave_requests lr
       JOIN leave_types lt ON lr.leave_type_id = lt.id
       WHERE lr.user_id = ANY($1::int[])
         AND lr.status = 'Approved'
         AND lr.end_date >= $2::date
         AND lr.start_date < ($2::date + INTERVAL '1 month')`,
      [userIds, startDate]
    );

    // 3. Map records by userId -> { dateStr: record }
    const attendanceMap = {};
    for (const row of summaryRes.rows) {
      if (!attendanceMap[row.user_id]) attendanceMap[row.user_id] = {};
      attendanceMap[row.user_id][row.date_str] = row;
    }

    // Overlay approved leaves onto attendanceMap for days where no punch or absent row exists
    for (const lRow of leavesRes.rows) {
      const uId = lRow.user_id;
      if (!attendanceMap[uId]) attendanceMap[uId] = {};
      
      const sDate = new Date(`${lRow.start_date}T00:00:00+06:00`);
      const eDate = new Date(`${lRow.end_date}T00:00:00+06:00`);
      const cur = new Date(sDate);
      while (cur <= eDate) {
        const dStr = cur.toLocaleDateString('en-CA');
        if (!attendanceMap[uId][dStr] || attendanceMap[uId][dStr].status === 'Absent') {
          attendanceMap[uId][dStr] = {
            user_id: uId,
            date_str: dStr,
            status: 'Leave',
            leave_type: lRow.leave_type,
            notes: 'Approved Leave'
          };
        }
        cur.setDate(cur.getDate() + 1);
      }
    }

    // Determine total days in this target month
    const year = parseInt(targetMonth.split('-')[0], 10);
    const monthIndex = parseInt(targetMonth.split('-')[1], 10); // 1-12
    const daysInMonth = new Date(year, monthIndex, 0).getDate();

    return res.json({
      success: true,
      month: targetMonth,
      daysInMonth,
      employees: users,
      attendance: attendanceMap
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

    const isGlobal = isSuperAdmin(req.user);
    if (!isGlobal) {
      const appRes = await pool.query(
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
      conditions.push(`(u.leave_approver_id = $${params.length} OR u.final_leave_approver_id = $${params.length})`);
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
        u.profile_pic,
        la.full_name AS late_approved_by_name
      FROM attendance_daily_summary s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN users la ON s.late_approved_by = la.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY s.attendance_date DESC, s.first_in DESC
      LIMIT 200
    `;

    const result = await pool.query(query, params);
    return res.json({ success: true, items: result.rows });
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
      `SELECT s.id, s.user_id, s.late_approval_status, u.leave_approver_id, u.final_leave_approver_id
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

    const isGlobal = isSuperAdmin(req.user);
    const isApprover = Number(record.leave_approver_id) === Number(actorId) || Number(record.final_leave_approver_id) === Number(actorId);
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
    await ensureLateApprovalColumns();
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const dhakaNow = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
    const targetMonth = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
      ? String(req.query.month)
      : dhakaNow.slice(0, 7);
    const startDate = `${targetMonth}-01`;

    const userRes = await pool.query(
      `SELECT id, employee_id, full_name, department, designation, office_start_time, office_end_time,
              grace_period_minutes, weekly_off, is_night_shift
       FROM users WHERE id = $1`,
      [userId]
    );
    if (userRes.rows.length === 0) return res.status(404).json({ message: 'User not found' });
    const emp = userRes.rows[0];

    const summaryRes = await pool.query(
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
    );

    const leavesRes = await pool.query(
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
    );

    const byDate = {};
    for (const row of summaryRes.rows) {
      byDate[row.date_str] = row;
    }

    for (const lv of leavesRes.rows) {
      const cur = new Date(`${lv.start_date}T00:00:00+06:00`);
      const end = new Date(`${lv.end_date}T00:00:00+06:00`);
      while (cur <= end) {
        const dStr = cur.toLocaleDateString('en-CA');
        if (dStr.startsWith(targetMonth) && (!byDate[dStr] || byDate[dStr].status === 'Absent')) {
          byDate[dStr] = {
            date_str: dStr,
            status: 'Leave',
            leave_type: lv.leave_type,
            leave_half_day_period: lv.half_day_period,
            notes: 'Approved Leave'
          };
        }
        cur.setDate(cur.getDate() + 1);
      }
    }

    // Fill all dates of the month up to today (Dhaka) so Weekend & Absent days are visible
    const [yearNum, monthNum] = targetMonth.split('-').map(Number);
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
    const userWeeklyOff = String(emp.weekly_off || 'Friday').trim().toLowerCase();
    for (let d = 1; d <= daysInMonth; d++) {
      const dStr = `${targetMonth}-${String(d).padStart(2, '0')}`;
      if (dStr > dhakaNow) break;
      if (!byDate[dStr]) {
        const dt = new Date(`${dStr}T12:00:00+06:00`);
        const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'Asia/Dhaka' }).format(dt).toLowerCase();
        const isOffDay = dayName === 'friday' || dayName === userWeeklyOff;
        byDate[dStr] = {
          date_str: dStr,
          status: isOffDay ? 'Weekend' : 'Absent',
        };
      }
    }

    const records = Object.values(byDate).sort((a, b) => b.date_str.localeCompare(a.date_str));
    return res.json({ success: true, month: targetMonth, employee: emp, records });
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

    const resUpdate = await pool.query(
      `UPDATE attendance_daily_summary
       SET late_reason = $3, updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND late_approval_status = 'Pending'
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

module.exports = {
  getDailySummary,
  getMonthlyMatrix,
  getMyAttendance,
  submitLateReason,
  getRawLogs,
  remoteDoorUnlock,
  getDevices,
  addDevice,
  updateDeviceConfig,
  deleteDevice,
  sendDeviceCommand,
  adjustAttendance,
  getLateApprovals,
  approveLateArrival
};
