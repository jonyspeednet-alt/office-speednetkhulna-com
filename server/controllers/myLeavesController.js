const pool = require('../utilities/db');
const {
  ensureTwoTierLeaveColumns,
  ensureWeekendLeaveType,
  ensureMarriageLeaveType,
  getMarriageLeaveBalance,
  checkMarriageLeaveRequest,
  lockMarriageLeaveForUser,
  getWeekendLeaveBalance,
  checkWeekendLeaveAvailability,
  isWeekendLeaveName,
  isMarriageLeaveName,
} = require('../utilities/leaveUtils');
const { ensureWeekendDutyRosterTable } = require('../utilities/attendanceCalculator');

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const toDateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const match = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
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

/**
 * Get My Leaves
 * Replaces logic in my_leaves.php
 */
const getMyLeaves = async (req, res) => {
  try {
    await ensureTwoTierLeaveColumns(pool);
    const userId = req.user.id;
    const query = `
      SELECT lr.*,
             TO_CHAR(lr.start_date, 'YYYY-MM-DD') AS start_date,
             TO_CHAR(lr.end_date, 'YYYY-MM-DD') AS end_date,
             lt.name AS leave_name,
             u.weekly_off,
             pa.full_name AS primary_approver_name,
             fa.full_name AS final_approver_name
      FROM leave_requests lr
      JOIN users u ON lr.user_id = u.id
      LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
      LEFT JOIN users pa ON lr.primary_approved_by = pa.id
      LEFT JOIN users fa ON lr.approved_by = fa.id
      WHERE lr.user_id = $1
      ORDER BY lr.applied_at DESC, lr.id DESC
    `;
    const result = await pool.query(query, [userId]);

    const rows = result.rows.map((row) => {
      const startIso = toDateOnly(row.start_date);
      const endIso = toDateOnly(row.end_date) || startIso;
      const isHalfDay = Number(row.leave_type_id) === 3 || row.leave_name === 'Half Day';
      const actualDays = isHalfDay ? 0.5 : countWorkingDays(startIso, endIso, row.weekly_off);
      return {
        ...row,
        start_date: startIso || row.start_date,
        end_date: endIso || row.end_date,
        leave_name: row.leave_name || 'Leave',
        actual_days: actualDays,
      };
    });

    res.json(rows);
  } catch (error) {
    console.error('Error fetching my leaves:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

const getDhakaCurrentYear = () => {
  try {
    const y = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
    }).format(new Date());
    const parsed = parseInt(y, 10);
    return Number.isFinite(parsed) ? parsed : new Date().getFullYear();
  } catch {
    return new Date().getFullYear();
  }
};

const roundHalf = (value) => Math.round(Number(value || 0) * 2) / 2;

/**
 * Get My Yearly Leave Summary
 * Returns per-leave-type quota, approved (used), pending, and remaining days for the logged-in user.
 */
const getMyLeavesSummary = async (req, res) => {
  try {
    const userId = req.user.id;
    const currentYear = getDhakaCurrentYear();
    const rawYear = req.query?.year;
    let selectedYear = currentYear;
    if (rawYear !== undefined && rawYear !== null && String(rawYear).trim() !== '') {
      const parsed = parseInt(String(rawYear), 10);
      if (!Number.isFinite(parsed) || parsed < 2000 || parsed > 2100) {
        return res.status(400).json({ message: 'Invalid year parameter.' });
      }
      selectedYear = parsed;
    }

    const [userRes, typesRes, entRes, reqRes, yearsRes] = await Promise.all([
      pool.query('SELECT weekly_off FROM users WHERE id = $1', [userId]),
      pool.query('SELECT id, name FROM leave_types ORDER BY id ASC'),
      pool.query(
        `SELECT leave_type_id, total_days
         FROM leave_entitlements
         WHERE user_id = $1 AND year = $2`,
        [userId, selectedYear]
      ),
      pool.query(
        `SELECT lr.leave_type_id, lt.name AS leave_name, lr.status, lr.start_date, lr.end_date
         FROM leave_requests lr
         LEFT JOIN leave_types lt ON lr.leave_type_id = lt.id
         WHERE lr.user_id = $1
           AND LOWER(COALESCE(lr.status, '')) <> 'rejected'
           AND EXTRACT(YEAR FROM lr.start_date) = $2`,
        [userId, selectedYear]
      ),
      pool.query(
        `SELECT DISTINCT yr FROM (
           SELECT year::int AS yr FROM leave_entitlements WHERE user_id = $1
           UNION
           SELECT EXTRACT(YEAR FROM start_date)::int AS yr
           FROM leave_requests
           WHERE user_id = $1 AND start_date IS NOT NULL
         ) y
         WHERE yr IS NOT NULL
         ORDER BY yr DESC`,
        [userId]
      ),
    ]);

    const weeklyOff = userRes.rows[0]?.weekly_off || 'Friday';
    const weekendTypeRow = typesRes.rows.find((lt) => isWeekendLeaveName(lt.name));
    let weekendBalance = null;
    if (weekendTypeRow) {
      await ensureWeekendDutyRosterTable().catch(() => {});
      weekendBalance = await getWeekendLeaveBalance(pool, userId, selectedYear, {
        weeklyOff,
        weekendLeaveTypeId: weekendTypeRow.id,
      });
    }

    const yearSet = new Set([currentYear, selectedYear]);
    yearsRes.rows.forEach((r) => {
      const y = Number(r.yr);
      if (Number.isFinite(y) && y >= 2000 && y <= 2100) yearSet.add(y);
    });
    const years = Array.from(yearSet).sort((a, b) => b - a);

    const quotaByType = new Map();
    entRes.rows.forEach((row) => {
      const tid = Number(row.leave_type_id);
      if (Number.isFinite(tid)) {
        quotaByType.set(tid, Number(row.total_days));
      }
    });

    const usageByType = new Map();
    reqRes.rows.forEach((row) => {
      const tid = Number(row.leave_type_id);
      if (!Number.isFinite(tid)) return;
      const startIso = toDateOnly(row.start_date);
      const endIso = toDateOnly(row.end_date) || startIso;
      const isHalfDay = tid === 3 || row.leave_name === 'Half Day';
      const days = isHalfDay ? 0.5 : countWorkingDays(startIso, endIso, weeklyOff);
      if (days <= 0) return;

      const entry = usageByType.get(tid) || { used: 0, pending: 0, approvedCount: 0, pendingCount: 0 };
      const st = String(row.status || '').trim().toLowerCase();
      if (st === 'approved') {
        entry.used = roundHalf(entry.used + days);
        entry.approvedCount += 1;
      } else if (st === 'pending' || st === 'primary approved') {
        entry.pending = roundHalf(entry.pending + days);
        entry.pendingCount += 1;
      }
      usageByType.set(tid, entry);
    });

    const items = typesRes.rows.map((lt) => {
      const tid = Number(lt.id);
      const isWeekendType = isWeekendLeaveName(lt.name);
      const quota = isWeekendType && weekendBalance
        ? weekendBalance.earned
        : (quotaByType.has(tid) ? quotaByType.get(tid) : null);
      const u = usageByType.get(tid) || { used: 0, pending: 0, approvedCount: 0, pendingCount: 0 };
      const remaining = quota !== null ? roundHalf(quota - u.used) : null;
      return {
        leave_type_id: tid,
        leave_name: lt.name,
        quota,
        used: u.used,
        pending: u.pending,
        remaining,
        approved_count: u.approvedCount,
        pending_count: u.pendingCount,
      };
    });

    const totals = items.reduce(
      (acc, item) => {
        if (item.quota !== null) {
          acc.configured_types += 1;
          acc.total_quota = roundHalf(acc.total_quota + item.quota);
          acc.total_remaining = roundHalf(acc.total_remaining + item.remaining);
        }
        acc.total_used = roundHalf(acc.total_used + item.used);
        acc.total_pending = roundHalf(acc.total_pending + item.pending);
        return acc;
      },
      {
        configured_types: 0,
        total_quota: 0,
        total_used: 0,
        total_pending: 0,
        total_remaining: 0,
      }
    );

    return res.json({
      year: selectedYear,
      currentYear,
      years,
      weeklyOff,
      items,
      totals,
    });
  } catch (error) {
    console.error('Error fetching my leave summary:', error);
    return res.status(500).json({ message: 'Server Error' });
  }
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isValidIsoDate = (value) => {
  if (!ISO_DATE_RE.test(String(value || ''))) return false;
  const [y, m, d] = String(value).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
};

/**
 * Edit own Pending leave request (PUT /api/my-leaves/:id)
 */
const updateMyLeave = async (req, res) => {
  const userId = req.user.id;
  const leaveId = parseInt(req.params.id, 10);
  if (!Number.isInteger(leaveId) || leaveId <= 0) {
    return res.status(400).json({ message: 'অবৈধ ছুটির আবেদন আইডি।' });
  }

  const rawStart = String(req.body?.start_date || '').trim();
  const rawEnd = String(req.body?.end_date || rawStart).trim();
  const rawTypeId = req.body?.leave_type_id;
  const rawHalfDay = req.body?.half_day_period;
  const rawReason = req.body?.reason !== undefined ? String(req.body.reason).trim() : '';

  if (!isValidIsoDate(rawStart) || !isValidIsoDate(rawEnd)) {
    return res.status(400).json({ message: 'সঠিক শুরুর ও শেষের তারিখ নির্বাচন করুন।' });
  }
  if (rawEnd < rawStart) {
    return res.status(400).json({ message: 'শেষের তারিখ শুরুর তারিখের আগে হতে পারবে না।' });
  }
  if (!rawReason) {
    return res.status(400).json({ message: 'ছুটির কারণ লেখা বাধ্যতামূলক।' });
  }
  if (rawReason.length > 1000) {
    return res.status(400).json({ message: 'কারণটি সর্বোচ্চ ১০০০ অক্ষরের মধ্যে লিখুন।' });
  }

  const requestedTypeId =
    rawTypeId !== undefined && rawTypeId !== null && String(rawTypeId).trim() !== ''
      ? parseInt(String(rawTypeId), 10)
      : null;
  if (requestedTypeId !== null && (!Number.isInteger(requestedTypeId) || requestedTypeId <= 0)) {
    return res.status(400).json({ message: 'অবৈধ ছুটির ধরন।' });
  }

  let marriageLeaveType;
  try {
    await ensureWeekendLeaveType(pool);
    marriageLeaveType = await ensureMarriageLeaveType(pool);
    await ensureWeekendDutyRosterTable();
  } catch (error) {
    console.error('[LEAVE] Marriage Leave edit setup failed:', error.message);
    return res.status(503).json({ message: 'ছুটির আবেদন সম্পাদনা সেবা প্রস্তুত নয়। পরে আবার চেষ্টা করুন।' });
  }
  if (!marriageLeaveType?.id) {
    return res.status(503).json({ message: 'Marriage Leave ধরনটি প্রস্তুত করা যায়নি।' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingRes = await client.query(
      `SELECT id, user_id, leave_type_id, start_date, end_date, half_day_period, status
       FROM leave_requests
       WHERE id = $1 AND user_id = $2
       FOR UPDATE`,
      [leaveId, userId]
    );
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'আবেদনটি পাওয়া যায়নি।' });
    }
    const existing = existingRes.rows[0];
    if (String(existing.status || '').trim().toLowerCase() !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'শুধুমাত্র Pending আবেদন এডিট করা যাবে।' });
    }

    const leaveTypeId = requestedTypeId !== null ? requestedTypeId : Number(existing.leave_type_id);
    const typeCheck = await client.query('SELECT id, name FROM leave_types WHERE id = $1', [leaveTypeId]);
    if (typeCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'নির্বাচিত ছুটির ধরন পাওয়া যায়নি।' });
    }

    const isHalfDay = leaveTypeId === 3 || typeCheck.rows[0].name === 'Half Day';
    const isMarriageLeave = isMarriageLeaveName(typeCheck.rows[0].name);
    const wasMarriageLeave = Number(existing.leave_type_id) === Number(marriageLeaveType.id);
    if (isHalfDay && rawEnd !== rawStart) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'হাফ-ডে ছুটির জন্য শুরু ও শেষের তারিখ একই হতে হবে।' });
    }
    const halfDayPeriod = isHalfDay
      ? (rawHalfDay === 'Evening' ? 'Evening' : 'Morning')
      : null;

    const userRes = await client.query('SELECT weekly_off, joining_date FROM users WHERE id = $1', [userId]);
    const weeklyOff = userRes.rows[0]?.weekly_off || 'Friday';
    const joiningDate = userRes.rows[0]?.joining_date;
    if (isMarriageLeave || wasMarriageLeave) {
      await lockMarriageLeaveForUser(client, userId);
    }
    const jd = joiningDate ? new Date(joiningDate) : null;
    const joinMonth = jd && !Number.isNaN(jd.getTime()) ? jd.getMonth() + 1 : 1;
    const joinYear = jd && !Number.isNaN(jd.getTime()) ? jd.getFullYear() : 2026;

    const requestedDays = isHalfDay ? 0.5 : countWorkingDays(rawStart, rawEnd, weeklyOff);
    if (requestedDays <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: `নির্বাচিত তারিখ আপনার সাপ্তাহিক ছুটির দিন (${weeklyOff})।` });
    }

    if (isMarriageLeave) {
      const balance = await getMarriageLeaveBalance(client, userId, leaveTypeId, {
        excludeLeaveId: leaveId,
      });
      const eligibility = checkMarriageLeaveRequest({
        available: balance.available,
        lineCount: 1,
        requestedDays,
        startDate: rawStart,
        joiningDate,
      });
      if (!eligibility.ok) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: eligibility.message, code: eligibility.code });
      }
    }

    const overlapRes = await client.query(
      `SELECT COUNT(*) FROM leave_requests
       WHERE user_id = $1
         AND id <> $4
         AND status != 'Rejected'
         AND start_date <= $2
         AND end_date >= $3`,
      [userId, rawEnd, rawStart, leaveId]
    );
    if (parseInt(overlapRes.rows[0]?.count || '0', 10) > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'এই তারিখে ইতিমধ্যেই আপনার আরেকটি ছুটির আবেদন রয়েছে।' });
    }

    const appliedYear = parseInt(rawStart.slice(0, 4), 10);
    if (leaveTypeId === 2) {
      const festRes = await client.query(
        `SELECT start_date, end_date FROM leave_requests
         WHERE user_id = $1 AND id <> $3 AND leave_type_id = 2 AND status != 'Rejected'
           AND EXTRACT(YEAR FROM start_date) = $2`,
        [userId, appliedYear, leaveId]
      );
      let usedFest = 0;
      festRes.rows.forEach((r) => {
        usedFest += countWorkingDays(toDateOnly(r.start_date), toDateOnly(r.end_date) || toDateOnly(r.start_date), weeklyOff);
      });
      if (usedFest + requestedDays > 8) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: `${appliedYear} সালের Festival কোটা (৮ দিন) অতিক্রম করছে।` });
      }
    } else if (leaveTypeId === 1) {
      const holRes = await client.query(
        `SELECT start_date, end_date FROM leave_requests
         WHERE user_id = $1 AND id <> $3 AND leave_type_id = 1 AND status != 'Rejected'
           AND EXTRACT(YEAR FROM start_date) = $2`,
        [userId, appliedYear, leaveId]
      );
      let usedHol = 0;
      holRes.rows.forEach((r) => {
        usedHol += countWorkingDays(toDateOnly(r.start_date), toDateOnly(r.end_date) || toDateOnly(r.start_date), weeklyOff);
      });
      const maxHolidayYearly = appliedYear === joinYear ? Math.max(0, 12 - joinMonth) : 12;
      if (usedHol + requestedDays > maxHolidayYearly) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: `${appliedYear} সালের Holiday বার্ষিক কোটা (${maxHolidayYearly} দিন) অতিক্রম করছে।` });
      }
    } else if (isWeekendLeaveName(typeCheck.rows[0].name)) {
      const balance = await getWeekendLeaveBalance(client, userId, appliedYear, {
        excludeLeaveId: leaveId,
        weeklyOff,
        weekendLeaveTypeId: leaveTypeId,
      });
      const check = checkWeekendLeaveAvailability({
        earned: balance.earned,
        used: balance.used,
        pending: balance.pending,
        requested: requestedDays,
      });
      if (!check.ok) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          message: `${appliedYear} সালের Weekend Leave ব্যালেন্স (${check.available} দিন Available) অতিক্রম করছে। শুক্রবারের ডিউটি/রস্টার থেকে অর্জিত: ${check.earned} দিন।`,
        });
      }
    }

    const updateRes = await client.query(
      `UPDATE leave_requests
       SET leave_type_id = $3,
           start_date = $4,
           end_date = $5,
           half_day_period = $6,
           reason = $7
       WHERE id = $1 AND user_id = $2 AND status = 'Pending'
       RETURNING *`,
      [leaveId, userId, leaveTypeId, rawStart, rawEnd, halfDayPeriod, rawReason]
    );

    if (updateRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'আবেদনটি ইতিমধ্যে অনুমোদন বা পরিবর্তন হয়ে গেছে।' });
    }

    await client.query('COMMIT');
    return res.json({
      success: true,
      message: 'আবেদন সফলভাবে আপডেট হয়েছে।',
      data: updateRes.rows[0],
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error updating my leave:', error);
    return res.status(500).json({ message: 'আবেদন আপডেট করতে সমস্যা হয়েছে।' });
  } finally {
    client.release();
  }
};

