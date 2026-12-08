// utilities/attendanceCalculator.js
// Handles First-In, Last-Out logic, Late calculations, double-punch debouncing, and daily summary aggregation

const pool = require('./db');

/**
 * Safely parse a date string 'YYYY-MM-DD' into day of week index (0=Sun, 1=Mon, ..., 5=Fri, 6=Sat) in Asia/Dhaka
 */
const getDhakaDayOfWeek = (dateStr) => {
  if (!dateStr) return 5;
  const parts = String(dateStr).slice(0, 10).split('-').map(Number);
  if (parts.length < 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) return 5;
  // Construct date in UTC noon to avoid any midnight timezone spill
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Dhaka' }).format(d);
  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return dayMap[dayName] !== undefined ? dayMap[dayName] : 5;
};

/**
 * Get current date string in Asia/Dhaka (YYYY-MM-DD)
 */
const getDhakaTodayStr = () => {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
};

/**
 * Parse "HH:MM" or "HH:MM:SS" into minutes since midnight (null if invalid).
 */
const timeToMinutes = (t) => {
  const [h, m] = String(t || '').split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : null;
};

/**
 * Scheduled shift length in minutes, handling overnight shifts.
 */
const getShiftMinutes = (startTime, endTime, fallback = 600) => {
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  if (start === null || end === null) return fallback;
  return end > start ? end - start : ((24 * 60 - start) + end);
};

/**
 * Weekend Duty counts as a normal working day only when a full shift (minus the
 * grace period) was worked. Shorter weekend visits stay a plain weekend day.
 */
const isFullWeekendDuty = (workMinutes, shiftMinutes, graceMinutes) => {
  const threshold = Math.max(1, shiftMinutes - (Number(graceMinutes) || 0));
  return Number(workMinutes || 0) >= threshold;
};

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
      officeStartTime: settings.office_start_time || '09:30:00',
      gracePeriodMinutes: parseInt(settings.grace_period_minutes, 10) || 15,
      halfDayThresholdMinutes: parseInt(settings.half_day_threshold_minutes, 10) || 120,
      officeEndTime: settings.office_end_time || '19:30:00',
      weekendDays: (settings.weekend_days || '5').split(',').map(s => parseInt(s.trim(), 10)) // 5 = Friday
    };
  } catch (err) {
    console.error('[ATTENDANCE] Error loading settings:', err.message);
    return {
      officeStartTime: '09:30:00',
      gracePeriodMinutes: 15,
      halfDayThresholdMinutes: 120,
      officeEndTime: '19:30:00',
      weekendDays: [5]
    };
  }
};

let lateApprovalSchemaReady = false;
async function ensureLateApprovalColumns() {
  if (lateApprovalSchemaReady) return;
  await pool.query(`
    ALTER TABLE attendance_daily_summary
      ADD COLUMN IF NOT EXISTS late_approval_status VARCHAR(20),
      ADD COLUMN IF NOT EXISTS late_approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS late_approved_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS late_approval_remark TEXT,
      ADD COLUMN IF NOT EXISTS late_reason TEXT
  `);
  lateApprovalSchemaReady = true;
}

/**
 * Recalculate daily summary for a given user on a specific date (Asia/Dhaka)
 * Implements First-In, Last-Out logic with double-punch debounce & night shift awareness.
 */
