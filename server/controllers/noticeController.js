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

const getActiveNotices = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const roleId = req.user?.role_id ? String(req.user.role_id) : '';
    const department = String(req.user?.department || '').trim();
    const userId = req.user?.id ? String(req.user.id) : '';

    const result = await pool.query(
      `SELECT id, reference_no, title, content, category, priority, is_pinned,
              effective_date, expires_at, publish_at, created_at
       FROM public.office_notices
       WHERE status = 'published'
         AND is_active = TRUE
         AND effective_date <= CURRENT_DATE
         AND (expires_at IS NULL OR expires_at >= CURRENT_DATE)
         AND (publish_at IS NULL OR publish_at <= NOW())
         AND (
           audience_type = 'everyone'
           OR (
             audience_type = 'roles'
             AND NULLIF($1::text, '') IS NOT NULL
             AND audience_ids @> jsonb_build_array($1::text)
           )
           OR (
             audience_type = 'roles'
             AND NULLIF($4::text, '') IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM public.roles target_role
               WHERE LOWER(TRIM(target_role.name)) = LOWER(TRIM($4::text))
                 AND audience_ids @> jsonb_build_array(target_role.id::text)
             )
           )
           OR (
             audience_type = 'departments'
             AND NULLIF($2::text, '') IS NOT NULL
             AND audience_ids @> jsonb_build_array($2::text)
           )
           OR (
             audience_type = 'users'
             AND NULLIF($3::text, '') IS NOT NULL
             AND audience_ids @> jsonb_build_array($3::text)
           )
         )
       ORDER BY is_pinned DESC, effective_date DESC, created_at DESC, id DESC
       LIMIT 20`,
      [
        roleId,
        department,
        userId,
        String(req.user?.role_name || req.user?.role || ''),
      ],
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

const getManagedNotices = async (req, res) => {
  setPrivateNoStore(res);
  try {
    await initOfficeNoticeSchema();
    const result = await pool.query(
      `SELECT id, reference_no, title, content, category, priority, is_pinned,
              is_active, effective_date, expires_at, created_by, created_by_name,
              created_at, updated_at, updated_by, status, audience_type,
              audience_ids, publish_at, archived_at
       FROM public.office_notices
       ORDER BY
         CASE status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
         is_pinned DESC, updated_at DESC, id DESC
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

    const result = await pool.query(
      `INSERT INTO public.office_notices (
        title, content, category, priority, is_pinned, is_active,
        effective_date, expires_at, created_by, created_by_name,
        created_at, updated_at, updated_by, status, audience_type,
        audience_ids, publish_at, archived_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        COALESCE($7::date, CURRENT_DATE), $8::date, $9, $10,
        NOW(), NOW(), $9, $11, $12,
        $13::jsonb, $14::timestamptz, $15::timestamptz
      )
      RETURNING *`,
      [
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
      ],
    );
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
       SET title = $1,
           content = $2,
           category = $3,
           priority = $4,
           is_pinned = $5,
           is_active = $6,
           effective_date = COALESCE($7::date, effective_date),
           expires_at = $8::date,
           updated_at = NOW(),
           updated_by = $9,
           status = $10,
           audience_type = $11,
           audience_ids = $12::jsonb,
           publish_at = $13::timestamptz,
           archived_at = CASE WHEN $10 = 'archived' THEN COALESCE(archived_at, NOW()) ELSE NULL END
       WHERE id = $14
       RETURNING *`,
      [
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
      ],
    );
    if (!result.rows.length) return res.status(404).json({ message: 'Notice not found' });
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
    return res.json({ notice: result.rows[0] });
  } catch (error) {
    return sendError(res, error, 'Failed to update notice status');
  }
};

module.exports = {
  getActiveNotices,
  getManagedNotices,
  getManagementOptions,
  createNotice,
  updateNotice,
  updateNoticeStatus,
};
