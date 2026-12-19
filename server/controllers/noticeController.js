const pool = require('../utilities/db');
const { normalizeNoticeInput } = require('../utilities/noticeValidation');
const { initOfficeNoticeSchema } = require('../utilities/noticeInit');

const sendError = (res, error, fallback) => {
  const status = Number(error?.statusCode) || 500;
  if (status >= 500) console.error('[Notice]', fallback, error.message);
  return res.status(status).json({
    message: status >= 500 ? fallback : error.message,
  });
};

const setPrivateNoStore = (res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
};

const VISIBLE_AUDIENCE_SQL = `
  (
    n.audience_type = 'everyone'
    OR (
      n.audience_type = 'roles'
      AND NULLIF($1::text, '') IS NOT NULL
      AND n.audience_ids @> jsonb_build_array($1::text)
    )
    OR (
      n.audience_type = 'roles'
      AND NULLIF($4::text, '') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.roles target_role
        WHERE LOWER(TRIM(target_role.name)) = LOWER(TRIM($4::text))
          AND n.audience_ids @> jsonb_build_array(target_role.id::text)
      )
    )
    OR (
      n.audience_type = 'departments'
      AND NULLIF($2::text, '') IS NOT NULL
      AND n.audience_ids @> jsonb_build_array($2::text)
    )
    OR (
      n.audience_type = 'users'
      AND NULLIF($3::text, '') IS NOT NULL
      AND n.audience_ids @> jsonb_build_array($3::text)
    )
  )
`;

const getActiveNotices = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const roleId = req.user?.role_id ? String(req.user.role_id) : '';
    const department = String(req.user?.department || '').trim();
    const userId = req.user?.id ? String(req.user.id) : '';
    const userIdNum = Number(req.user?.id || 0);
    const roleName = String(req.user?.role_name || req.user?.role || '');

    const result = await pool.query(
      `SELECT n.id, n.reference_no, n.title, n.content, n.category, n.priority,
              n.is_pinned, n.show_popup, n.effective_date, n.expires_at,
              n.publish_at, n.created_at,
              (r.acknowledged_at IS NOT NULL) AS is_acknowledged,
              r.acknowledged_at
       FROM public.office_notices n
       LEFT JOIN public.office_notice_reads r
         ON r.notice_id = n.id AND r.user_id = $5::int
       WHERE n.status = 'published'
         AND n.is_active = TRUE
         AND n.effective_date <= (NOW() AT TIME ZONE 'Asia/Dhaka')::date
         AND (n.expires_at IS NULL OR n.expires_at >= (NOW() AT TIME ZONE 'Asia/Dhaka')::date)
         AND (n.publish_at IS NULL OR n.publish_at <= NOW())
         AND ${VISIBLE_AUDIENCE_SQL}
       ORDER BY n.is_pinned DESC, n.effective_date DESC, n.created_at DESC, n.id DESC
       LIMIT 20`,
      [roleId, department, userId, roleName, userIdNum],
    );

    const notices = result.rows;
    return res.json({
      notices,
      // Keep a combined text field for any older client still consuming it.
      notice: notices.map((item) => item.content).join(' | '),
    });
  } catch (error) {
    return sendError(res, error, 'Failed to fetch notices');
  }
};

const acknowledgeNotice = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const id = Number(req.params.id);
    const userIdNum = Number(req.user?.id || 0);
    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ message: 'Invalid notice ID' });
    }
    if (!Number.isSafeInteger(userIdNum) || userIdNum < 1) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const roleId = req.user?.role_id ? String(req.user.role_id) : '';
    const department = String(req.user?.department || '').trim();
    const userId = String(userIdNum);
    const roleName = String(req.user?.role_name || req.user?.role || '');

    const visible = await pool.query(
      `SELECT n.id
       FROM public.office_notices n
       WHERE n.id = $5::int
         AND n.status = 'published'
         AND n.is_active = TRUE
         AND n.effective_date <= (NOW() AT TIME ZONE 'Asia/Dhaka')::date
         AND (n.expires_at IS NULL OR n.expires_at >= (NOW() AT TIME ZONE 'Asia/Dhaka')::date)
         AND (n.publish_at IS NULL OR n.publish_at <= NOW())
         AND ${VISIBLE_AUDIENCE_SQL}
       LIMIT 1`,
      [roleId, department, userId, roleName, id],
    );
    if (!visible.rows.length) {
      return res.status(404).json({ message: 'Notice not found' });
    }

    await pool.query(
      `INSERT INTO public.office_notice_reads (notice_id, user_id, acknowledged_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (notice_id, user_id)
       DO UPDATE SET acknowledged_at = NOW()`,
      [id, userIdNum],
    );

    return res.json({ acknowledged: true, noticeId: id });
  } catch (error) {
    return sendError(res, error, 'Failed to acknowledge notice');
  }
};

