const pool = require('../utilities/db');
const { resolvePermission } = require('../utilities/permissionRegistry');
const { logAppError } = require('../utilities/errorLogger');

const escapeLike = (s) => String(s).replace(/([%_\\])/g, '\\$1');

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toPositiveInt = (value) => {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const parseTimestamp = (raw) => {
  if (raw === undefined || raw === null || String(raw).trim() === '') return { value: null, valid: true };
  const text = String(raw).trim();
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return { value: null, valid: false };
  return { value: parsed.toISOString(), valid: true };
};

const ALLOWED_SOURCES = new Set(['all', 'audit', 'financial', 'errors', 'security']);
const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const ALLOWED_ERROR_SOURCES = new Set(['request', 'uncaughtException', 'unhandledRejection', 'velocity-alert', 'frontend']);
const ALLOWED_ERROR_STATUSES = new Set(['open', 'resolved', 'ignored']);

const SECURITY_ACTION_SQL = `(
  action_type LIKE 'LOGIN_FAILED%'
  OR action_type LIKE 'PARTNER_LOGIN_FAILED%'
  OR action_type IN ('BREAKGLASS_LOGIN', 'LOGIN_LOCK_CLEARED', 'ADMIN_PASSWORD_RESET', 'PASSWORD_CHANGED', 'PERMISSION_USER_UPDATED', 'ROLE_CREATED', 'ROLE_UPDATED', 'ROLE_DELETED', 'USER_ROLE_ASSIGNED')
  OR action_type LIKE 'PERMISSION_%'
  OR action_type LIKE 'ROLE_%'
  OR response_status IN (401, 403)
)`;

const getTableColumns = async (tableName) => {
  const q = `
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = $1
  `;
  const result = await pool.query(q, [tableName]);
  return new Set(result.rows.map((r) => String(r.column_name)));
};

const buildFilters = (query) => {
  const fromParsed = parseTimestamp(query.from);
  const toParsed = parseTimestamp(query.to);
  if (!fromParsed.valid || !toParsed.valid) {
    return { error: 'Invalid date/time filter format' };
  }
  if (fromParsed.value && toParsed.value && new Date(fromParsed.value) > new Date(toParsed.value)) {
    return { error: '"From" date must be earlier than or equal to "To" date' };
  }

  const searchText = String(query.search || '').trim();
  const actionType = String(query.action_type || '').trim();
  const routePath = String(query.route_path || '').trim();
  const ipAddress = String(query.ip_address || '').trim();
  const rawMethod = String(query.http_method || '').trim().toUpperCase();
  const httpMethod = ALLOWED_METHODS.has(rawMethod) ? rawMethod : '';
  const successFilter = query.success === 'true' || query.success === 'false' ? query.success === 'true' : null;
  const rawErrSource = String(query.source_type || '').trim();
  const errSourceFilter = ALLOWED_ERROR_SOURCES.has(rawErrSource) ? rawErrSource : '';
  const rawErrStatus = String(query.error_status || '').trim().toLowerCase();
  const errStatusFilter = ALLOWED_ERROR_STATUSES.has(rawErrStatus) ? rawErrStatus : '';
  const direction = String(query.direction || '').trim().toLowerCase();

  const auditUserId = toPositiveInt(query.user_id);
  const actorUserId = toPositiveInt(query.actor_user_id);
  const resellerId = toPositiveInt(query.reseller_id);

  // ---- Audit / Security filters ----
  const auditWhere = [];
  const auditParams = [];
  if (fromParsed.value) {
    auditParams.push(fromParsed.value);
    auditWhere.push(`created_at >= $${auditParams.length}::timestamptz`);
  }
  if (toParsed.value) {
    auditParams.push(toParsed.value);
    auditWhere.push(`created_at <= $${auditParams.length}::timestamptz`);
  }
  if (actionType) {
    auditParams.push(`%${escapeLike(actionType)}%`);
    auditWhere.push(`action_type ILIKE $${auditParams.length} ESCAPE '\\'`);
  }
  if (routePath) {
    auditParams.push(`%${escapeLike(routePath)}%`);
    auditWhere.push(`route_path ILIKE $${auditParams.length} ESCAPE '\\'`);
  }
  if (ipAddress) {
    auditParams.push(`%${escapeLike(ipAddress)}%`);
    auditWhere.push(`COALESCE(ip_address, '') ILIKE $${auditParams.length} ESCAPE '\\'`);
  }
  if (httpMethod) {
    auditParams.push(httpMethod);
    auditWhere.push(`UPPER(http_method) = $${auditParams.length}`);
  }
  if (successFilter !== null) {
    auditParams.push(successFilter);
    auditWhere.push(`success = $${auditParams.length}`);
  }
  if (auditUserId) {
    auditParams.push(auditUserId);
    auditWhere.push(`user_id = $${auditParams.length}`);
  } else if (query.user_id && String(query.user_id).trim()) {
    auditParams.push(`%${escapeLike(String(query.user_id).trim())}%`);
    auditWhere.push(`COALESCE(user_name, '') ILIKE $${auditParams.length} ESCAPE '\\'`);
  }
  if (searchText) {
    auditParams.push(`%${escapeLike(searchText)}%`);
    const p = `$${auditParams.length}`;
    auditWhere.push(`(
      COALESCE(user_name, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(role_name, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(action_type, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(route_path, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(error_message, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(ip_address, '') ILIKE ${p} ESCAPE '\\'
    )`);
  }

  // ---- Financial filters ----
  const finWhere = [];
  const finParams = [];
  if (fromParsed.value) {
    finParams.push(fromParsed.value);
    finWhere.push(`l.created_at >= $${finParams.length}::timestamptz`);
  }
  if (toParsed.value) {
    finParams.push(toParsed.value);
    finWhere.push(`l.created_at <= $${finParams.length}::timestamptz`);
  }
  if (actionType) {
    finParams.push(`%${escapeLike(actionType)}%`);
    finWhere.push(`l.action_type ILIKE $${finParams.length} ESCAPE '\\'`);
  }
  if (resellerId) {
    finParams.push(resellerId);
    finWhere.push(`l.reseller_id = $${finParams.length}`);
  } else if (query.reseller_id && String(query.reseller_id).trim()) {
    finParams.push(`%${escapeLike(String(query.reseller_id).trim())}%`);
    finWhere.push(`COALESCE(r.reseller_name, r.company_name, '') ILIKE $${finParams.length} ESCAPE '\\'`);
  }
  if (actorUserId) {
    finParams.push(actorUserId);
    finWhere.push(`l.actor_user_id = $${finParams.length}`);
  } else if (query.actor_user_id && String(query.actor_user_id).trim()) {
    finParams.push(`%${escapeLike(String(query.actor_user_id).trim())}%`);
    finWhere.push(`COALESCE(l.actor_user_name, '') ILIKE $${finParams.length} ESCAPE '\\'`);
  }
  if (direction === 'increase') {
    finWhere.push(`COALESCE(l.amount_delta, 0) >= 0`);
  } else if (direction === 'decrease') {
    finWhere.push(`COALESCE(l.amount_delta, 0) < 0`);
  }
  if (searchText) {
    finParams.push(`%${escapeLike(searchText)}%`);
    const p = `$${finParams.length}`;
    finWhere.push(`(
      COALESCE(r.reseller_name, r.company_name, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(l.actor_user_name, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(l.action_type, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(l.field_name, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(l.note, '') ILIKE ${p} ESCAPE '\\'
    )`);
  }

  // ---- Errors filters ----
  const errWhere = [];
  const errParams = [];
  if (fromParsed.value) {
    errParams.push(fromParsed.value);
    errWhere.push(`created_at >= $${errParams.length}::timestamptz`);
  }
  if (toParsed.value) {
    errParams.push(toParsed.value);
    errWhere.push(`created_at <= $${errParams.length}::timestamptz`);
  }
  if (errSourceFilter) {
    errParams.push(errSourceFilter);
    errWhere.push(`source = $${errParams.length}`);
  }
  if (errStatusFilter) {
    errParams.push(errStatusFilter);
    errWhere.push(`COALESCE(status, 'open') = $${errParams.length}`);
  }
  if (routePath) {
    errParams.push(`%${escapeLike(routePath)}%`);
    errWhere.push(`COALESCE(route_path, '') ILIKE $${errParams.length} ESCAPE '\\'`);
  }
  if (httpMethod) {
    errParams.push(httpMethod);
    errWhere.push(`UPPER(COALESCE(http_method, '')) = $${errParams.length}`);
  }
  if (auditUserId) {
    errParams.push(auditUserId);
    errWhere.push(`user_id = $${errParams.length}`);
  }
  if (searchText) {
    errParams.push(`%${escapeLike(searchText)}%`);
    const p = `$${errParams.length}`;
    errWhere.push(`(
      COALESCE(message, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(route_path, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(source, '') ILIKE ${p} ESCAPE '\\'
    )`);
  }

  return {
    meta: {
      from: query.from || null,
      to: query.to || null,
      search: searchText || null,
      action_type: actionType || null,
      route_path: routePath || null,
      http_method: httpMethod || null,
      success: successFilter,
      source_type: errSourceFilter || null,
      error_status: errStatusFilter || null,
      user_id: query.user_id || null,
      actor_user_id: query.actor_user_id || null,
      reseller_id: query.reseller_id || null,
      ip_address: ipAddress || null,
      direction: direction || null,
    },
    auditWhereSql: auditWhere.length ? `WHERE ${auditWhere.join(' AND ')}` : '',
    auditParams,
    secWhereSql: `WHERE ${[SECURITY_ACTION_SQL, ...auditWhere].join(' AND ')}`,
    secParams: auditParams,
    finWhereSql: finWhere.length ? `WHERE ${finWhere.join(' AND ')}` : '',
    finParams,
    errWhereSql: errWhere.length ? `WHERE ${errWhere.join(' AND ')}` : '',
    errParams,
  };
};

const getSystemLogs = async (req, res) => {
  try {
    if (!resolvePermission(req.user, 'audit.system_logs.view')) {
      return res.status(403).json({ message: 'Access denied: audit.system_logs.view permission required' });
    }

    const built = buildFilters(req.query);
    if (built.error) {
      return res.status(400).json({ message: built.error });
    }

    const limit = Math.min(Math.max(toInt(req.query.limit, 50), 1), 200);
    const defaultPage = Math.max(toInt(req.query.page, 1), 1);
    const auditPage = Math.max(toInt(req.query.audit_page, defaultPage), 1);
    const financialPage = Math.max(toInt(req.query.financial_page, defaultPage), 1);
    const errorsPage = Math.max(toInt(req.query.errors_page, defaultPage), 1);
    const securityPage = Math.max(toInt(req.query.security_page, defaultPage), 1);
    const errorGrouped = String(req.query.error_grouped || '').toLowerCase() === 'true';

    const rawSource = String(req.query.source || 'all').trim().toLowerCase();
    const source = ALLOWED_SOURCES.has(rawSource) ? rawSource : 'all';

    let audit = { total: 0, page: auditPage, totalPages: 0, summary: { total: 0, success_count: 0, failed_count: 0, avg_duration_ms: 0 }, rows: [] };
    let financial = { total: 0, page: financialPage, totalPages: 0, summary: { total: 0, increase_count: 0, decrease_count: 0, net_delta: 0 }, rows: [] };
    let errors = { total: 0, page: errorsPage, totalPages: 0, grouped: errorGrouped, summary: { total: 0, open_count: 0, request_count: 0, uncaught_count: 0, rejection_count: 0, velocity_count: 0, frontend_count: 0 }, rows: [] };
    let security = { total: 0, page: securityPage, totalPages: 0, summary: { total: 0, failed_logins: 0, breakglass_count: 0, denied_401_403: 0, permission_changes: 0 }, rows: [] };

    if (source === 'all' || source === 'audit') {
      try {
        const auditOffset = (auditPage - 1) * limit;
        const auditSummarySql = `
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE success = TRUE)::int AS success_count,
            COUNT(*) FILTER (WHERE success = FALSE)::int AS failed_count,
            COALESCE(ROUND(AVG(duration_ms))::int, 0) AS avg_duration_ms
          FROM audit_logs
          ${built.auditWhereSql}
        `;
        const auditRowsSql = `
          SELECT
            id, created_at, user_id, user_name, role_name, action_type, http_method,
            route_path, response_status, ip_address, duration_ms, success, error_message,
            (request_body IS NOT NULL OR query_params IS NOT NULL OR response_body IS NOT NULL) AS has_payload
          FROM audit_logs
          ${built.auditWhereSql}
          ORDER BY id DESC
          LIMIT $${built.auditParams.length + 1}
          OFFSET $${built.auditParams.length + 2}
        `;
        const [auditSumRes, auditRowsRes] = await Promise.all([
          pool.query(auditSummarySql, built.auditParams),
          pool.query(auditRowsSql, [...built.auditParams, limit, auditOffset]),
        ]);
        const sumRow = auditSumRes.rows[0] || {};
        const total = Number(sumRow.total || 0);
        audit = {
          total,
          page: auditPage,
          totalPages: Math.ceil(total / limit),
          summary: {
            total,
            success_count: Number(sumRow.success_count || 0),
            failed_count: Number(sumRow.failed_count || 0),
            avg_duration_ms: Number(sumRow.avg_duration_ms || 0),
          },
          rows: auditRowsRes.rows,
        };
      } catch (auditError) {
        console.warn('getSystemLogs audit section warning:', auditError.message);
      }
    }

    if (source === 'all' || source === 'security') {
      try {
        const secOffset = (securityPage - 1) * limit;
        const secSummarySql = `
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE action_type LIKE 'LOGIN_FAILED%' OR action_type LIKE 'PARTNER_LOGIN_FAILED%')::int AS failed_logins,
            COUNT(*) FILTER (WHERE action_type = 'BREAKGLASS_LOGIN')::int AS breakglass_count,
            COUNT(*) FILTER (WHERE response_status IN (401, 403))::int AS denied_401_403,
            COUNT(*) FILTER (WHERE action_type LIKE 'PERMISSION_%' OR action_type LIKE 'ROLE_%' OR action_type = 'USER_ROLE_ASSIGNED')::int AS permission_changes
          FROM audit_logs
          ${built.secWhereSql}
        `;
        const secRowsSql = `
          SELECT
            id, created_at, user_id, user_name, role_name, action_type, http_method,
            route_path, response_status, ip_address, duration_ms, success, error_message
          FROM audit_logs
          ${built.secWhereSql}
          ORDER BY id DESC
          LIMIT $${built.secParams.length + 1}
          OFFSET $${built.secParams.length + 2}
        `;
        const [secSumRes, secRowsRes] = await Promise.all([
          pool.query(secSummarySql, built.secParams),
          pool.query(secRowsSql, [...built.secParams, limit, secOffset]),
        ]);
        const sumRow = secSumRes.rows[0] || {};
        const total = Number(sumRow.total || 0);
        security = {
          total,
          page: securityPage,
          totalPages: Math.ceil(total / limit),
          summary: {
            total,
            failed_logins: Number(sumRow.failed_logins || 0),
            breakglass_count: Number(sumRow.breakglass_count || 0),
            denied_401_403: Number(sumRow.denied_401_403 || 0),
            permission_changes: Number(sumRow.permission_changes || 0),
          },
          rows: secRowsRes.rows,
        };
      } catch (secError) {
        console.warn('getSystemLogs security section warning:', secError.message);
      }
    }

    if (source === 'all' || source === 'financial') {
      try {
        const finColumns = await getTableColumns('reseller_financial_audit_logs');
        if (finColumns.size > 0) {
          const finOffset = (financialPage - 1) * limit;
          const col = (name, fallback = 'NULL') => (finColumns.has(name) ? `l.${name}` : fallback);
          const hasDelta = finColumns.has('amount_delta');

          const finSummarySql = `
            SELECT
              COUNT(*)::int AS total,
              ${hasDelta ? 'COUNT(*) FILTER (WHERE COALESCE(l.amount_delta, 0) >= 0)::int' : '0::int'} AS increase_count,
              ${hasDelta ? 'COUNT(*) FILTER (WHERE COALESCE(l.amount_delta, 0) < 0)::int' : '0::int'} AS decrease_count,
              ${hasDelta ? 'COALESCE(SUM(l.amount_delta), 0)::numeric(14,2)' : '0::numeric(14,2)'} AS net_delta
            FROM reseller_financial_audit_logs l
            LEFT JOIN resellers r ON r.id = l.reseller_id
            ${built.finWhereSql}
          `;
          const finRowsSql = `
            SELECT
              ${col('id', 'NULL')} AS id,
              ${col('created_at', 'NULL')} AS created_at,
              ${col('reseller_id', 'NULL')} AS reseller_id,
              COALESCE(r.reseller_name, r.company_name) AS reseller_name,
              ${col('actor_user_id', 'NULL')} AS actor_user_id,
              ${col('actor_user_name', 'NULL')} AS actor_user_name,
              ${col('actor_role', 'NULL')} AS actor_role,
              ${col('action_type', 'NULL')} AS action_type,
              ${col('field_name', 'NULL')} AS field_name,
              ${col('old_value', 'NULL')} AS old_value,
              ${col('new_value', 'NULL')} AS new_value,
              ${col('amount_delta', 'NULL')} AS amount_delta,
              ${col('note', 'NULL')} AS note
            FROM reseller_financial_audit_logs l
            LEFT JOIN resellers r ON r.id = l.reseller_id
            ${built.finWhereSql}
            ORDER BY ${finColumns.has('id') ? 'l.id' : 'l.created_at'} DESC
            LIMIT $${built.finParams.length + 1}
            OFFSET $${built.finParams.length + 2}
          `;
          const [finSumRes, finRowsRes] = await Promise.all([
            pool.query(finSummarySql, built.finParams),
            pool.query(finRowsSql, [...built.finParams, limit, finOffset]),
          ]);
          const sumRow = finSumRes.rows[0] || {};
          const total = Number(sumRow.total || 0);
          financial = {
            total,
            page: financialPage,
            totalPages: Math.ceil(total / limit),
            summary: {
              total,
              increase_count: Number(sumRow.increase_count || 0),
              decrease_count: Number(sumRow.decrease_count || 0),
              net_delta: Number(sumRow.net_delta || 0),
            },
            rows: finRowsRes.rows,
          };
        }
      } catch (finError) {
        console.warn('getSystemLogs financial section warning:', finError.message);
      }
    }

    if (source === 'all' || source === 'errors') {
      try {
        const errOffset = (errorsPage - 1) * limit;
        const errColumns = await getTableColumns('app_errors');
        const hasStatus = errColumns.has('status');
        const errSummarySql = `
          SELECT
            COUNT(*)::int AS total,
            ${hasStatus ? "COUNT(*) FILTER (WHERE COALESCE(status, 'open') = 'open')::int" : 'COUNT(*)::int'} AS open_count,
            COUNT(*) FILTER (WHERE source = 'request')::int AS request_count,
            COUNT(*) FILTER (WHERE source = 'uncaughtException')::int AS uncaught_count,
            COUNT(*) FILTER (WHERE source = 'unhandledRejection')::int AS rejection_count,
            COUNT(*) FILTER (WHERE source = 'velocity-alert')::int AS velocity_count,
            COUNT(*) FILTER (WHERE source = 'frontend')::int AS frontend_count
          FROM app_errors
          ${built.errWhereSql}
        `;

        if (errorGrouped) {
          const groupCountSql = `
            SELECT COUNT(*)::int AS total FROM (
              SELECT 1
              FROM app_errors
              ${built.errWhereSql}
              GROUP BY source, COALESCE(route_path, ''), COALESCE(message, '')
            ) g
          `;
          const groupRowsSql = `
            SELECT
              MAX(id)::bigint AS id,
              COUNT(*)::int AS occurrence_count,
              MIN(created_at) AS first_seen,
              MAX(created_at) AS created_at,
              source,
              COALESCE(route_path, '') AS route_path,
              MAX(http_method) AS http_method,
              MAX(user_id) AS user_id,
              COALESCE(message, '') AS message,
              MAX(stack) AS stack,
              ${hasStatus ? "CASE WHEN BOOL_OR(COALESCE(status, 'open') = 'open') THEN 'open' ELSE MAX(status) END" : "'open'"} AS status
            FROM app_errors
            ${built.errWhereSql}
            GROUP BY source, COALESCE(route_path, ''), COALESCE(message, '')
            ORDER BY MAX(id) DESC
            LIMIT $${built.errParams.length + 1}
            OFFSET $${built.errParams.length + 2}
          `;
          const [errSumRes, grpCountRes, grpRowsRes] = await Promise.all([
            pool.query(errSummarySql, built.errParams),
            pool.query(groupCountSql, built.errParams),
            pool.query(groupRowsSql, [...built.errParams, limit, errOffset]),
          ]);
          const sumRow = errSumRes.rows[0] || {};
          const grpTotal = Number(grpCountRes.rows[0]?.total || 0);
          errors = {
            total: grpTotal,
            page: errorsPage,
            totalPages: Math.ceil(grpTotal / limit),
            grouped: true,
            summary: {
              total: Number(sumRow.total || 0),
              open_count: Number(sumRow.open_count || 0),
              request_count: Number(sumRow.request_count || 0),
              uncaught_count: Number(sumRow.uncaught_count || 0),
              rejection_count: Number(sumRow.rejection_count || 0),
              velocity_count: Number(sumRow.velocity_count || 0),
              frontend_count: Number(sumRow.frontend_count || 0),
            },
            rows: grpRowsRes.rows,
          };
        } else {
          const errRowsSql = `
            SELECT
              id, created_at, source, message, stack, route_path, http_method, user_id,
              ${hasStatus ? "COALESCE(status, 'open')" : "'open'"} AS status,
              ${errColumns.has('resolved_by_name') ? 'resolved_by_name' : 'NULL AS resolved_by_name'},
              ${errColumns.has('resolved_at') ? 'resolved_at' : 'NULL AS resolved_at'},
              ${errColumns.has('resolution_note') ? 'resolution_note' : 'NULL AS resolution_note'}
            FROM app_errors
            ${built.errWhereSql}
            ORDER BY id DESC
            LIMIT $${built.errParams.length + 1}
            OFFSET $${built.errParams.length + 2}
          `;
          const [errSumRes, errRowsRes] = await Promise.all([
            pool.query(errSummarySql, built.errParams),
            pool.query(errRowsSql, [...built.errParams, limit, errOffset]),
          ]);
          const sumRow = errSumRes.rows[0] || {};
          const total = Number(sumRow.total || 0);
          errors = {
            total,
            page: errorsPage,
            totalPages: Math.ceil(total / limit),
            grouped: false,
            summary: {
              total,
              open_count: Number(sumRow.open_count || 0),
              request_count: Number(sumRow.request_count || 0),
              uncaught_count: Number(sumRow.uncaught_count || 0),
              rejection_count: Number(sumRow.rejection_count || 0),
              velocity_count: Number(sumRow.velocity_count || 0),
              frontend_count: Number(sumRow.frontend_count || 0),
            },
            rows: errRowsRes.rows,
          };
        }
      } catch (errError) {
        console.warn('getSystemLogs errors section warning:', errError.message);
      }
    }

    return res.json({
      source,
      limit,
      page: defaultPage,
      pages: {
        audit: auditPage,
        financial: financialPage,
        errors: errorsPage,
        security: securityPage,
      },
      webhook_configured: Boolean(String(process.env.MONITOR_WEBHOOK_URL || '').trim()),
      filters: built.meta,
      audit,
      security,
      financial,
      errors,
    });
  } catch (error) {
    console.error('getSystemLogs error:', error);
    return res.status(500).json({ message: 'Failed to fetch system logs' });
  }
};

const getAuditLogDetail = async (req, res) => {
  try {
    if (!resolvePermission(req.user, 'audit.system_logs.view')) {
      return res.status(403).json({ message: 'Access denied: audit.system_logs.view permission required' });
    }
    const id = toPositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'Invalid audit log id' });
    }
    const result = await pool.query(
      `SELECT
         id, created_at, user_id, user_name, role_name, action_type, http_method,
         route_path, query_params, request_body, response_status, response_body,
         ip_address, user_agent, duration_ms, success, error_message
       FROM audit_logs
       WHERE id = $1`,
      [id],
    );
    if (!result.rows.length) {
      return res.status(404).json({ message: 'Audit log not found' });
    }
    return res.json(result.rows[0]);
  } catch (error) {
    console.error('getAuditLogDetail error:', error);
    return res.status(500).json({ message: 'Failed to fetch audit log detail' });
  }
};

