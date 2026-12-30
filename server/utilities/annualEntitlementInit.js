'use strict';

const getDhakaCurrentYear = () => {
  const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  return Number(dateStr.slice(0, 4));
};

/**
 * Compute eligible leave months in a given calendar year based on joining_date:
 * - Joined before targetYear -> 12 months
 * - Joined in targetYear on the 1st -> includes join month (12 - month + 1)
 * - Joined in targetYear on the 2nd or later -> starts next month (12 - month)
 * - Joined after targetYear -> 0 months
 * - Missing joining_date -> 12 months
 */
const getEligibleMonthsForYear = (joiningDateStr, targetYear) => {
  if (!joiningDateStr || typeof joiningDateStr !== 'string') return 12;
  const match = joiningDateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return 12;
  const jYear = Number(match[1]);
  const jMonth = Number(match[2]);
  const jDay = Number(match[3]);
  if (jYear < targetYear) return 12;
  if (jYear > targetYear) return 0;
  return jDay === 1 ? Math.max(0, 12 - jMonth + 1) : Math.max(0, 12 - jMonth);
};

/**
 * Idempotent annual leave_entitlements carry-forward initializer.
 * - Runs safely on every server startup (Zero-Manual-Step, Zero-Data-Loss).
 * - Uses ON CONFLICT DO NOTHING so any manual HR/Admin edit is NEVER overwritten.
 * - Applies joining_date pro-rating:
 *     * Day === 1 includes join month; Day >= 2 starts next month.
 *     * Night shift (is_night_shift = TRUE): Holiday = 2.00 * eligibleMonths
 *     * Day shift (default): Holiday = 1.00 * eligibleMonths
 */
const ensureAnnualLeaveEntitlements = async (pool, targetYear = getDhakaCurrentYear()) => {
  const year = Number(targetYear);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return { skipped: true };

  const prevYear = year - 1;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Pro-rated Holiday quota for active employees (only if row doesn't exist)
    const holidayRes = await client.query(
      `INSERT INTO leave_entitlements (user_id, leave_type_id, year, total_days, created_at, updated_at)
       SELECT
         u.id,
         lt.id,
         $1,
         (
           CASE
             WHEN COALESCE(u.is_night_shift, FALSE) = TRUE THEN 2.00
             ELSE 1.00
           END
           *
           CASE
             WHEN u.joining_date IS NULL THEN 12
             WHEN EXTRACT(YEAR FROM u.joining_date) < $1 THEN 12
             WHEN EXTRACT(YEAR FROM u.joining_date) > $1 THEN 0
             WHEN EXTRACT(DAY FROM u.joining_date) = 1 THEN GREATEST(0, 12 - EXTRACT(MONTH FROM u.joining_date)::int + 1)
             ELSE GREATEST(0, 12 - EXTRACT(MONTH FROM u.joining_date)::int)
           END
         ),
         NOW(),
         NOW()
       FROM users u
       JOIN leave_types lt ON LOWER(BTRIM(lt.name)) = 'holiday'
       WHERE LOWER(COALESCE(u.status, 'active')) = 'active'
       ON CONFLICT (user_id, leave_type_id, year) DO NOTHING`,
      [year]
    );

    // 2. Carry forward previous year's other entitlements for all active employees (only if row doesn't exist)
    const carryRes = await client.query(
      `INSERT INTO leave_entitlements (user_id, leave_type_id, year, total_days, created_at, updated_at)
       SELECT le.user_id, le.leave_type_id, $1, le.total_days, NOW(), NOW()
       FROM leave_entitlements le
       JOIN users u ON u.id = le.user_id
       WHERE le.year = $2
         AND LOWER(COALESCE(u.status, 'active')) = 'active'
       ON CONFLICT (user_id, leave_type_id, year) DO NOTHING`,
      [year, prevYear]
    );

    await client.query('COMMIT');
    return {
      year,
      holidayInserted: holidayRes.rowCount || 0,
      carriedForward: carryRes.rowCount || 0,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('annualEntitlementInit error:', err.message);
    return { error: err.message };
  } finally {
    client.release();
  }
};

module.exports = {
  ensureAnnualLeaveEntitlements,
  getDhakaCurrentYear,
  getEligibleMonthsForYear,
};
