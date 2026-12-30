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
 * Normalize a grace period value to a non-negative number (minutes).
 */
const resolveGraceMinutes = (userGrace, fallbackGrace = 10) => {
  if (userGrace !== null && userGrace !== undefined && userGrace !== '') {
    const parsed = Number(userGrace);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  const fallback = Number(fallbackGrace);
  return Number.isFinite(fallback) && fallback >= 0 ? fallback : 10;
};

/**
 * Format minutes since midnight (wrapping modulo 1440) into "HH:MM:SS".
 */
const minutesToTimeStr = (totalMinutes) => {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
};

/**
 * Effective shift start accounting for an approved Morning half-day leave
 * (employee works the 2nd half starting at the shift midpoint).
 */
const resolveEffectiveShiftStart = (startTimeStr, endTimeStr, halfDayPeriod) => {
  const baseStart = startTimeStr ? String(startTimeStr) : '09:30:00';
  if (String(halfDayPeriod || '').trim().toLowerCase() !== 'morning') {
    return baseStart;
  }
  const startMin = timeToMinutes(baseStart);
  if (startMin === null) return baseStart;
  const shiftDuration = getShiftMinutes(baseStart, endTimeStr || '19:30:00', 600);
  return minutesToTimeStr(startMin + Math.floor(shiftDuration / 2));
};

/**
 * Effective shift end accounting for an approved Evening/Afternoon half-day leave
 * (employee works the 1st half ending at the shift midpoint).
 */
const resolveEffectiveShiftEnd = (startTimeStr, endTimeStr, halfDayPeriod) => {
  const baseEnd = endTimeStr ? String(endTimeStr) : '19:30:00';
  if (String(halfDayPeriod || '').trim().toLowerCase() !== 'evening') {
    return baseEnd;
  }
  const baseStart = startTimeStr ? String(startTimeStr) : '09:30:00';
  const startMin = timeToMinutes(baseStart);
  if (startMin === null) return baseEnd;
  const shiftDuration = getShiftMinutes(baseStart, baseEnd, 600);
  return minutesToTimeStr(startMin + Math.floor(shiftDuration / 2));
};

/**
 * Calculate net late minutes AFTER subtracting the grace period.
 * Example: shift 09:30, grace 10, punch 09:40 -> returns 0.
 * Example: shift 09:30, grace 10, punch 09:41 -> returns 1.
 * Example: shift 09:30–19:30 + Morning half-day leave -> starts 14:30.
 */
const calculateNetLateMinutes = (firstIn, dateStr, shiftStartStr, graceMinutes = 10, shiftEndStr = null, halfDayPeriod = null) => {
  if (!firstIn || !dateStr) return 0;
  const normalizedDate = String(dateStr).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) return 0;

  const firstInMs = firstIn instanceof Date ? firstIn.getTime() : new Date(firstIn).getTime();
  if (!Number.isFinite(firstInMs)) return 0;

  const effectiveStart = resolveEffectiveShiftStart(shiftStartStr, shiftEndStr, halfDayPeriod);
  const [startH, startM, startS] = effectiveStart.split(':').map(Number);
  if (!Number.isFinite(startH)) return 0;

  const expectedStartTs = `${normalizedDate}T${String(startH).padStart(2, '0')}:${String(startM || 0).padStart(2, '0')}:${String(startS || 0).padStart(2, '0')}+06:00`;
  const expectedStartMs = new Date(expectedStartTs).getTime();
  if (!Number.isFinite(expectedStartMs)) return 0;

  const diffMin = Math.floor((firstInMs - expectedStartMs) / (1000 * 60));
  const grace = resolveGraceMinutes(graceMinutes, 10);
  return diffMin > grace ? diffMin - grace : 0;
};

/**
 * Resolve net late minutes for API display without mutating DB rows and without
 * double-subtracting grace time from rows already stored as net late minutes.
 */
