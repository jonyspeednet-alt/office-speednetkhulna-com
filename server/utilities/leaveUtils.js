/**
 * Calculates the number of working days between two dates, excluding a specific weekly off-day.
 * @param {string} startStr The start date (YYYY-MM-DD).
 * @param {string} endStr The end date (YYYY-MM-DD).
 * @param {string} weeklyOffDay The name of the weekly off-day (e.g., 'Friday').
 * @returns {number} The number of working days.
 */
const getCleanDays = (startStr, endStr, weeklyOffDay) => {
  try {
    const start = new Date(startStr);
    const end = new Date(endStr);
    
    // Normalize to logical midnight (local to the system)
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);

    if (end < start) return 0;

    let days = 0;
    const current = new Date(start);

    while (current <= end) {
      const dayName = getDayName(current);
      if (dayName !== weeklyOffDay) {
        days++;
      }
      current.setDate(current.getDate() + 1);
    }
    return days;
  } catch (e) {
    return 0;
  }
};

const getDayName = (date) => {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[date.getDay()];
};

/**
 * Calculates the yearly quota summary for a specific user for a given year.
 * @param {object} pool The database connection pool.
 * @param {number} userId The ID of the user.
 * @param {number} year The year to calculate the quota for.
 * @param {string} offDay The user's weekly off-day.
 * @returns {Promise<object>} An object with the summary of used leave days for each type.
 */
const getYearlyQuota = async (pool, userId, year, offDay) => {
  const summary = { 'Holiday': 0, 'Festival': 0, 'Half Day': 0, 'Unpaid': 0, 'Weekend Leave': 0 };

  const sql = `
    SELECT lt.name as leave_type_name, lr.start_date, lr.end_date, lr.leave_type_id 
    FROM leave_requests lr
    JOIN leave_types lt ON lr.leave_type_id = lt.id
    WHERE lr.user_id = $1 AND lr.status != 'Rejected' AND EXTRACT(YEAR FROM lr.start_date) = $2
  `;
  
  const result = await pool.query(sql, [userId, year]);

  for (const leave of result.rows) {
    if (parseInt(leave.leave_type_id) === 3) { // Half Day
      summary['Half Day'] += 0.5;
    } else {
      const daysCount = getCleanDays(leave.start_date, leave.end_date, offDay);
      if (summary.hasOwnProperty(leave.leave_type_name)) {
        summary[leave.leave_type_name] += daysCount;
      }
    }
  }
  
  return summary;
};

/**
 * Calculates the monthly holiday leave cap.
 * @returns {Promise<object>} { cap, used, remain }
 */
const calcHolidayMonthCap = async (pool, userId, year, month, offDay, joinMonth = 1) => {
  const prevQuery = `SELECT start_date, end_date FROM leave_requests WHERE user_id = $1 AND status != 'Rejected' AND leave_type_id = 1 AND EXTRACT(YEAR FROM start_date) = $2 AND EXTRACT(MONTH FROM start_date) < $3`;
  const monthQuery = `SELECT start_date, end_date FROM leave_requests WHERE user_id = $1 AND status != 'Rejected' AND leave_type_id = 1 AND EXTRACT(YEAR FROM start_date) = $2 AND EXTRACT(MONTH FROM start_date) = $3`;

  const prevRes = await pool.query(prevQuery, [userId, year, month]);
  const monthRes = await pool.query(monthQuery, [userId, year, month]);

  const usedPrev = prevRes.rows.reduce((sum, row) => sum + getCleanDays(row.start_date, row.end_date, offDay), 0);
  const usedMonth = monthRes.rows.reduce((sum, row) => sum + getCleanDays(row.start_date, row.end_date, offDay), 0);

  const monthsEmployed = Math.max(0, month - joinMonth);
  const cap = Math.max(0, monthsEmployed - usedPrev);
  const remain = Math.max(0, cap - usedMonth);

  return { cap, used: usedMonth, remain };
};