const generateReferenceNo = () => {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `NTC-${y}${m}-${suffix}`;
};

const getManagedNotices = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const result = await pool.query(
      `SELECT n.id, n.reference_no, n.title, n.content, n.category, n.priority, n.is_pinned,
              n.show_popup, n.is_active, n.effective_date, n.expires_at, n.created_by, n.created_by_name,
              n.created_at, n.updated_at, n.updated_by, u.full_name AS updated_by_name,
              n.status, n.audience_type, n.audience_ids, n.publish_at, n.archived_at,
              (SELECT COUNT(*)::int FROM public.office_notice_reads r WHERE r.notice_id = n.id) AS read_count
       FROM public.office_notices n
       LEFT JOIN public.users u ON u.id = n.updated_by
       ORDER BY
         CASE n.status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
         n.is_pinned DESC, n.updated_at DESC, n.id DESC
       LIMIT 300`,
    );
    return res.json({ notices: result.rows });
  } catch (error) {
    return sendError(res, error, 'Failed to fetch managed notices');
  }
};

const getManagementOptions = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const [roles, departments, users] = await Promise.all([
      pool.query('SELECT id, name FROM roles ORDER BY name ASC LIMIT 200'),
      pool.query(`
        SELECT DISTINCT TRIM(department) AS name
        FROM users
        WHERE department IS NOT NULL AND TRIM(department) <> ''
        ORDER BY name ASC
        LIMIT 100
      `),
      pool.query(`
        SELECT id, full_name, employee_id
        FROM users
        WHERE LOWER(COALESCE(status, 'active')) = 'active'
        ORDER BY full_name ASC
        LIMIT 500
      `),
    ]);
    return res.json({
      roles: roles.rows,
      departments: departments.rows.map((row) => row.name),
      users: users.rows,
    });
  } catch (error) {
    return sendError(res, error, 'Failed to fetch notice audience options');
  }
};

const validateAudienceTargets = async (notice) => {
  const ids = notice.audience_ids;
  if (notice.audience_type === 'everyone') return;

  let result;
  if (notice.audience_type === 'roles') {
    result = await pool.query('SELECT id FROM roles WHERE id = ANY($1::int[])', [ids.map(Number)]);
  } else if (notice.audience_type === 'users') {
    result = await pool.query(
      `SELECT id FROM users
       WHERE id = ANY($1::int[])
         AND LOWER(COALESCE(status, 'active')) = 'active'`,
      [ids.map(Number)],
    );
  } else if (notice.audience_type === 'departments') {
    result = await pool.query(
      `SELECT DISTINCT TRIM(department) AS name
       FROM users
       WHERE TRIM(department) = ANY($1::text[])`,
      [ids],
    );
    const found = new Set(result.rows.map((row) => row.name));
    if (ids.some((id) => !found.has(id))) {
      const error = new Error('One or more selected departments no longer exist');
      error.statusCode = 400;
      throw error;
    }
    return;
  }

  const foundIds = new Set((result?.rows || []).map((row) => String(row.id)));
  if (ids.some((id) => !foundIds.has(String(id)))) {
    const error = new Error('One or more selected audience targets are invalid or inactive');
    error.statusCode = 400;
    throw error;
  }
};

const createNotice = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const notice = normalizeNoticeInput(req.body);
    await validateAudienceTargets(notice);
    const referenceNo = notice.reference_no || generateReferenceNo();

    const result = await pool.query(
      `INSERT INTO public.office_notices (
        reference_no, title, content, category, priority, is_pinned, show_popup, is_active,
        effective_date, expires_at, created_by, created_by_name,
        created_at, updated_at, updated_by, status, audience_type,
        audience_ids, publish_at, archived_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $17, $7,
        COALESCE($8::date, (NOW() AT TIME ZONE 'Asia/Dhaka')::date), $9::date, $10, $11,
        NOW(), NOW(), $10, $12, $13,
        $14::jsonb, $15::timestamptz, $16::timestamptz
      )
      RETURNING *`,
      [
        referenceNo,
        notice.title,
        notice.content,
        notice.category,
        notice.priority,
        notice.is_pinned,
        notice.status === 'published',
        notice.effective_date,
        notice.expires_at,
        req.user.id,
        req.user.full_name || req.user.name || null,
        notice.status,
        notice.audience_type,
        JSON.stringify(notice.audience_ids),
        notice.publish_at,
        notice.status === 'archived' ? new Date().toISOString() : null,
        notice.show_popup,
      ],
    );
    if (res.locals) res.locals.auditAction = 'NOTICE_CREATED';
    return res.status(201).json({ notice: result.rows[0] });
  } catch (error) {
    return sendError(res, error, 'Failed to create notice');
  }
};