const updateErrorStatus = async (req, res) => {
  try {
    if (!resolvePermission(req.user, 'audit.system_logs.view')) {
      return res.status(403).json({ message: 'Access denied: audit.system_logs.view permission required' });
    }
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ message: 'Invalid error id' });

    const nextStatus = String(req.body?.status || '').trim().toLowerCase();
    if (!ALLOWED_ERROR_STATUSES.has(nextStatus)) {
      return res.status(400).json({ message: 'status must be open, resolved, or ignored' });
    }
    const note = req.body?.resolution_note ? String(req.body.resolution_note).trim().slice(0, 500) : null;
    const resolveSimilar = Boolean(req.body?.resolve_similar);

    const targetRes = await pool.query(
      `SELECT id, source, COALESCE(route_path, '') AS route_path, COALESCE(message, '') AS message FROM app_errors WHERE id = $1`,
      [id],
    );
    if (!targetRes.rows.length) {
      return res.status(404).json({ message: 'Error log not found' });
    }
    const target = targetRes.rows[0];
    const actorId = req.user?.id || null;
    const actorName = req.user?.full_name || req.user?.name || req.user?.username || null;
    const resolvedAt = nextStatus === 'open' ? null : new Date().toISOString();

    let updatedCount = 0;
    if (resolveSimilar) {
      const upd = await pool.query(
        `UPDATE app_errors
            SET status = $1,
                resolved_by = $2,
                resolved_by_name = $3,
                resolved_at = $4::timestamptz,
                resolution_note = $5
          WHERE source = $6
            AND COALESCE(route_path, '') = $7
            AND COALESCE(message, '') = $8`,
        [
          nextStatus,
          nextStatus === 'open' ? null : actorId,
          nextStatus === 'open' ? null : actorName,
          resolvedAt,
          nextStatus === 'open' ? null : note,
          target.source,
          target.route_path,
          target.message,
        ],
      );
      updatedCount = upd.rowCount || 0;
    } else {
      const upd = await pool.query(
        `UPDATE app_errors
            SET status = $1,
                resolved_by = $2,
                resolved_by_name = $3,
                resolved_at = $4::timestamptz,
                resolution_note = $5
          WHERE id = $6`,
        [
          nextStatus,
          nextStatus === 'open' ? null : actorId,
          nextStatus === 'open' ? null : actorName,
          resolvedAt,
          nextStatus === 'open' ? null : note,
          id,
        ],
      );
      updatedCount = upd.rowCount || 0;
    }

    if (res.locals) res.locals.auditAction = `ERROR_${nextStatus.toUpperCase()}`;
    return res.json({ updated: updatedCount, status: nextStatus });
  } catch (error) {
    console.error('updateErrorStatus error:', error);
    return res.status(500).json({ message: 'Failed to update error status' });
  }
};