let twoTierSchemaReady = false;
const ensureTwoTierLeaveColumns = async (pool) => {
  if (twoTierSchemaReady) return;
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS leave_approver_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS final_leave_approver_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
  await pool.query('ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS primary_approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL');
  await pool.query('ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS primary_action_at TIMESTAMP NULL');
  await pool.query('ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS primary_remark TEXT NULL');
  twoTierSchemaReady = true;
};

const getApproverStatusAndCounts = async (pool, userId) => {
  await ensureTwoTierLeaveColumns(pool);
  const subRes = await pool.query(
    "SELECT COUNT(*)::int AS cnt FROM users WHERE (leave_approver_id = $1 OR final_leave_approver_id = $1) AND LOWER(COALESCE(status, 'active')) = 'active'",
    [userId]
  );
  const isLeaveApprover = (subRes.rows[0]?.cnt || 0) > 0;
  if (!isLeaveApprover) {
    return { isLeaveApprover: false, pendingLeaveCount: 0, pendingLateCount: 0 };
  }
  const [pendLeaveRes, pendLateRes] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS cnt
       FROM leave_requests lr
       JOIN users u ON lr.user_id = u.id
       WHERE (
         (u.leave_approver_id = $1 AND LOWER(COALESCE(lr.status, '')) = 'pending')
         OR (u.final_leave_approver_id = $1 AND (
           LOWER(COALESCE(lr.status, '')) = 'primary approved'
           OR (u.leave_approver_id IS NULL AND LOWER(COALESCE(lr.status, '')) = 'pending')
         ))
       )`,
      [userId]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS cnt
       FROM attendance_daily_summary s
       JOIN users u ON s.user_id = u.id
       WHERE (u.leave_approver_id = $1 OR u.final_leave_approver_id = $1)
         AND s.late_approval_status = 'Pending'`,
      [userId]
    )
  ]);
  return {
    isLeaveApprover: true,
    pendingLeaveCount: pendLeaveRes.rows[0]?.cnt || 0,
    pendingLateCount: pendLateRes.rows[0]?.cnt || 0
  };
};

const WEEKEND_LEAVE_NAME = 'Weekend Leave';
const MARRIAGE_LEAVE_NAME = 'Marriage Leave';
const MARRIAGE_LEAVE_DAYS = 4;
const weekendLeaveEnsuredPools = new WeakMap();
const marriageLeaveEnsuredPools = new WeakMap();

const isWeekendLeaveName = (name) =>
  String(name || '').trim().toLowerCase() === 'weekend leave';
const isMarriageLeaveName = (name) =>
  String(name || '').trim().toLowerCase() === MARRIAGE_LEAVE_NAME.toLowerCase();

const toIsoDateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value).trim());
  return match ? match[1] : null;
};

const countWorkingDaysUtc = (startIso, endIso, weeklyOffDay = 'Friday') => {
  if (!startIso || !endIso) return 0;
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (![sy, sm, sd, ey, em, ed].every(Number.isFinite)) return 0;
  let cursor = Date.UTC(sy, sm - 1, sd, 12, 0, 0);
  const endUtc = Date.UTC(ey, em - 1, ed, 12, 0, 0);
  if (endUtc < cursor) return 0;
  const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const normalizedOff = String(weeklyOffDay || '').trim().toLowerCase();
  let count = 0;
  while (cursor <= endUtc) {
    const dayName = daysOfWeek[new Date(cursor).getUTCDay()].toLowerCase();
    if (!normalizedOff || dayName !== normalizedOff) count += 1;
    cursor += 86400000;
  }
  return count;
};

/**
 * Idempotently ensures leave_types.is_paid exists and the paid 'Weekend Leave'
 * leave type row is seeded (zero-manual-step, zero-data-loss).
 */
