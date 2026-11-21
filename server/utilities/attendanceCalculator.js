// utilities/attendanceCalculator.js
// Handles First-In, Last-Out logic, Late calculations, and daily summary aggregation

const pool = require('./db');

/**
 * Fetch attendance settings from database
 */
const getAttendanceSettings = async () => {
  try {
    const res = await pool.query('SELECT setting_key, setting_value FROM attendance_settings');
    const settings = {};
    for (const row of res.rows) {
      settings[row.setting_key] = row.setting_value;
    }
    return {
      officeStartTime: settings.office_start_time || '09:00:00',
      gracePeriodMinutes: parseInt(settings.grace_period_minutes, 10) || 15,
      halfDayThresholdMinutes: parseInt(settings.half_day_threshold_minutes, 10) || 120,
      officeEndTime: settings.office_end_time || '18:00:00',
      weekendDays: (settings.weekend_days || '5').split(',').map(s => parseInt(s.trim(), 10)) // 5 = Friday
    };
  } catch (err) {
    console.error('[ATTENDANCE] Error loading settings:', err.message);
    return {
      officeStartTime: '09:00:00',
      gracePeriodMinutes: 15,
      halfDayThresholdMinutes: 120,
      officeEndTime: '18:00:00',
      weekendDays: [5]
    };
  }
};

/**
 * Recalculate daily summary for a given user on a specific date (Asia/Dhaka)
 * Implements Option 2: First-In, Last-Out logic.
 */