const resolveDisplayLateMinutes = ({
  storedLateMinutes,
  firstIn,
  dateStr,
  shiftStartStr,
  shiftEndStr = null,
  graceMinutes,
  fallbackGraceMinutes = 10,
  status,
  halfDayPeriod = null
}) => {
  if (status === 'Weekend' || status === 'Leave') return 0;
  const stored = Number(storedLateMinutes || 0);
  if (stored <= 0) return 0;
  if (!firstIn || !dateStr) return stored;
  const grace = resolveGraceMinutes(graceMinutes, fallbackGraceMinutes);
  return calculateNetLateMinutes(firstIn, dateStr, shiftStartStr, grace, shiftEndStr, halfDayPeriod);
};

/**
 * Normalize an attendance row for display without mutating DB rows.
 * Handles approved half-day leaves (Morning -> 2nd half shift start, status Half-Day,
 * clears bogus late_approval_status when normalized late drops to 0).
 */
const resolveDisplayAttendance = ({
  storedLateMinutes,
  firstIn,
  dateStr,
  shiftStartStr,
  shiftEndStr = null,
  graceMinutes,
  fallbackGraceMinutes = 10,
  status,
  lateApprovalStatus = null,
  halfDayPeriod = null,
  isManuallyAdjusted = false,
  todayStr = null
}) => {
  const hasHalfDay = Boolean(halfDayPeriod && String(halfDayPeriod).trim());
  const normalizedStatus = (hasHalfDay && !isManuallyAdjusted && status !== 'Weekend')
    ? 'Half-Day'
    : status;
  const lateMinutes = resolveDisplayLateMinutes({
    storedLateMinutes,
    firstIn,
    dateStr,
    shiftStartStr,
    shiftEndStr,
    graceMinutes,
    fallbackGraceMinutes,
    status: normalizedStatus,
    halfDayPeriod
  });
  const normalizedLateApprovalStatus = (hasHalfDay && !isManuallyAdjusted && lateMinutes === 0)
    ? null
    : lateApprovalStatus;
  const effectiveToday = todayStr || getDhakaTodayStr();
  const normalizedDate = String(dateStr || '').slice(0, 10);
  const halfDayNoPunch = Boolean(
    hasHalfDay &&
    !isManuallyAdjusted &&
    normalizedStatus !== 'Weekend' &&
    !firstIn &&
    /^\d{4}-\d{2}-\d{2}$/.test(normalizedDate) &&
    normalizedDate < effectiveToday
  );
  return {
    status: normalizedStatus,
    late_minutes: lateMinutes,
    late_approval_status: normalizedLateApprovalStatus,
    half_day_no_punch: halfDayNoPunch
  };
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
    const parsedGrace = parseInt(settings.grace_period_minutes, 10);
    return {
      officeStartTime: settings.office_start_time || '09:30:00',
      gracePeriodMinutes: Number.isFinite(parsedGrace) && parsedGrace >= 0 ? parsedGrace : 10,
      halfDayThresholdMinutes: parseInt(settings.half_day_threshold_minutes, 10) || 120,
      officeEndTime: settings.office_end_time || '19:30:00',
      weekendDays: (settings.weekend_days || '5').split(',').map(s => parseInt(s.trim(), 10)) // 5 = Friday
    };
  } catch (err) {
    console.error('[ATTENDANCE] Error loading settings:', err.message);
    return {
      officeStartTime: '09:30:00',
      gracePeriodMinutes: 10,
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

let weekendDutySchemaReady = false;
async function ensureWeekendDutyRosterTable() {
  if (weekendDutySchemaReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS weekend_duty_roster (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      duty_date DATE NOT NULL,
      shift_start TIME,
      shift_end TIME,
      notes TEXT,
      assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT weekend_duty_roster_user_date_uq UNIQUE (user_id, duty_date)
    )
  `);
  await pool.query(`
    ALTER TABLE weekend_duty_roster
      ADD COLUMN IF NOT EXISTS duty_group TEXT,
      ADD COLUMN IF NOT EXISTS display_name TEXT
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_weekend_duty_roster_date
      ON weekend_duty_roster (duty_date)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_weekend_duty_roster_user_date
      ON weekend_duty_roster (user_id, duty_date)
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS weekend_duty_notice_meta (
      month VARCHAR(7) PRIMARY KEY,
      title TEXT,
      subtitle TEXT,
      signatories JSONB,
      revision_no INTEGER NOT NULL DEFAULT 1,
      last_updated_note TEXT,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS weekend_duty_name_prefs (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      short_name TEXT,
      default_group TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  weekendDutySchemaReady = true;
}

const parseIsoDateUtc = (iso) => {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
};

const formatIsoDateUtc = (dt) => {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

/**
 * Recalculate daily summary for a given user on a specific date (Asia/Dhaka)
 * Implements First-In, Last-Out logic with double-punch debounce & night shift awareness.
 * Policy:
 * - Weekly holiday is company-wide Friday (settings.weekendDays, default [5]).
 * - Management assigns specific employees to Friday duty via weekend_duty_roster.
 * - On Friday: rostered + punched -> 'Weekend Duty'; not rostered -> 'Weekend'.
 * - Saturday through Thursday: standard working-day attendance.
 */
const recalculateDailyAttendance = async (userId, punchDateStr) => {
  if (!userId || !punchDateStr) return;

  try {
    await Promise.all([ensureLateApprovalColumns(), ensureWeekendDutyRosterTable()]);
    const settings = await getAttendanceSettings();

    // 0. Fetch user's personalized office timings
    const userRes = await pool.query(
      `SELECT office_start_time, office_end_time, grace_period_minutes, is_night_shift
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

    // 2. Check if date is the universal company weekly holiday (Friday) and whether employee is rostered
    const dayOfWeek = getDhakaDayOfWeek(punchDateStr);
    const isWeeklyHoliday = settings.weekendDays.includes(dayOfWeek);

    let rosterEntry = null;
    if (isWeeklyHoliday) {
      const rosterRes = await pool.query(
        `SELECT id, shift_start, shift_end, notes
         FROM weekend_duty_roster
         WHERE user_id = $1 AND duty_date = $2::date
         LIMIT 1`,
        [userId, punchDateStr]
      );
      rosterEntry = rosterRes.rows[0] || null;
    }
    const isScheduledFridayDuty = Boolean(rosterEntry);

    // Ignore casual pre-shift punches (>2h before shift start) when valid shift punches exist
    let effectivePunches = punches;
    if (!isWeeklyHoliday || isScheduledFridayDuty) {
      const shiftStartForCutoff = isScheduledFridayDuty && rosterEntry?.shift_start
        ? String(rosterEntry.shift_start)
        : effectiveStartTime;
      const startHms = shiftStartForCutoff.length === 5 ? `${shiftStartForCutoff}:00` : shiftStartForCutoff.slice(0, 8);
      const expectedStart = new Date(`${punchDateStr}T${startHms}+06:00`);
      if (!Number.isNaN(expectedStart.getTime())) {
        const preShiftCutoff = new Date(expectedStart.getTime() - 2 * 60 * 60 * 1000);
        const shiftPunches = punches.filter(p => p >= preShiftCutoff);
        if (shiftPunches.length > 0) {
          effectivePunches = shiftPunches;
        }
      }
    }

    const firstIn = effectivePunches[0];

    const MIN_OUT_DIFF_MINUTES = 15;
    let lastOut = null;
    if (effectivePunches.length > 1) {
      for (let i = effectivePunches.length - 1; i >= 1; i--) {
        const candidateOut = effectivePunches[i];
        const diffMs = candidateOut.getTime() - firstIn.getTime();
        const diffMin = Math.floor(diffMs / (1000 * 60));
        if (diffMin >= MIN_OUT_DIFF_MINUTES) {
          lastOut = candidateOut;
          break;
        }
      }
    }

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

    // 4. Work duration
    let workMinutes = 0;
    const dhakaToday = getDhakaTodayStr();
    let calculatedNotes = null;

    if (lastOut) {
      const workDurationMs = lastOut.getTime() - firstIn.getTime();
      workMinutes = Math.max(0, Math.floor(workDurationMs / (1000 * 60)));
    }

    // 5. Calculate Status based on Friday holiday + roster vs regular working day (Sat–Thu)
    if (isWeeklyHoliday) {
      if (isScheduledFridayDuty) {
        status = 'Weekend Duty';
        const dutyStartStr = rosterEntry.shift_start ? String(rosterEntry.shift_start) : effectiveStartTime;
        const dutyEndStr = rosterEntry.shift_end ? String(rosterEntry.shift_end) : effectiveEndTime;
        lateMinutes = (leaveRequestId && !leaveHalfDayPeriod)
          ? 0
          : calculateNetLateMinutes(firstIn, punchDateStr, dutyStartStr, effectiveGraceMinutes, dutyEndStr, leaveRequestId ? leaveHalfDayPeriod : null);
        if (leaveRequestId) {
          status = leaveHalfDayPeriod ? 'Half-Day' : 'Leave';
        } else if (lateMinutes > 0) {
          lateApprovalStatus = existingSummary?.late_approval_status === 'Approved' ? 'Approved' : 'Pending';
        }
      } else {
        // Not rostered on Friday -> regular weekly holiday
        status = 'Weekend';
        lateMinutes = 0;
        earlyExitMinutes = 0;
      }
    } else {
      // Regular working day (Saturday - Thursday)
      if (leaveRequestId && !leaveHalfDayPeriod) {
        lateMinutes = 0;
        status = 'Leave';
        lateApprovalStatus = null;
      } else {
        lateMinutes = calculateNetLateMinutes(
          firstIn,
          punchDateStr,
          effectiveStartTime,
          effectiveGraceMinutes,
          effectiveEndTime,
          leaveRequestId ? leaveHalfDayPeriod : null
        );
        if (lateMinutes > 0 && !leaveRequestId) {
          status = 'Absent';
          lateApprovalStatus = 'Pending';
        }
        if (leaveRequestId && leaveHalfDayPeriod) {
          status = 'Half-Day';
          lateApprovalStatus = null;
        }
      }
    }

    // 6. Early exit check (regular work days & rostered Friday duty) / missing out-punch note
    if (lastOut) {
      if ((!isWeeklyHoliday || isScheduledFridayDuty) && !(leaveRequestId && !leaveHalfDayPeriod)) {
        const dutyStartStr = isScheduledFridayDuty && rosterEntry?.shift_start
          ? String(rosterEntry.shift_start)
          : effectiveStartTime;
        const rawDutyEndStr = isScheduledFridayDuty && rosterEntry?.shift_end
          ? String(rosterEntry.shift_end)
          : effectiveEndTime;
        const dutyEndStr = resolveEffectiveShiftEnd(
          dutyStartStr,
          rawDutyEndStr,
          leaveRequestId ? leaveHalfDayPeriod : null
        );
        const [endH, endM, endS] = dutyEndStr.split(':').map(Number);
        if (Number.isFinite(endH)) {
          let endDateStr = punchDateStr;
          const dutyIsNight = isScheduledFridayDuty
            ? (dutyEndStr < dutyStartStr)
            : isNightShift;
          if (dutyIsNight) {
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
      }
    } else if (punchDateStr < dhakaToday && (!isWeeklyHoliday || isScheduledFridayDuty)) {
      calculatedNotes = 'আউট পাঞ্চ অনুপস্থিত (Missing Out)';
    }

    // 7. Upsert into attendance_daily_summary (Protected against overwriting manual adjustments or approved late arrivals)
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
          WHEN EXCLUDED.leave_request_id IS NOT NULL THEN EXCLUDED.status
          WHEN attendance_daily_summary.late_approval_status = 'Approved' THEN attendance_daily_summary.status
          ELSE EXCLUDED.status 
        END,
        late_approval_status = CASE
          WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.late_approval_status
          WHEN EXCLUDED.leave_request_id IS NOT NULL THEN NULL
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

  await ensureWeekendDutyRosterTable();
  const settings = await getAttendanceSettings();

  for (const item of leaveItems) {
    try {
      const { id: leaveRequestId, user_id: userId, start_date, end_date, half_day_period: halfDayPeriod } = item;
      if (!userId || !start_date || !end_date) continue;

      const toLocalIsoDate = (val) => {
        if (val instanceof Date) {
          const y = val.getFullYear();
          const m = String(val.getMonth() + 1).padStart(2, '0');
          const d = String(val.getDate()).padStart(2, '0');
          return `${y}-${m}-${d}`;
        }
        return String(val).slice(0, 10);
      };
      const startIso = toLocalIsoDate(start_date);
      const endIso = toLocalIsoDate(end_date);
      const cur = parseIsoDateUtc(startIso);
      const endDt = parseIsoDateUtc(endIso);
      if (!cur || !endDt) continue;

      const rosterRes = await pool.query(
        `SELECT TO_CHAR(duty_date, 'YYYY-MM-DD') AS duty_date
         FROM weekend_duty_roster
         WHERE user_id = $1 AND duty_date BETWEEN $2::date AND $3::date`,
        [userId, startIso, endIso]
      );
      const rosteredSet = new Set(rosterRes.rows.map(r => r.duty_date));

      while (cur <= endDt) {
        const dateStr = formatIsoDateUtc(cur);
        const dayOfWeek = getDhakaDayOfWeek(dateStr);
        const isWeeklyOff = settings.weekendDays.includes(dayOfWeek) && !rosteredSet.has(dateStr);

        // If it falls on an unrostered Friday holiday, keep as Weekend; else Half-Day or Leave
        const leaveStatus = isWeeklyOff ? 'Weekend' : (halfDayPeriod ? 'Half-Day' : 'Leave');

        const upsertRes = await pool.query(
          `INSERT INTO attendance_daily_summary (
            user_id, attendance_date, status, leave_request_id, notes, updated_at
          ) VALUES ($1, $2::date, $3, $4, 'Approved Leave', NOW())
          ON CONFLICT (user_id, attendance_date) DO UPDATE SET
            status = CASE 
              WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.status 
              WHEN attendance_daily_summary.first_in IS NOT NULL AND $5::text IS NULL THEN attendance_daily_summary.status
              WHEN attendance_daily_summary.first_in IS NOT NULL AND $5::text IS NOT NULL THEN 'Half-Day'
              ELSE EXCLUDED.status 
            END,
            leave_request_id = EXCLUDED.leave_request_id,
            late_approval_status = CASE
              WHEN attendance_daily_summary.is_manually_adjusted = TRUE THEN attendance_daily_summary.late_approval_status
              WHEN $5::text IS NOT NULL THEN NULL
              ELSE attendance_daily_summary.late_approval_status
            END,
            notes = CASE 
              WHEN attendance_daily_summary.notes IS NULL OR attendance_daily_summary.notes = '' THEN 'Approved Leave'
              ELSE attendance_daily_summary.notes 
            END,
            updated_at = NOW()
          RETURNING first_in, is_manually_adjusted`,
          [userId, dateStr, leaveStatus, leaveRequestId, halfDayPeriod || null]
        );

        // If the employee already punched before the leave was approved, recalculate
        // so Morning half-day shift start / late minutes / early exit match the leave.
        const existingRow = upsertRes.rows?.[0];
        if (!isWeeklyOff && existingRow?.first_in && !existingRow.is_manually_adjusted) {
          await recalculateDailyAttendance(userId, dateStr);
        }

        cur.setUTCDate(cur.getUTCDate() + 1);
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
  ensureWeekendDutyRosterTable,
  getAttendanceSettings,
  recalculateDailyAttendance,
  syncApprovedLeaveToAttendance,
  revertLeaveFromAttendance,
  cleanShortenedLeaveFromAttendance,
  getDhakaDayOfWeek,
  getDhakaTodayStr,
  parseIsoDateUtc,
  formatIsoDateUtc,
  timeToMinutes,
  getShiftMinutes,
  isFullWeekendDuty,
  resolveGraceMinutes,
  resolveEffectiveShiftStart,
  resolveEffectiveShiftEnd,
  calculateNetLateMinutes,
  resolveDisplayLateMinutes,
  resolveDisplayAttendance
};