const ensureWeekendLeaveType = async (db) => {
  if (db && typeof db === 'object' && weekendLeaveEnsuredPools.has(db)) {
    return weekendLeaveEnsuredPools.get(db);
  }
  const promise = (async () => {
    await db.query(`ALTER TABLE leave_types ADD COLUMN IF NOT EXISTS is_paid BOOLEAN`);
    await db.query(`
      UPDATE leave_types
         SET is_paid = CASE WHEN LOWER(BTRIM(name)) = 'unpaid' THEN FALSE ELSE TRUE END
       WHERE is_paid IS NULL
    `);
    await db.query(`
      INSERT INTO leave_types (name, is_paid)
      SELECT $1::text, TRUE
       WHERE NOT EXISTS (
         SELECT 1 FROM leave_types WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1::text))
       )
    `, [WEEKEND_LEAVE_NAME]);
    const res = await db.query(
      `SELECT id, name, is_paid
         FROM leave_types
        WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1::text))
        ORDER BY id ASC
        LIMIT 1`,
      [WEEKEND_LEAVE_NAME]
    );
    return res.rows[0] || null;
  })().catch((err) => {
    if (db && typeof db === 'object') weekendLeaveEnsuredPools.delete(db);
    throw err;
  });
  if (db && typeof db === 'object') {
    weekendLeaveEnsuredPools.set(db, promise);
  }
  return promise;
};

/**
 * Pure check for Weekend Leave availability against earned Friday duties/rosters.
 */
const checkWeekendLeaveAvailability = ({ earned = 0, used = 0, pending = 0, requested = 0 }) => {
  const safeEarned = Math.max(0, Number(earned) || 0);
  const safeUsed = Math.max(0, Number(used) || 0);
  const safePending = Math.max(0, Number(pending) || 0);
  const safeRequested = Math.max(0, Number(requested) || 0);
  const remaining = Math.max(0, Math.round((safeEarned - safeUsed) * 2) / 2);
  const available = Math.max(0, Math.round((safeEarned - safeUsed - safePending) * 2) / 2);
  const shortfall = Math.max(0, Math.round((safeRequested - available) * 2) / 2);
  return {
    ok: safeRequested <= available,
    earned: safeEarned,
    used: safeUsed,
    pending: safePending,
    remaining,
    available,
    shortfall,
  };
};

const checkMarriageLeaveRequest = ({
  available = true,
  lineCount = 0,
  requestedDays = 0,
  startDate = null,
  joiningDate = null,
}) => {
  if (!available) {
    return {
      ok: false,
      code: 'MARRIAGE_LEAVE_ALREADY_USED',
      message: 'Marriage Leave is available once after joining; an active or approved application already exists.',
    };
  }
  if (Number(lineCount) !== 1) {
    return {
      ok: false,
      code: 'MARRIAGE_LEAVE_SINGLE_LINE',
      message: 'Marriage Leave must be submitted as one continuous leave line.',
    };
  }
  if (Math.round((Number(requestedDays) || 0) * 2) / 2 !== MARRIAGE_LEAVE_DAYS) {
    return {
      ok: false,
      code: 'MARRIAGE_LEAVE_DAYS_INVALID',
      message: `Marriage Leave must be exactly ${MARRIAGE_LEAVE_DAYS} working days.`,
    };
  }

  const startIso = toIsoDateOnly(startDate);
  const joiningIso = toIsoDateOnly(joiningDate);
  if (startIso && joiningIso && startIso < joiningIso) {
    return {
      ok: false,
      code: 'MARRIAGE_LEAVE_BEFORE_JOINING',
      message: 'Marriage Leave dates cannot be before the employee joining date.',
    };
  }

  return { ok: true, code: null, message: null };
};

const lockMarriageLeaveForUser = async (db, userId) => {
  await db.query('SELECT pg_advisory_xact_lock(8248013, $1::int)', [Number(userId)]);
};