const recalculateDailyAttendance = async (userId, punchDateStr) => {
  if (!userId || !punchDateStr) return;

  try {
    const settings = await getAttendanceSettings();

    // 0. Fetch user's personalized office timings
    const userRes = await pool.query(
      `SELECT office_start_time, office_end_time, grace_period_minutes, weekly_off
       FROM users WHERE id = $1`,
      [userId]
    );
    const userTiming = userRes.rows[0] || {};
    const effectiveStartTime = userTiming.office_start_time ? String(userTiming.office_start_time) : settings.officeStartTime;
    const effectiveEndTime = userTiming.office_end_time ? String(userTiming.office_end_time) : settings.officeEndTime;
    const effectiveGraceMinutes = userTiming.grace_period_minutes !== null && userTiming.grace_period_minutes !== undefined 
      ? Number(userTiming.grace_period_minutes) 
      : settings.gracePeriodMinutes;

    // 1. Fetch punches for this user on this date only from devices configured with track_attendance = TRUE
    // If a device is 'Access Only' (e.g. MB10-VL interior doors), its punches do not alter attendance first_in/last_out
    const logsRes = await pool.query(
      `SELECT l.punch_time 
       FROM attendance_logs l
       LEFT JOIN biometric_devices d ON l.device_sn = d.serial_number
       WHERE l.user_id = $1 
         AND (l.punch_time AT TIME ZONE 'Asia/Dhaka')::date = $2::date
         AND (d.track_attendance IS NULL OR d.track_attendance = TRUE)
       ORDER BY l.punch_time ASC`,
      [userId, punchDateStr]
    );

    const punches = logsRes.rows.map(r => new Date(r.punch_time));
    const totalPunches = punches.length;
    if (totalPunches === 0) return;

    const firstIn = punches[0];
    const lastOut = totalPunches > 1 ? punches[totalPunches - 1] : null;

    // 2. Check if date is a weekend or user's weekly off
    // JavaScript getDay(): 0 = Sun, 1 = Mon, ..., 5 = Fri, 6 = Sat
    const checkDate = new Date(`${punchDateStr}T00:00:00+06:00`);
    const dayOfWeek = checkDate.getDay();
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const currentDayName = dayNames[dayOfWeek];

    const isCompanyWeekend = settings.weekendDays.includes(dayOfWeek);
    const userWeeklyOff = (userTiming.weekly_off || 'Friday').trim();
    const isUserWeeklyOff = isCompanyWeekend || (userWeeklyOff.toLowerCase() === currentDayName.toLowerCase());

    // 3. Check if user is on approved leave for this date
    const leaveRes = await pool.query(
      `SELECT id FROM leave_requests 
       WHERE user_id = $1 
         AND status = 'Approved' 
         AND $2::date BETWEEN start_date AND end_date
       LIMIT 1`,
      [userId, punchDateStr]
    );
    const leaveRequestId = leaveRes.rows[0]?.id || null;

    let lateMinutes = 0;
    let earlyExitMinutes = 0;
    let status = 'Present';

    // 4. Calculate Status based on weekday vs weekly off / overtime
    if (isUserWeeklyOff) {
      // Working on weekly off or weekend -> Weekend Duty / Overtime!
      // No late or early exit penalty on scheduled off-days
      status = 'Weekend Duty';
      lateMinutes = 0;
      earlyExitMinutes = 0;
    } else {
      // Regular working day:
      // Construct expected start time on the punch date (Dhaka timezone +06:00)
      const [startH, startM, startS] = effectiveStartTime.split(':').map(Number);
      const expectedStart = new Date(firstIn);
      expectedStart.setHours(startH, startM, startS || 0, 0);

      const diffMs = firstIn.getTime() - expectedStart.getTime();
      const diffMinutes = Math.floor(diffMs / (1000 * 60));

      if (diffMinutes > effectiveGraceMinutes) {
        lateMinutes = diffMinutes;
        if (lateMinutes >= settings.halfDayThresholdMinutes) {
          status = 'Half-Day';
        } else {
          status = 'Late';
        }
      }

      if (leaveRequestId) {
        status = 'Leave';
      }
    }

    // 5. Calculate Last-Out & Work Duration & Early Exit
    let workMinutes = 0;

    if (lastOut) {
      const workDurationMs = lastOut.getTime() - firstIn.getTime();
      workMinutes = Math.max(0, Math.floor(workDurationMs / (1000 * 60)));

      // On regular work days, check early exit against scheduled end time
      if (!isUserWeeklyOff) {
        const [endH, endM, endS] = effectiveEndTime.split(':').map(Number);
        const expectedEnd = new Date(lastOut);
        expectedEnd.setHours(endH, endM, endS || 0, 0);

        if (lastOut.getTime() < expectedEnd.getTime()) {
          const earlyMs = expectedEnd.getTime() - lastOut.getTime();
          earlyExitMinutes = Math.floor(earlyMs / (1000 * 60));
        }
      }
    }

    // 6. Upsert into attendance_daily_summary
    await pool.query(
      `INSERT INTO attendance_daily_summary (
        user_id,
        attendance_date,
        first_in,
        last_out,
        total_punches,
        work_minutes,
        late_minutes,
        early_exit_minutes,
        status,
        leave_request_id,
        updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
      ON CONFLICT (user_id, attendance_date) DO UPDATE SET
        first_in = EXCLUDED.first_in,
        last_out = EXCLUDED.last_out,
        total_punches = EXCLUDED.total_punches,
        work_minutes = EXCLUDED.work_minutes,
        late_minutes = EXCLUDED.late_minutes,
        early_exit_minutes = EXCLUDED.early_exit_minutes,
        status = CASE 
          WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.status 
          ELSE EXCLUDED.status 
        END,
        leave_request_id = EXCLUDED.leave_request_id,
        updated_at = NOW()`,
      [
        userId,
        punchDateStr,
        firstIn,
        lastOut,
        totalPunches,
        workMinutes,
        lateMinutes,
        earlyExitMinutes,
        status,
        leaveRequestId
      ]
    );

    console.log(`[ATTENDANCE] Summary calculated for user ${userId} on ${punchDateStr}: status=${status}, workMin=${workMinutes}`);
  } catch (err) {
    console.error(`[ATTENDANCE] Failed to recalculate summary for user ${userId} on ${punchDateStr}:`, err.message);
  }
};

module.exports = {
  getAttendanceSettings,
  recalculateDailyAttendance
};