const recalculateDailyAttendance = async (userId, punchDateStr) => {
  if (!userId || !punchDateStr) return;

  try {
    const settings = await getAttendanceSettings();

    // 0. Fetch user's personalized office timings
    const userRes = await pool.query(
      `SELECT office_start_time, office_end_time, grace_period_minutes, is_night_shift, weekly_off
       FROM users WHERE id = $1`,
      [userId]
    );
    const userTiming = userRes.rows[0] || {};
    const effectiveStartTime = userTiming.office_start_time ? String(userTiming.office_start_time) : settings.officeStartTime;
    const effectiveEndTime = userTiming.office_end_time ? String(userTiming.office_end_time) : settings.officeEndTime;
    const effectiveGraceMinutes = userTiming.grace_period_minutes !== null && userTiming.grace_period_minutes !== undefined 
      ? Number(userTiming.grace_period_minutes) 
      : settings.gracePeriodMinutes;
    const isNightShift = Boolean(userTiming.is_night_shift) || (effectiveEndTime < effectiveStartTime);

    // 1. Fetch punches for this user.
    // If night shift (spans overnight), shift window on punchDateStr starts at punchDateStr 12:00 PM and ends at (punchDateStr + 1 day) 12:00 PM.
    // Otherwise regular day: punchDateStr 00:00:00 to 23:59:59 (Asia/Dhaka).
    let logsRes;
    if (isNightShift) {
      logsRes = await pool.query(
        `SELECT l.punch_time 
         FROM attendance_logs l
         LEFT JOIN biometric_devices d ON l.device_sn = d.serial_number
         WHERE l.user_id = $1 
           AND l.punch_time >= ($2::date + TIME '12:00:00') AT TIME ZONE 'Asia/Dhaka'
           AND l.punch_time < (($2::date + INTERVAL '1 day') + TIME '12:00:00') AT TIME ZONE 'Asia/Dhaka'
           AND (d.track_attendance IS NULL OR d.track_attendance = TRUE)
           AND l.verify_mode IN ('Face', 'Fingerprint')
         ORDER BY l.punch_time ASC`,
        [userId, punchDateStr]
      );
    } else {
      logsRes = await pool.query(
        `SELECT l.punch_time 
         FROM attendance_logs l
         LEFT JOIN biometric_devices d ON l.device_sn = d.serial_number
         WHERE l.user_id = $1 
           AND (l.punch_time AT TIME ZONE 'Asia/Dhaka')::date = $2::date
           AND (d.track_attendance IS NULL OR d.track_attendance = TRUE)
           AND l.verify_mode IN ('Face', 'Fingerprint')
         ORDER BY l.punch_time ASC`,
        [userId, punchDateStr]
      );
    }

    const punches = logsRes.rows.map(r => new Date(r.punch_time));
    const totalPunches = punches.length;
    if (totalPunches === 0) return;

    const firstIn = punches[0];

    // Debounce window: To prevent false "Early Exit" when an employee double-taps within seconds/minutes of arrival,
    // a subsequent punch is only treated as lastOut if it is at least 15 minutes after firstIn.
    const MIN_OUT_DIFF_MINUTES = 15;
    let lastOut = null;
    if (totalPunches > 1) {
      for (let i = totalPunches - 1; i >= 1; i--) {
        const candidateOut = punches[i];
        const diffMs = candidateOut.getTime() - firstIn.getTime();
        const diffMin = Math.floor(diffMs / (1000 * 60));
        if (diffMin >= MIN_OUT_DIFF_MINUTES) {
          lastOut = candidateOut;
          break;
        }
      }
    }

    // 2. Check if date is a weekend or user's weekly off (Timezone safe in Dhaka)
    const dayOfWeek = getDhakaDayOfWeek(punchDateStr);
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const currentDayName = dayNames[dayOfWeek];

    const isCompanyWeekend = settings.weekendDays.includes(dayOfWeek);
    const userWeeklyOff = (userTiming.weekly_off || 'Friday').trim();
    const isUserWeeklyOff = isCompanyWeekend || (userWeeklyOff.toLowerCase() === currentDayName.toLowerCase());

    // 3. Check if user is on approved leave for this date
    const leaveRes = await pool.query(
      `SELECT id, half_day_period FROM leave_requests 
       WHERE user_id = $1 
         AND status = 'Approved' 
         AND $2::date BETWEEN start_date AND end_date
       LIMIT 1`,
      [userId, punchDateStr]
    );
    const leaveRequestId = leaveRes.rows[0]?.id || null;
    const leaveHalfDayPeriod = leaveRes.rows[0]?.half_day_period || null;

    let lateMinutes = 0;
    let earlyExitMinutes = 0;
    let status = 'Present';
    let lateApprovalStatus = null;

    // 4. Work duration first, because the weekly-off decision depends on it.
    let workMinutes = 0;
    const dhakaToday = getDhakaTodayStr();
    let calculatedNotes = null;

    if (lastOut) {
      const workDurationMs = lastOut.getTime() - firstIn.getTime();
      workMinutes = Math.max(0, Math.floor(workDurationMs / (1000 * 60)));
    }

    const shiftMinutes = getShiftMinutes(effectiveStartTime, effectiveEndTime);

    // 5. Calculate Status based on weekday vs weekly off / weekend duty
    if (isUserWeeklyOff) {
      // Weekend Duty is a normal working day, but only when a full shift was
      // worked. Anything shorter is a plain weekend (e.g. a quick office visit).
      status = (lastOut && isFullWeekendDuty(workMinutes, shiftMinutes, effectiveGraceMinutes))
        ? 'Weekend Duty'
        : 'Weekend';
      lateMinutes = 0;
      earlyExitMinutes = 0;
    } else {
      // Regular working day:
      // Construct expected start time with explicit +06:00 offset
      const [startH, startM, startS] = effectiveStartTime.split(':').map(Number);
      const expectedStartTs = `${punchDateStr}T${String(startH).padStart(2, '0')}:${String(startM || 0).padStart(2, '0')}:${String(startS || 0).padStart(2, '0')}+06:00`;
      const expectedStart = new Date(expectedStartTs);

      const diffMs = firstIn.getTime() - expectedStart.getTime();
      const diffMinutes = Math.floor(diffMs / (1000 * 60));

      if (diffMinutes > effectiveGraceMinutes) {
        lateMinutes = diffMinutes;
        status = 'Absent';
        lateApprovalStatus = 'Pending';
      }

      if (leaveRequestId) {
        status = leaveHalfDayPeriod ? 'Half-Day' : 'Leave';
        lateApprovalStatus = null;
      }
    }

    // 6. Early exit check (regular work days only) / missing out-punch note
    if (lastOut) {
      if (!isUserWeeklyOff) {
        const [endH, endM, endS] = effectiveEndTime.split(':').map(Number);
        let endDateStr = punchDateStr;
        if (isNightShift) {
          // If night shift, expected end time is on the next calendar day
          const parts = punchDateStr.split('-').map(Number);
          const nextDayDate = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 1, 12, 0, 0));
          endDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(nextDayDate);
        }
        const expectedEndTs = `${endDateStr}T${String(endH).padStart(2, '0')}:${String(endM || 0).padStart(2, '0')}:${String(endS || 0).padStart(2, '0')}+06:00`;
        const expectedEnd = new Date(expectedEndTs);

        if (lastOut.getTime() < expectedEnd.getTime()) {
          const earlyMs = expectedEnd.getTime() - lastOut.getTime();
          earlyExitMinutes = Math.floor(earlyMs / (1000 * 60));
        }
      }
    } else if (punchDateStr < dhakaToday) {
      // Missing Out Punch or Still in office:
      calculatedNotes = 'আউট পাঞ্চ অনুপস্থিত (Missing Out)';
    }

    await ensureLateApprovalColumns();

    // 6. Upsert into attendance_daily_summary (Protected against overwriting manual adjustments or approved late arrivals)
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
        late_approval_status,
        leave_request_id,
        notes,
        updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
      ON CONFLICT (user_id, attendance_date) DO UPDATE SET
        first_in = CASE 
          WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.first_in 
          ELSE EXCLUDED.first_in 
        END,
        last_out = CASE 
          WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.last_out 
          ELSE EXCLUDED.last_out 
        END,
        total_punches = EXCLUDED.total_punches,
        work_minutes = CASE 
          WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.work_minutes 
          ELSE EXCLUDED.work_minutes 
        END,
        late_minutes = CASE 
          WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.late_minutes 
          ELSE EXCLUDED.late_minutes 
        END,
        early_exit_minutes = CASE 
          WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.early_exit_minutes 
          ELSE EXCLUDED.early_exit_minutes 
        END,
        status = CASE 
          WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.status 
          WHEN attendance_daily_summary.late_approval_status = 'Approved' THEN attendance_daily_summary.status
          ELSE EXCLUDED.status 
        END,
        late_approval_status = CASE
          WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.late_approval_status
          WHEN attendance_daily_summary.late_approval_status = 'Approved' THEN 'Approved'
          ELSE EXCLUDED.late_approval_status
        END,
        leave_request_id = EXCLUDED.leave_request_id,
        notes = CASE 
          WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.notes 
          WHEN EXCLUDED.notes IS NOT NULL THEN EXCLUDED.notes
          ELSE attendance_daily_summary.notes 
        END,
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
        lateApprovalStatus,
        leaveRequestId,
        calculatedNotes
      ]
    );

    console.log(`[ATTENDANCE] Summary calculated for user ${userId} on ${punchDateStr}: status=${status}, workMin=${workMinutes}`);
  } catch (err) {
    console.error(`[ATTENDANCE] Failed to recalculate summary for user ${userId} on ${punchDateStr}:`, err.message);
  }
};