const updateNotice = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'Invalid notice ID' });

    const notice = normalizeNoticeInput(req.body);
    await validateAudienceTargets(notice);

    const result = await pool.query(
      `UPDATE public.office_notices
       SET reference_no = COALESCE($1::varchar, reference_no),
           title = $2,
           content = $3,
           category = $4,
           priority = $5,
           is_pinned = $6,
           show_popup = $16,
           is_active = $7,
           effective_date = COALESCE($8::date, effective_date),
           expires_at = $9::date,
           updated_at = NOW(),
           updated_by = $10,
           status = $11,
           audience_type = $12,
           audience_ids = $13::jsonb,
           publish_at = $14::timestamptz,
           archived_at = CASE WHEN $11 = 'archived' THEN COALESCE(archived_at, NOW()) ELSE NULL END
       WHERE id = $15
       RETURNING *`,
      [
        notice.reference_no,
        notice.title,
        notice.content,
        notice.category,
        notice.priority,
        notice.is_pinned,
        notice.status === 'published',
        notice.effective_date,
        notice.expires_at,
        req.user.id,
        notice.status,
        notice.audience_type,
        JSON.stringify(notice.audience_ids),
        notice.publish_at,
        id,
        notice.show_popup,
      ],
    );
    if (!result.rows.length) return res.status(404).json({ message: 'Notice not found' });
    if (res.locals) res.locals.auditAction = 'NOTICE_UPDATED';
    return res.json({ notice: result.rows[0] });
  } catch (error) {
    return sendError(res, error, 'Failed to update notice');
  }
};

const updateNoticeStatus = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const id = Number(req.params.id);
    const status = String(req.body?.status || '').trim().toLowerCase();
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'Invalid notice ID' });
    if (!['draft', 'published', 'archived'].includes(status)) {
      return res.status(400).json({ message: 'Invalid notice status' });
    }

    const result = await pool.query(
      `UPDATE public.office_notices
       SET status = $1,
           is_active = ($1 = 'published'),
           archived_at = CASE WHEN $1 = 'archived' THEN NOW() ELSE NULL END,
           updated_at = NOW(),
           updated_by = $2
       WHERE id = $3
       RETURNING *`,
      [status, req.user.id, id],
    );
    if (!result.rows.length) return res.status(404).json({ message: 'Notice not found' });
    if (res.locals) {
      res.locals.auditAction =
        status === 'published'
          ? 'NOTICE_PUBLISHED'
          : status === 'archived'
            ? 'NOTICE_ARCHIVED'
            : 'NOTICE_UNPUBLISHED';
    }
    return res.json({ notice: result.rows[0] });
  } catch (error) {
    return sendError(res, error, 'Failed to update notice status');
  }
};

const toggleNoticePin = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'Invalid notice ID' });
    const hasExplicit = typeof req.body?.is_pinned === 'boolean';
    const result = hasExplicit
      ? await pool.query(
          `UPDATE public.office_notices
           SET is_pinned = $1, updated_at = NOW(), updated_by = $2
           WHERE id = $3
           RETURNING *`,
          [req.body.is_pinned, req.user.id, id],
        )
      : await pool.query(
          `UPDATE public.office_notices
           SET is_pinned = NOT COALESCE(is_pinned, FALSE), updated_at = NOW(), updated_by = $1
           WHERE id = $2
           RETURNING *`,
          [req.user.id, id],
        );

    if (!result.rows.length) return res.status(404).json({ message: 'Notice not found' });
    if (res.locals) {
      res.locals.auditAction = result.rows[0].is_pinned ? 'NOTICE_PINNED' : 'NOTICE_UNPINNED';
    }
    return res.json({ notice: result.rows[0] });
  } catch (error) {
    return sendError(res, error, 'Failed to toggle notice pin');
  }
};

const deleteNotice = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'Invalid notice ID' });

    const existing = await pool.query(
      'SELECT id, status, title FROM public.office_notices WHERE id = $1',
      [id],
    );
    if (!existing.rows.length) return res.status(404).json({ message: 'Notice not found' });
    if (existing.rows[0].status === 'published') {
      return res.status(400).json({ message: 'Unpublish or archive this notice before deleting it permanently' });
    }

    await pool.query('DELETE FROM public.office_notices WHERE id = $1', [id]);
    if (res.locals) res.locals.auditAction = 'NOTICE_DELETED';
    return res.json({ message: 'Notice deleted', deletedId: id });
  } catch (error) {
    return sendError(res, error, 'Failed to delete notice');
  }
};

module.exports = {
  getActiveNotices,
  acknowledgeNotice,
  getManagedNotices,
  getManagementOptions,
  createNotice,
  updateNotice,
  updateNoticeStatus,
  toggleNoticePin,
  deleteNotice,
};