/**
 * Cancel (delete) own Pending leave request (DELETE /api/my-leaves/:id)
 */
const cancelMyLeave = async (req, res) => {
  let client;
  let inTransaction = false;
  try {
    const userId = req.user.id;
    const leaveId = parseInt(req.params.id, 10);
    if (!Number.isInteger(leaveId) || leaveId <= 0) {
      return res.status(400).json({ message: 'অবৈধ ছুটির আবেদন আইডি।' });
    }

    client = await pool.connect();
    await client.query('BEGIN');
    inTransaction = true;
    const requestRes = await client.query(
      `SELECT lr.status, lt.name AS leave_type_name
       FROM leave_requests lr
       LEFT JOIN leave_types lt ON lt.id = lr.leave_type_id
       WHERE lr.id = $1 AND lr.user_id = $2
       FOR UPDATE OF lr`,
      [leaveId, userId]
    );
    if (requestRes.rows.length === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(404).json({ message: 'আবেদনটি পাওয়া যায়নি।' });
    }
    if (String(requestRes.rows[0].status || '').trim().toLowerCase() !== 'pending') {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(409).json({ message: 'শুধুমাত্র Pending আবেদন বাতিল করা যাবে।' });
    }
    if (isMarriageLeaveName(requestRes.rows[0].leave_type_name)) {
      await lockMarriageLeaveForUser(client, userId);
    }

    const delRes = await client.query(
      `DELETE FROM leave_requests
       WHERE id = $1 AND user_id = $2 AND status = 'Pending'
       RETURNING id`,
      [leaveId, userId]
    );
    if (delRes.rowCount === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(409).json({ message: 'আবেদনটি ইতিমধ্যে অনুমোদন বা পরিবর্তন হয়েছে।' });
    }

    await client.query('COMMIT');
    inTransaction = false;
    return res.json({
      success: true,
      message: 'ছুটির আবেদন বাতিল করা হয়েছে।',
    });
  } catch (error) {
    if (client && inTransaction) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Error rolling back cancelled leave:', rollbackError);
      }
    }
    console.error('Error cancelling my leave:', error);
    return res.status(500).json({ message: 'আবেদন বাতিল করতে সমস্যা হয়েছে।' });
  } finally {
    if (client) client.release();
  }
};

module.exports = { getMyLeaves, getMyLeavesSummary, updateMyLeave, cancelMyLeave };