const ensureMarriageLeaveType = async (db) => {
  if (db && typeof db === 'object' && marriageLeaveEnsuredPools.has(db)) {
    return marriageLeaveEnsuredPools.get(db);
  }

  const promise = (async () => {
    await ensureWeekendLeaveType(db);
    const client = typeof db?.connect === 'function' ? await db.connect() : db;
    const ownsClient = client !== db;
    let inTransaction = false;

    try {
      if (ownsClient) {
        await client.query('BEGIN');
        inTransaction = true;
        await client.query("SELECT pg_advisory_xact_lock(hashtext('leave_type_marriage_v1'))");
      }

      await client.query(
        `INSERT INTO leave_types (name, is_paid)
         SELECT $1::text, TRUE
         WHERE NOT EXISTS (
           SELECT 1 FROM leave_types
            WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1::text))
         )`,
        [MARRIAGE_LEAVE_NAME]
      );
      const result = await client.query(
        `SELECT id, name, is_paid
           FROM leave_types
          WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1::text))
          ORDER BY id ASC
          LIMIT 1`,
        [MARRIAGE_LEAVE_NAME]
      );

      if (inTransaction) {
        await client.query('COMMIT');
        inTransaction = false;
      }
      return result.rows[0] || null;
    } catch (error) {
      if (inTransaction) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          console.error('[LEAVE] Marriage Leave type seed rollback failed:', rollbackError.message);
        }
      }
      throw error;
    } finally {
      if (ownsClient) client.release();
    }
  })().catch((error) => {
    if (db && typeof db === 'object') marriageLeaveEnsuredPools.delete(db);
    throw error;
  });

  if (db && typeof db === 'object') {
    marriageLeaveEnsuredPools.set(db, promise);
  }
  return promise;
};

const getMarriageLeaveBalance = async (db, userId, leaveTypeId, { excludeLeaveId = null } = {}) => {
  const typeId = Number(leaveTypeId);
  if (!Number.isInteger(typeId) || typeId <= 0) {
    return {
      leaveTypeId: null,
      leaveName: MARRIAGE_LEAVE_NAME,
      days: MARRIAGE_LEAVE_DAYS,
      used: 0,
      pending: 0,
      remaining: MARRIAGE_LEAVE_DAYS,
      available: true,
      status: null,
    };
  }

  const result = await db.query(
    `SELECT status
       FROM leave_requests
      WHERE user_id = $1
        AND leave_type_id = $2
        AND LOWER(COALESCE(status, '')) <> 'rejected'
        AND ($3::int IS NULL OR id <> $3::int)
      ORDER BY applied_at DESC NULLS LAST, id DESC
      LIMIT 1`,
    [userId, typeId, excludeLeaveId ? Number(excludeLeaveId) : null]
  );
  const status = String(result.rows[0]?.status || '').trim().toLowerCase() || null;
  const hasRequest = result.rows.length > 0;
  const used = status === 'approved' ? MARRIAGE_LEAVE_DAYS : 0;
  const pending = status === 'pending' || status === 'primary approved'
    ? MARRIAGE_LEAVE_DAYS
    : 0;

  return {
    leaveTypeId: typeId,
    leaveName: MARRIAGE_LEAVE_NAME,
    days: MARRIAGE_LEAVE_DAYS,
    used,
    pending,
    remaining: hasRequest ? 0 : MARRIAGE_LEAVE_DAYS,
    available: !hasRequest,
    status,
  };
};

/**
 * Computes an employee's earned, used, pending, and available Weekend Leave balance
 * for a given year. One day is earned for each distinct Friday the employee is
 * selected in weekend_duty_roster OR worked as Weekend Duty / Overtime (excluding
 * Fridays where the employee took an approved full-day leave).
 */