/**
 * Sync Approved Leave to attendance_daily_summary
 * @param {Array<{id: number, user_id: number, start_date: string|Date, end_date: string|Date, leave_type_id: number}>} leaveItems
 */
const syncApprovedLeaveToAttendance = async (leaveItems) => {
  if (!Array.isArray(leaveItems) || leaveItems.length === 0) return;

  for (const item of leaveItems) {
    try {
      const { id: leaveRequestId, user_id: userId, start_date, end_date } = item;
      if (!userId || !start_date || !end_date) continue;

      const userRes = await pool.query('SELECT weekly_off FROM users WHERE id = $1', [userId]);
      const userWeeklyOff = (userRes.rows[0]?.weekly_off || 'Friday').trim().toLowerCase();

      // Normalize dates
      const start = new Date(start_date);
      const end = new Date(end_date);
      
      const cur = new Date(start);
      while (cur <= end) {
        const dateStr = cur.toLocaleDateString('en-CA'); // YYYY-MM-DD
        const dayOfWeek = getDhakaDayOfWeek(dateStr);
        const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
        const dayName = dayNames[dayOfWeek];
        const isWeeklyOff = (dayName === userWeeklyOff) || (dayOfWeek === 5);

        // If it falls on an official off-day, keep as Weekend, else Leave
        const leaveStatus = isWeeklyOff ? 'Weekend' : 'Leave';

        await pool.query(
          `INSERT INTO attendance_daily_summary (
            user_id, attendance_date, status, leave_request_id, notes, updated_at
          ) VALUES ($1, $2::date, $3, $4, 'Approved Leave', NOW())
          ON CONFLICT (user_id, attendance_date) DO UPDATE SET
            status = CASE 
              WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.status 
              WHEN attendance_daily_summary.first_in IS NOT NULL THEN attendance_daily_summary.status
              ELSE EXCLUDED.status 
            END,
            leave_request_id = EXCLUDED.leave_request_id,
            notes = CASE 
              WHEN attendance_daily_summary.notes IS NULL OR attendance_daily_summary.notes = '' THEN 'Approved Leave'
              ELSE attendance_daily_summary.notes 
            END,
            updated_at = NOW()`,
          [userId, dateStr, leaveStatus, leaveRequestId]
        );

        cur.setDate(cur.getDate() + 1);
      }
    } catch (err) {
      console.error('[ATTENDANCE] Error syncing approved leave:', err.message);
    }
  }
};