const getSystemAnalytics = async (req, res) => {
  try {
    if (!resolvePermission(req.user, 'audit.system_logs.view')) {
      return res.status(403).json({ message: 'Access denied: audit.system_logs.view permission required' });
    }
    const hours = Math.min(Math.max(toInt(req.query.hours, 24), 1), 168);

    const [failedRoutes, slowRoutes, suspiciousIps, hourlyAudit, hourlyErrors] = await Promise.all([
      pool.query(
        `SELECT
           route_path,
           http_method,
           COUNT(*)::int AS fail_count,
           COUNT(*) FILTER (WHERE response_status >= 500)::int AS server_error_count,
           COALESCE(ROUND(AVG(duration_ms))::int, 0) AS avg_ms
         FROM audit_logs
         WHERE created_at >= NOW() - ($1 || ' hours')::interval
           AND success = FALSE
         GROUP BY route_path, http_method
         ORDER BY fail_count DESC
         LIMIT 8`,
        [hours],
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT
           route_path,
           http_method,
           COUNT(*)::int AS hits,
           COALESCE(ROUND(AVG(duration_ms))::int, 0) AS avg_ms,
           COALESCE(MAX(duration_ms)::int, 0) AS max_ms
         FROM audit_logs
         WHERE created_at >= NOW() - ($1 || ' hours')::interval
         GROUP BY route_path, http_method
         HAVING AVG(duration_ms) > 0
         ORDER BY avg_ms DESC
         LIMIT 8`,
        [hours],
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT
           COALESCE(ip_address, 'unknown') AS ip_address,
           COUNT(*)::int AS fail_count,
           COUNT(DISTINCT user_id)::int AS distinct_users,
           MAX(created_at) AS last_seen
         FROM audit_logs
         WHERE created_at >= NOW() - ($1 || ' hours')::interval
           AND (response_status IN (401, 403) OR action_type LIKE 'LOGIN_FAILED%' OR action_type LIKE 'PARTNER_LOGIN_FAILED%')
         GROUP BY COALESCE(ip_address, 'unknown')
         ORDER BY fail_count DESC
         LIMIT 8`,
        [hours],
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT
           TO_CHAR(date_trunc('hour', created_at), 'YYYY-MM-DD HH24:00') AS hour_bucket,
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE success = FALSE)::int AS failed
         FROM audit_logs
         WHERE created_at >= NOW() - ($1 || ' hours')::interval
         GROUP BY 1
         ORDER BY 1 ASC`,
        [hours],
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT
           TO_CHAR(date_trunc('hour', created_at), 'YYYY-MM-DD HH24:00') AS hour_bucket,
           COUNT(*)::int AS errors
         FROM app_errors
         WHERE created_at >= NOW() - ($1 || ' hours')::interval
         GROUP BY 1
         ORDER BY 1 ASC`,
        [hours],
      ).catch(() => ({ rows: [] })),
    ]);

    const hourMap = new Map();
    for (const r of hourlyAudit.rows) {
      hourMap.set(r.hour_bucket, { hour: r.hour_bucket, audit_total: r.total, audit_failed: r.failed, errors: 0 });
    }
    for (const r of hourlyErrors.rows) {
      const existing = hourMap.get(r.hour_bucket) || { hour: r.hour_bucket, audit_total: 0, audit_failed: 0, errors: 0 };
      existing.errors = r.errors;
      hourMap.set(r.hour_bucket, existing);
    }

    return res.json({
      hours,
      webhook_configured: Boolean(String(process.env.MONITOR_WEBHOOK_URL || '').trim()),
      top_failed_routes: failedRoutes.rows,
      top_slow_routes: slowRoutes.rows,
      top_suspicious_ips: suspiciousIps.rows,
      hourly_series: Array.from(hourMap.values()).sort((a, b) => a.hour.localeCompare(b.hour)),
    });
  } catch (error) {
    console.error('getSystemAnalytics error:', error);
    return res.status(500).json({ message: 'Failed to load analytics' });
  }
};