const getWeekendLeaveBalance = async (
  db,
  userId,
  year,
  { excludeLeaveId = null, weeklyOff = 'Friday', weekendLeaveTypeId = null } = {}
) => {
  let typeRow = null;
  if (weekendLeaveTypeId) {
    typeRow = { id: Number(weekendLeaveTypeId), name: WEEKEND_LEAVE_NAME };
  } else {
    const typeRes = await db.query(
      `SELECT id, name
         FROM leave_types
        WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1::text))
        ORDER BY id ASC
        LIMIT 1`,
      [WEEKEND_LEAVE_NAME]
    );
    typeRow = typeRes.rows[0] || null;
  }

  const parsedYear = Number(year);
  const validYear = Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
    ? parsedYear
    : null;

  const earnedRes = await db.query(
    `SELECT COUNT(DISTINCT earned.friday_date)::int AS earned_days
       FROM (
         SELECT wdr.duty_date AS friday_date
           FROM weekend_duty_roster wdr
          WHERE wdr.user_id = $1
            AND EXTRACT(DOW FROM wdr.duty_date) = 5
            AND ($2::int IS NULL OR EXTRACT(YEAR FROM wdr.duty_date) = $2::int)
            AND NOT EXISTS (
              SELECT 1 FROM leave_requests lr
               WHERE lr.user_id = wdr.user_id
                 AND lr.status = 'Approved'
                 AND wdr.duty_date BETWEEN lr.start_date AND lr.end_date
                 AND COALESCE(lr.leave_type_id, 0) <> 3
                 AND NULLIF(BTRIM(COALESCE(lr.half_day_period, '')), '') IS NULL
            )
         UNION
         SELECT ads.attendance_date AS friday_date
           FROM attendance_daily_summary ads
          WHERE ads.user_id = $1
            AND ads.status IN ('Weekend Duty', 'Overtime')
            AND EXTRACT(DOW FROM ads.attendance_date) = 5
            AND ($2::int IS NULL OR EXTRACT(YEAR FROM ads.attendance_date) = $2::int)
            AND NOT EXISTS (
              SELECT 1 FROM leave_requests lr
               WHERE lr.user_id = ads.user_id
                 AND lr.status = 'Approved'
                 AND ads.attendance_date BETWEEN lr.start_date AND lr.end_date
                 AND COALESCE(lr.leave_type_id, 0) <> 3
                 AND NULLIF(BTRIM(COALESCE(lr.half_day_period, '')), '') IS NULL
            )
       ) earned`,
    [userId, validYear]
  );

  const earned = Number(earnedRes.rows[0]?.earned_days || 0);
  let used = 0;
  let pending = 0;

  if (typeRow?.id) {
    const reqRes = await db.query(
      `SELECT TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
              TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date,
              status
         FROM leave_requests
        WHERE user_id = $1
          AND leave_type_id = $2
          AND LOWER(COALESCE(status, '')) <> 'rejected'
          AND ($3::int IS NULL OR EXTRACT(YEAR FROM start_date) = $3::int)
          AND ($4::int IS NULL OR id <> $4::int)`,
      [userId, typeRow.id, validYear, excludeLeaveId ? Number(excludeLeaveId) : null]
    );
    for (const row of reqRes.rows) {
      const startIso = toIsoDateOnly(row.start_date);
      const endIso = toIsoDateOnly(row.end_date) || startIso;
      const days = countWorkingDaysUtc(startIso, endIso, weeklyOff);
      const st = String(row.status || '').trim().toLowerCase();
      if (st === 'approved') used += days;
      else if (st === 'pending' || st === 'primary approved') pending += days;
    }
  }

  const check = checkWeekendLeaveAvailability({ earned, used, pending, requested: 0 });
  return {
    leaveTypeId: typeRow?.id ? Number(typeRow.id) : null,
    leaveName: typeRow?.name || WEEKEND_LEAVE_NAME,
    earned: check.earned,
    used: check.used,
    pending: check.pending,
    remaining: check.remaining,
    available: check.available,
  };
};

module.exports = {
  WEEKEND_LEAVE_NAME,
  MARRIAGE_LEAVE_NAME,
  MARRIAGE_LEAVE_DAYS,
  isWeekendLeaveName,
  isMarriageLeaveName,
  ensureMarriageLeaveType,
  getMarriageLeaveBalance,
  checkMarriageLeaveRequest,
  lockMarriageLeaveForUser,
  getCleanDays,
  getYearlyQuota,
  calcHolidayMonthCap,
  getDayName,
  ensureTwoTierLeaveColumns,
  getApproverStatusAndCounts,
  ensureWeekendLeaveType,
  checkWeekendLeaveAvailability,
  getWeekendLeaveBalance,
};