/**
 * Revert Leave from attendance_daily_summary when leave is rejected or reverted to pending
 * @param {Array<number>} leaveRequestIds
 */
const revertLeaveFromAttendance = async (leaveRequestIds) => {
  if (!Array.isArray(leaveRequestIds) || leaveRequestIds.length === 0) return;

  for (const leaveId of leaveRequestIds) {
    try {
      const summaryRes = await pool.query(
        `SELECT user_id, TO_CHAR(attendance_date, 'YYYY-MM-DD') AS date_str, first_in, is_manually_adjusted
         FROM attendance_daily_summary 
         WHERE leave_request_id = $1`,
        [leaveId]
      );

      for (const row of summaryRes.rows) {
        if (row.first_in) {
          // User actually had biometric punches on this day, recalculate real punch attendance
          await pool.query(
            `UPDATE attendance_daily_summary SET leave_request_id = NULL WHERE user_id = $1 AND attendance_date = $2::date`,
            [row.user_id, row.date_str]
          );
          await recalculateDailyAttendance(row.user_id, row.date_str);
        } else if (!row.is_manually_adjusted) {
          // No punches and not manually adjusted, remove the leave record so it falls back to absent/weekend
          await pool.query(
            `DELETE FROM attendance_daily_summary WHERE user_id = $1 AND attendance_date = $2::date`,
            [row.user_id, row.date_str]
          );
        } else {
          // Manually adjusted, just unlink leave_request_id
          await pool.query(
            `UPDATE attendance_daily_summary SET leave_request_id = NULL WHERE user_id = $1 AND attendance_date = $2::date`,
            [row.user_id, row.date_str]
          );
        }
      }
    } catch (err) {
      console.error('[ATTENDANCE] Error reverting leave from summary:', err.message);
    }
  }
};

