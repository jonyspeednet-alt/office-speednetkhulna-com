const pool = require('../utilities/db');
const { isSuperAdmin, resolvePermission } = require('../utilities/permissionRegistry');
const { getCleanDays, isMarriageLeaveName } = require('../utilities/leaveUtils');

const ALLOWED_PERMISSIONS = [
  'leave.entitlements.manage',
  'leave.manage',
  'system.all_access',
];

const hasEntitlementAccess = (user) => {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  return ALLOWED_PERMISSIONS.some((perm) => resolvePermission(user, perm));
};

const getDhakaCurrentYear = () => {
  const y = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
  }).format(new Date());
  return parseInt(y, 10) || new Date().getFullYear();
};

const parsePositiveInt = (val) => {
  const str = String(val ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const n = Number(str);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

const parseYear = (val) => {
  const str = String(val ?? '').trim();
  if (!/^\d{4}$/.test(str)) return null;
  const n = Number(str);
  return Number.isSafeInteger(n) && n >= 2000 && n <= 2100 ? n : null;
};

const parseTotalDays = (val) => {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 366) return null;
  // Support whole days and half-day increments (0.5 steps)
  if (Math.abs(n * 2 - Math.round(n * 2)) > 1e-9) return null;
  return Math.round(n * 2) / 2;
};

const roundHalf = (n) => Math.round((Number(n) || 0) * 2) / 2;

/**
 * Get Entitlements Data
 * Fetches users (with status/department/designation/joining_date/weekly_off/profile_pic),
 * leave types, grouped entitlements, and approved/pending leave usage per user/year/type.
 */
const getEntitlementsData = async (req, res) => {
  try {
    if (!hasEntitlementAccess(req.user)) {
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    const usersQuery = `
      SELECT id, full_name, employee_id, department, designation, employment_type,
             joining_date, weekly_off, status, profile_pic
      FROM users
      ORDER BY full_name ASC
    `;
    const typesQuery = 'SELECT id, name FROM leave_types ORDER BY name ASC';
    const entQuery = `
      SELECT le.id, le.user_id, le.leave_type_id, le.year, le.total_days, lt.name AS leave_type_name
      FROM leave_entitlements le
      LEFT JOIN leave_types lt ON le.leave_type_id = lt.id
      ORDER BY le.year DESC, le.user_id ASC, lt.name ASC
    `;
    const usageQuery = `
      SELECT user_id, leave_type_id, status, start_date, end_date,
             EXTRACT(YEAR FROM start_date)::int AS year
      FROM leave_requests
      WHERE LOWER(COALESCE(status, '')) <> 'rejected'
        AND start_date IS NOT NULL
        AND end_date IS NOT NULL
    `;

    const [usersRes, typesRes, entRes, usageRes] = await Promise.all([
      pool.query(usersQuery),
      pool.query(typesQuery),
      pool.query(entQuery),
      pool.query(usageQuery),
    ]);

    const currentYear = getDhakaCurrentYear();
    const yearSet = new Set([currentYear]);
    const entitlements = {};
    const weeklyOffByUser = new Map();

    usersRes.rows.forEach((u) => {
      weeklyOffByUser.set(Number(u.id), u.weekly_off || 'Friday');
    });

    entRes.rows.forEach((ent) => {
      const y = Number(ent.year);
      if (Number.isFinite(y)) yearSet.add(y);
      if (!entitlements[ent.user_id]) entitlements[ent.user_id] = {};
      if (!entitlements[ent.user_id][ent.year]) entitlements[ent.user_id][ent.year] = [];
      entitlements[ent.user_id][ent.year].push({
        ...ent,
        total_days: Number(ent.total_days),
      });
    });

    // Aggregate approved (used) and pending leave days matching leaveUtils.getYearlyQuota rules
    const usage = {};
    usageRes.rows.forEach((row) => {
      const uid = Number(row.user_id);
      const tid = Number(row.leave_type_id);
      const yr = Number(row.year);
      if (!Number.isFinite(uid) || !Number.isFinite(tid) || !Number.isFinite(yr)) return;
      yearSet.add(yr);

      const offDay = weeklyOffByUser.get(uid) || 'Friday';
      const days = tid === 3 ? 0.5 : getCleanDays(row.start_date, row.end_date, offDay);
      if (days <= 0) return;

      if (!usage[uid]) usage[uid] = {};
      if (!usage[uid][yr]) usage[uid][yr] = {};
      if (!usage[uid][yr][tid]) usage[uid][yr][tid] = { used: 0, pending: 0 };

      const normalizedStatus = String(row.status || '').trim().toLowerCase();
      if (normalizedStatus === 'approved') {
        usage[uid][yr][tid].used = roundHalf(usage[uid][yr][tid].used + days);
      } else if (normalizedStatus === 'pending' || normalizedStatus === 'primary approved') {
        usage[uid][yr][tid].pending = roundHalf(usage[uid][yr][tid].pending + days);
      }
    });

    const years = Array.from(yearSet).sort((a, b) => b - a);

    return res.json({
      currentYear,
      years,
      users: usersRes.rows,
      leaveTypes: typesRes.rows,
      entitlements,
      usage,
    });
  } catch (error) {
    console.error('Get Entitlements Error:', error);
    return res.status(500).json({ message: 'Server Error' });
  }
};

const addEntitlement = async (req, res) => {
  try {
    if (!hasEntitlementAccess(req.user)) {
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    const userId = parsePositiveInt(req.body?.user_id);
    const leaveTypeId = parsePositiveInt(req.body?.leave_type_id);
    const year = parseYear(req.body?.year);
    const totalDays = parseTotalDays(req.body?.total_days);

    if (!userId || !leaveTypeId || !year || totalDays === null) {
      return res.status(400).json({
        message: 'Valid employee, leave type, year (2000-2100), and total days (0-366 in 0.5 steps) are required.',
      });
    }

    const [userCheck, typeCheck, dupCheck] = await Promise.all([
      pool.query('SELECT id FROM users WHERE id = $1 LIMIT 1', [userId]),
      pool.query('SELECT id, name FROM leave_types WHERE id = $1 LIMIT 1', [leaveTypeId]),
      pool.query(
        'SELECT id FROM leave_entitlements WHERE user_id = $1 AND leave_type_id = $2 AND year = $3 LIMIT 1',
        [userId, leaveTypeId, year],
      ),
    ]);

    if (userCheck.rows.length === 0) {
      return res.status(404).json({ message: 'Employee not found.' });
    }
    if (typeCheck.rows.length === 0) {
      return res.status(404).json({ message: 'Leave type not found.' });
    }
    if (isMarriageLeaveName(typeCheck.rows[0].name)) {
      return res.status(400).json({ message: 'Marriage Leave is a one-time lifetime benefit and cannot have an annual quota.' });
    }
    if (dupCheck.rows.length > 0) {
      return res.status(409).json({
        message: 'A quota already exists for this employee, leave type, and year. Please edit it instead.',
      });
    }

    const insertRes = await pool.query(
      `INSERT INTO leave_entitlements (user_id, leave_type_id, year, total_days)
       VALUES ($1, $2, $3, $4)
       RETURNING id, user_id, leave_type_id, year, total_days`,
      [userId, leaveTypeId, year, totalDays],
    );

    const row = insertRes.rows[0];
    return res.status(201).json({
      message: 'Entitlement added successfully.',
      entitlement: {
        ...row,
        total_days: Number(row.total_days),
        leave_type_name: typeCheck.rows[0].name,
      },
    });
  } catch (error) {
    if (error && error.code === '23505') {
      return res.status(409).json({
        message: 'A quota already exists for this employee, leave type, and year. Please edit it instead.',
      });
    }
    console.error('Add Entitlement Error:', error);
    return res.status(500).json({ message: 'Failed to add entitlement.' });
  }
};

const updateEntitlement = async (req, res) => {
  try {
    if (!hasEntitlementAccess(req.user)) {
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    const id = parsePositiveInt(req.params?.id);
    const totalDays = parseTotalDays(req.body?.total_days);

    if (!id) {
      return res.status(400).json({ message: 'Invalid entitlement ID.' });
    }
    if (totalDays === null) {
      return res.status(400).json({ message: 'Total days must be between 0 and 366 in 0.5-day steps.' });
    }

    const typeRes = await pool.query(
      `SELECT lt.name
       FROM leave_entitlements le
       JOIN leave_types lt ON lt.id = le.leave_type_id
       WHERE le.id = $1`,
      [id],
    );
    if (typeRes.rows.length === 0) {
      return res.status(404).json({ message: 'Entitlement not found.' });
    }
    if (isMarriageLeaveName(typeRes.rows[0].name)) {
      return res.status(400).json({ message: 'Marriage Leave is a one-time lifetime benefit and cannot have an annual quota.' });
    }

    const result = await pool.query(
      `UPDATE leave_entitlements
       SET total_days = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING id, user_id, leave_type_id, year, total_days`,
      [totalDays, id],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Entitlement not found.' });
    }

    return res.json({
      message: 'Entitlement updated successfully.',
      entitlement: {
        ...result.rows[0],
        total_days: Number(result.rows[0].total_days),
      },
    });
  } catch (error) {
    console.error('Update Entitlement Error:', error);
    return res.status(500).json({ message: 'Failed to update entitlement.' });
  }
};

const deleteEntitlement = async (req, res) => {
  try {
    if (!hasEntitlementAccess(req.user)) {
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    const id = parsePositiveInt(req.params?.id);
    if (!id) {
      return res.status(400).json({ message: 'Invalid entitlement ID.' });
    }

    const typeRes = await pool.query(
      `SELECT lt.name
       FROM leave_entitlements le
       JOIN leave_types lt ON lt.id = le.leave_type_id
       WHERE le.id = $1`,
      [id],
    );
    if (typeRes.rows.length === 0) {
      return res.status(404).json({ message: 'Entitlement not found.' });
    }
    if (isMarriageLeaveName(typeRes.rows[0].name)) {
      return res.status(400).json({ message: 'Marriage Leave is a one-time lifetime benefit and cannot have an annual quota.' });
    }

    const result = await pool.query(
      'DELETE FROM leave_entitlements WHERE id = $1 RETURNING id',
      [id],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Entitlement not found.' });
    }

    return res.json({ message: 'Entitlement deleted successfully.' });
  } catch (error) {
    console.error('Delete Entitlement Error:', error);
    return res.status(500).json({ message: 'Failed to delete entitlement.' });
  }
};

const bulkAddEntitlements = async (req, res) => {
  let client;
  try {
    if (!hasEntitlementAccess(req.user)) {
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    const leaveTypeId = parsePositiveInt(req.body?.leave_type_id);
    const year = parseYear(req.body?.year);
    const totalDays = parseTotalDays(req.body?.total_days);
    const overwrite = Boolean(req.body?.overwrite);

    if (!leaveTypeId || !year || totalDays === null) {
      return res.status(400).json({
        message: 'Valid leave type, year (2000-2100), and total days (0-366 in 0.5 steps) are required.',
      });
    }

    const typeCheck = await pool.query('SELECT id, name FROM leave_types WHERE id = $1 LIMIT 1', [leaveTypeId]);
    if (typeCheck.rows.length === 0) {
      return res.status(404).json({ message: 'Leave type not found.' });
    }
    if (isMarriageLeaveName(typeCheck.rows[0].name)) {
      return res.status(400).json({ message: 'Marriage Leave is a one-time lifetime benefit and cannot have an annual quota.' });
    }

    client = await pool.connect();
    await client.query('BEGIN');

    const activeUsersRes = await client.query(
      "SELECT id FROM users WHERE LOWER(COALESCE(status, 'active')) = 'active' ORDER BY id ASC",
    );
    const existingRes = await client.query(
      'SELECT id, user_id FROM leave_entitlements WHERE leave_type_id = $1 AND year = $2',
      [leaveTypeId, year],
    );
    const existingByUser = new Map(existingRes.rows.map((r) => [Number(r.user_id), r.id]));

    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const row of activeUsersRes.rows) {
      const uid = Number(row.id);
      const existingId = existingByUser.get(uid);
      if (existingId) {
        if (overwrite) {
          await client.query(
            'UPDATE leave_entitlements SET total_days = $1, updated_at = NOW() WHERE id = $2',
            [totalDays, existingId],
          );
          updated += 1;
        } else {
          skipped += 1;
        }
      } else {
        await client.query(
          'INSERT INTO leave_entitlements (user_id, leave_type_id, year, total_days) VALUES ($1, $2, $3, $4)',
          [uid, leaveTypeId, year, totalDays],
        );
        created += 1;
      }
    }

    await client.query('COMMIT');
    return res.json({
      created,
      updated,
      skipped,
      message: `Bulk quota complete: ${created} added, ${updated} updated, ${skipped} skipped.`,
    });
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    console.error('Bulk Add Entitlements Error:', error);
    return res.status(500).json({ message: 'Failed to apply bulk quotas.' });
  } finally {
    if (client) client.release();
  }
};

const copyYearEntitlements = async (req, res) => {
  let client;
  try {
    if (!hasEntitlementAccess(req.user)) {
      return res.status(403).json({ message: 'Unauthorized access.' });
    }

    const fromYear = parseYear(req.body?.from_year);
    const toYear = parseYear(req.body?.to_year);

    if (!fromYear || !toYear) {
      return res.status(400).json({ message: 'Valid source and target years (2000-2100) are required.' });
    }
    if (fromYear === toYear) {
      return res.status(400).json({ message: 'Source and target years must be different.' });
    }

    client = await pool.connect();
    await client.query('BEGIN');

    const sourceRes = await client.query(
      `SELECT le.user_id, le.leave_type_id, le.total_days
       FROM leave_entitlements le
       JOIN users u ON le.user_id = u.id
       JOIN leave_types lt ON lt.id = le.leave_type_id
       WHERE le.year = $1
         AND LOWER(BTRIM(lt.name)) <> LOWER(BTRIM('Marriage Leave'))
         AND LOWER(COALESCE(u.status, 'active')) = 'active'`,
      [fromYear],
    );

    if (sourceRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: `No active employee quotas found for ${fromYear}.` });
    }

    const existingRes = await client.query(
      'SELECT user_id, leave_type_id FROM leave_entitlements WHERE year = $1',
      [toYear],
    );
    const existingKeys = new Set(existingRes.rows.map((r) => `${r.user_id}:${r.leave_type_id}`));

    let copied = 0;
    let skipped = 0;

    for (const row of sourceRes.rows) {
      const key = `${row.user_id}:${row.leave_type_id}`;
      if (existingKeys.has(key)) {
        skipped += 1;
        continue;
      }
      await client.query(
        'INSERT INTO leave_entitlements (user_id, leave_type_id, year, total_days) VALUES ($1, $2, $3, $4)',
        [row.user_id, row.leave_type_id, toYear, row.total_days],
      );
      existingKeys.add(key);
      copied += 1;
    }

    await client.query('COMMIT');
    return res.json({
      copied,
      skipped,
      message: `Copied ${copied} quota(s) from ${fromYear} to ${toYear} (${skipped} skipped).`,
    });
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    console.error('Copy Year Entitlements Error:', error);
    return res.status(500).json({ message: 'Failed to copy quotas between years.' });
  } finally {
    if (client) client.release();
  }
};

module.exports = {
  getEntitlementsData,
  addEntitlement,
  updateEntitlement,
  deleteEntitlement,
  bulkAddEntitlements,
  copyYearEntitlements,
};