const exportSystemLogsData = async (req, res) => {
  try {
    if (!resolvePermission(req.user, 'audit.system_logs.view')) {
      return res.status(403).json({ message: 'Access denied: audit.system_logs.view permission required' });
    }
    const built = buildFilters(req.query);
    if (built.error) {
      return res.status(400).json({ message: built.error });
    }

    const rawSource = String(req.query.source || 'all').trim().toLowerCase();
    const source = ALLOWED_SOURCES.has(rawSource) ? rawSource : 'all';
    const maxRows = Math.min(Math.max(toInt(req.query.max_rows, 5000), 1), 5000);

    const out = { audit: [], security: [], financial: [], errors: [] };

    if (source === 'all' || source === 'audit') {
      const r = await pool.query(
        `SELECT id, created_at, user_id, user_name, role_name, action_type, http_method, route_path, response_status, duration_ms, ip_address, success, error_message
         FROM audit_logs ${built.auditWhereSql}
         ORDER BY id DESC LIMIT $${built.auditParams.length + 1}`,
        [...built.auditParams, maxRows],
      ).catch(() => ({ rows: [] }));
      out.audit = r.rows;
    }

    if (source === 'all' || source === 'security') {
      const r = await pool.query(
        `SELECT id, created_at, user_id, user_name, role_name, action_type, http_method, route_path, response_status, duration_ms, ip_address, success, error_message
         FROM audit_logs ${built.secWhereSql}
         ORDER BY id DESC LIMIT $${built.secParams.length + 1}`,
        [...built.secParams, maxRows],
      ).catch(() => ({ rows: [] }));
      out.security = r.rows;
    }

    if (source === 'all' || source === 'financial') {
      const finColumns = await getTableColumns('reseller_financial_audit_logs').catch(() => new Set());
      if (finColumns.size > 0) {
        const col = (name, fallback = 'NULL') => (finColumns.has(name) ? `l.${name}` : fallback);
        const r = await pool.query(
          `SELECT
             ${col('id', 'NULL')} AS id,
             ${col('created_at', 'NULL')} AS created_at,
             ${col('reseller_id', 'NULL')} AS reseller_id,
             COALESCE(r.reseller_name, r.company_name) AS reseller_name,
             ${col('actor_user_id', 'NULL')} AS actor_user_id,
             ${col('actor_user_name', 'NULL')} AS actor_user_name,
             ${col('actor_role', 'NULL')} AS actor_role,
             ${col('action_type', 'NULL')} AS action_type,
             ${col('field_name', 'NULL')} AS field_name,
             ${col('old_value', 'NULL')} AS old_value,
             ${col('new_value', 'NULL')} AS new_value,
             ${col('amount_delta', 'NULL')} AS amount_delta,
             ${col('note', 'NULL')} AS note
           FROM reseller_financial_audit_logs l
           LEFT JOIN resellers r ON r.id = l.reseller_id
           ${built.finWhereSql}
           ORDER BY ${finColumns.has('id') ? 'l.id' : 'l.created_at'} DESC
           LIMIT $${built.finParams.length + 1}`,
          [...built.finParams, maxRows],
        ).catch(() => ({ rows: [] }));
        out.financial = r.rows;
      }
    }

    if (source === 'all' || source === 'errors') {
      const errColumns = await getTableColumns('app_errors').catch(() => new Set());
      const hasStatus = errColumns.has('status');
      const r = await pool.query(
        `SELECT id, created_at, source, message, stack, route_path, http_method, user_id,
                ${hasStatus ? "COALESCE(status, 'open')" : "'open'"} AS status,
                ${errColumns.has('resolved_by_name') ? 'resolved_by_name' : 'NULL AS resolved_by_name'},
                ${errColumns.has('resolved_at') ? 'resolved_at' : 'NULL AS resolved_at'},
                ${errColumns.has('resolution_note') ? 'resolution_note' : 'NULL AS resolution_note'}
         FROM app_errors ${built.errWhereSql}
         ORDER BY id DESC LIMIT $${built.errParams.length + 1}`,
        [...built.errParams, maxRows],
      ).catch(() => ({ rows: [] }));
      out.errors = r.rows;
    }

    return res.json({ source, max_rows: maxRows, ...out });
  } catch (error) {
    console.error('exportSystemLogsData error:', error);
    return res.status(500).json({ message: 'Failed to export logs' });
  }
};

const reportClientError = async (req, res) => {
  try {
    const message = String(req.body?.message || '').trim().slice(0, 1500);
    const stack = String(req.body?.stack || '').trim().slice(0, 4500);
    const routePath = String(req.body?.route_path || req.body?.url || '').trim().slice(0, 500);
    if (!message) {
      return res.status(400).json({ message: 'Error message is required' });
    }
    const err = new Error(message);
    if (stack) err.stack = stack;
    await Promise.resolve(
      logAppError('frontend', err, {
        routePath: routePath || null,
        httpMethod: 'CLIENT',
        userId: req.user?.id || null,
      }),
    );
    return res.status(201).json({ recorded: true });
  } catch (error) {
    console.error('reportClientError error:', error);
    return res.status(500).json({ message: 'Failed to record client error' });
  }
};

module.exports = {
  getSystemLogs,
  getAuditLogDetail,
  updateErrorStatus,
  getSystemAnalytics,
  exportSystemLogsData,
  reportClientError,
};