/**
 * Clean up attendance summary when an approved leave end date is shortened
 * @param {number} leaveRequestId
 * @param {string} newEndDateStr (YYYY-MM-DD)
 */
const cleanShortenedLeaveFromAttendance = async (leaveRequestId, newEndDateStr) => {
  if (!leaveRequestId || !newEndDateStr) return;
  try {
    const summaryRes = await pool.query(
      `SELECT user_id, TO_CHAR(attendance_date, 'YYYY-MM-DD') AS date_str, first_in, is_manually_adjusted
       FROM attendance_daily_summary 
       WHERE leave_request_id = $1 AND attendance_date > $2::date`,
      [leaveRequestId, newEndDateStr]
    );

    for (const row of summaryRes.rows) {
      if (row.first_in) {
        await pool.query(
          `UPDATE attendance_daily_summary SET leave_request_id = NULL WHERE user_id = $1 AND attendance_date = $2::date`,
          [row.user_id, row.date_str]
        );
        await recalculateDailyAttendance(row.user_id, row.date_str);
      } else if (!row.is_manually_adjusted) {
        await pool.query(
          `DELETE FROM attendance_daily_summary WHERE user_id = $1 AND attendance_date = $2::date`,
          [row.user_id, row.date_str]
        );
      } else {
        await pool.query(
          `UPDATE attendance_daily_summary SET leave_request_id = NULL WHERE user_id = $1 AND attendance_date = $2::date`,
          [row.user_id, row.date_str]
        );
      }
    }
  } catch (err) {
    console.error('[ATTENDANCE] Error cleaning shortened leave from summary:', err.message);
  }
};

module.exports = {
  ensureLateApprovalColumns,
  getAttendanceSettings,
  recalculateDailyAttendance,
  syncApprovedLeaveToAttendance,
  revertLeaveFromAttendance,
  cleanShortenedLeaveFromAttendance,
  getDhakaDayOfWeek,
  getDhakaTodayStr,
  timeToMinutes,
  getShiftMinutes,
  isFullWeekendDuty
};
