const pool = require('../utilities/db');
const { success, fail, serverError } = require('../utilities/apiResponse');
const { isFieldTechnician } = require('../middleware/technicianScope');
const { resolveSupportOffice, appendSupportOfficeScope } = require('../middleware/supportOfficeScope');
const { normalizeOfficeName, BRANCHES } = require('../constants/branches');
const { assignedToUserSql, parseTechnicianIds } = require('../utilities/supportAssigneeSql');
const {
  getDhakaMonth,
  getDhakaToday,
  validMonth,
  buildHeatmapMatrix,
  buildRepeatSupportReport,
} = require('../utilities/supportAnalyticsUtils');
const {
  buildTicketsWorkbook,
  buildRegisterWorkbook,
  buildHeatmapWorkbook,
  buildRepeatSupportWorkbook,
  buildVerificationAnalyticsWorkbook,
} = require('../utilities/supportExcelBuilder');
const { buildReportQuery } = require('./supportReportController');

const sendWorkbook = async (res, workbook, filename) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
  await workbook.xlsx.write(res);
  res.end();
};

const fetchAuthorizedOffices = (req) => {
  const scope = req.supportOfficeScope || resolveSupportOffice(req.user);
  if (!scope) return [];
  if (scope.isHeadOffice) return BRANCHES.map((b) => ({ name: b.name, code: b.code, displayName: b.code === 'CO' ? 'Head Office (Corporate Office)' : b.name }));
  const matched = BRANCHES.find((b) => b.name === scope.office);
  return [{ name: scope.office, code: matched?.code || 'BR', displayName: scope.office }];
};

const fetchMissingUserNames = async (tickets = [], knownMap = new Map()) => {
  const missingIds = new Set();
  for (const t of tickets) {
    for (const id of parseTechnicianIds(t)) {
      if (!knownMap.has(id)) missingIds.add(id);
    }
  }
  if (!missingIds.size) return knownMap;
  const result = await pool.query(
    `SELECT id, full_name FROM users WHERE id = ANY($1::int[])`,
    [Array.from(missingIds)]
  );
  const merged = new Map(knownMap);
  for (const row of result.rows || []) {
    merged.set(Number(row.id), row.full_name);
  }
  return merged;
};

const resolveHeatmapData = async (req) => {
  const fromDate = String(req.query.fromDate || '').trim();
  const toDate = String(req.query.toDate || '').trim();
  const requestedDay = String(req.query.day || '').trim();
  const month = String(req.query.month || '').trim();
  const validDate = (value) => {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return false;
    const [, y, m, d] = match.map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return y >= 1900 && y <= 9999
      && date.getUTCFullYear() === y
      && date.getUTCMonth() + 1 === m
      && date.getUTCDate() === d;
  };

  let periodFrom;
  let periodTo;
  let periodType;
  if (fromDate || toDate) {
    if (!fromDate || !toDate) return { error: 'Both fromDate and toDate are required.' };
    if (!validDate(fromDate)) return { error: 'A valid fromDate is required (YYYY-MM-DD).' };
    if (!validDate(toDate)) return { error: 'A valid toDate is required (YYYY-MM-DD).' };
    if (fromDate > toDate) return { error: 'fromDate cannot be after toDate.' };
    periodFrom = fromDate;
    periodTo = toDate;
    periodType = 'range';
  } else if (requestedDay) {
    if (!validDate(requestedDay)) return { error: 'A valid day is required (YYYY-MM-DD).' };
    if (month && (!validMonth(month) || month !== requestedDay.slice(0, 7))) {
      return { error: 'The selected day must belong to the selected month.' };
    }
    periodFrom = requestedDay;
    periodTo = requestedDay;
    periodType = 'day';
  } else if (month) {
    if (!validMonth(month)) return { error: 'A valid month is required (YYYY-MM).' };
    const [y, m] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    periodFrom = `${month}-01`;
    periodTo = `${month}-${String(lastDay).padStart(2, '0')}`;
    periodType = 'month';
  } else {
    const today = getDhakaToday();
    periodFrom = `${today.slice(0, 7)}-01`;
    periodTo = today;
    periodType = 'range';
  }

  const periodMonth = periodFrom.slice(0, 7);
  const officeScope = req.supportOfficeScope || resolveSupportOffice(req.user);
  if (!officeScope) return { error: 'Your work location is not configured for support ticket access.', status: 403 };

  const requestedOffice = String(req.query.office || '').trim();
  const normalizedOffice = requestedOffice && requestedOffice !== 'All' ? normalizeOfficeName(requestedOffice) : '';

  const params = periodType === 'range'
    ? [periodFrom, periodTo]
    : periodType === 'day'
      ? [periodMonth, periodFrom]
      : [periodMonth];
  const where = periodType === 'range'
    ? [
      `t.created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dhaka')`,
      `t.created_at < (($2::date + INTERVAL '1 day')::timestamp AT TIME ZONE 'Asia/Dhaka')`,
      `t.status IN ('closed', 'resolved')`,
    ]
    : periodType === 'day'
      ? [
        `t.created_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dhaka')`,
        `t.created_at < (($2::date + INTERVAL '1 day')::timestamp AT TIME ZONE 'Asia/Dhaka')`,
        `t.status IN ('closed', 'resolved')`,
      ]
      : [
        `t.created_at >= (($1 || '-01')::date::timestamp AT TIME ZONE 'Asia/Dhaka')`,
        `t.created_at < ((($1 || '-01')::date + INTERVAL '1 month')::timestamp AT TIME ZONE 'Asia/Dhaka')`,
        `t.status IN ('closed', 'resolved')`,
      ];
  appendSupportOfficeScope(where, params, officeScope, 't');

  if (normalizedOffice) {
    params.push(normalizedOffice);
    where.push(`(t.office_name = $${params.length} OR t.zone = $${params.length})`);
  }

  if (isFieldTechnician(req.user) && req.user?.id) {
    params.push(Number(req.user.id));
    where.push(assignedToUserSql('t', `$${params.length}`));
  }

  const techParams = [];
  let techWhere = `LOWER(u.status)='active' AND (LOWER(TRIM(u.role))='technician' OR LOWER(r.name)='technician')`;
  if (normalizedOffice) {
    techParams.push(normalizedOffice);
    techWhere += ` AND LOWER(TRIM(COALESCE(u.work_location, 'Corporate Office'))) = LOWER(TRIM($1))`;
  } else if (!officeScope.isHeadOffice) {
    techParams.push(officeScope.office);
    techWhere += ` AND LOWER(TRIM(COALESCE(u.work_location, 'Corporate Office'))) = LOWER(TRIM($1))`;
  }

  // Branch technician counts for tabs (authorized offices only)
  const branchCountParams = [];
  let branchCountWhere = `LOWER(u.status)='active' AND (LOWER(TRIM(u.role))='technician' OR LOWER(r.name)='technician')`;
  if (!officeScope.isHeadOffice) {
    branchCountParams.push(officeScope.office);
    branchCountWhere += ` AND LOWER(TRIM(COALESCE(u.work_location, 'Corporate Office'))) = LOWER(TRIM($1))`;
  }

  const [ticketsRes, categoriesRes, techniciansRes, branchCountsRes] = await Promise.all([
    pool.query(
      `SELECT t.id, t.category_id, t.assigned_to, t.additional_technician_ids,
              t.office_name, t.created_at, t.opened_at, t.resolved_at, t.closed_at,
              au.full_name AS assigned_to_name,
              COALESCE(NULLIF(BTRIM(cat.name_bn), ''), NULLIF(BTRIM(cat.name), ''), 'Uncategorized') AS category_name
       FROM support_tickets t
       LEFT JOIN support_categories cat ON cat.id = t.category_id
       LEFT JOIN users au ON au.id = t.assigned_to
       WHERE ${where.join(' AND ')}`,
      params
    ),
    pool.query(`SELECT id, name, name_bn, sort_order FROM support_categories WHERE is_active = TRUE ORDER BY sort_order, name`),
    pool.query(
      `SELECT u.id, u.full_name, u.work_location FROM users u LEFT JOIN roles r ON u.role_id = r.id WHERE ${techWhere} ORDER BY u.full_name`,
      techParams
    ),
    pool.query(
      `SELECT COALESCE(NULLIF(TRIM(u.work_location), ''), 'Corporate Office') AS office_name, COUNT(*)::int AS count
       FROM users u LEFT JOIN roles r ON u.role_id = r.id
       WHERE ${branchCountWhere}
       GROUP BY 1`,
      branchCountParams
    ),
  ]);

  const knownTechNames = new Map((techniciansRes.rows || []).map((t) => [Number(t.id), t.full_name]));
  const allUserNames = await fetchMissingUserNames(ticketsRes.rows, knownTechNames);
  const enrichedTickets = (ticketsRes.rows || []).map((t) => ({ ...t, _techNames: allUserNames }));

  const heatmap = buildHeatmapMatrix({
    tickets: enrichedTickets,
    categories: categoriesRes.rows,
    technicians: techniciansRes.rows,
    month: periodMonth,
  });

  const countByOffice = new Map();
  for (const row of branchCountsRes.rows || []) {
    const norm = normalizeOfficeName(row.office_name);
    countByOffice.set(norm, (countByOffice.get(norm) || 0) + Number(row.count || 0));
  }

  const branches = fetchAuthorizedOffices(req).map((b) => ({
    ...b,
    technicianCount: countByOffice.get(b.name) || 0,
  }));

  return {
    data: {
      ...heatmap,
      office: normalizedOffice || 'All',
      month: periodMonth,
      fromDate: periodFrom,
      toDate: periodTo,
      periodLabel: periodType === 'range' && periodFrom !== periodTo
        ? `${periodFrom} to ${periodTo}`
        : periodFrom,
      periodType,
      branches,
      canViewAllBranches: Boolean(officeScope.isHeadOffice),
    },
  };
};

const getTechnicianHeatmap = async (req, res) => {
  try {
    const result = await resolveHeatmapData(req);
    if (result.error) return fail(res, result.error, result.status || 400);
    return success(res, result.data);
  } catch (error) {
    return serverError(res, error);
  }
};

const exportTechnicianHeatmap = async (req, res) => {
  try {
    const result = await resolveHeatmapData(req);
    if (result.error) return fail(res, result.error, result.status || 400);
    const officeLabel = result.data.office === 'All' ? 'All Branches' : result.data.office;
    const wb = await buildHeatmapWorkbook(result.data, officeLabel);
    const period = result.data.fromDate && result.data.toDate
      ? `${result.data.fromDate}-to-${result.data.toDate}`
      : result.data.month;
    await sendWorkbook(res, wb, `technician-heatmap-${period}-${getDhakaToday()}.xlsx`);
  } catch (error) {
    return serverError(res, error);
  }
};

const resolveRepeatSupportData = async (req) => {
  const month = String(req.query.month || getDhakaMonth()).trim();
  if (!validMonth(month)) return { error: 'A valid month is required (YYYY-MM).' };
  const officeScope = req.supportOfficeScope || resolveSupportOffice(req.user);
  if (!officeScope) return { error: 'Your work location is not configured for support ticket access.', status: 403 };

  const requestedOffice = String(req.query.office || '').trim();
  const normalizedOffice = requestedOffice && requestedOffice !== 'All' ? normalizeOfficeName(requestedOffice) : '';
  const categoryId = String(req.query.category || req.query.category_id || '').trim();
  const technicianId = String(req.query.technician || '').trim();

  const where = [
    `t.created_at >= (($1 || '-01')::date::timestamp AT TIME ZONE 'Asia/Dhaka')`,
    `t.created_at < ((($1 || '-01')::date + INTERVAL '1 month')::timestamp AT TIME ZONE 'Asia/Dhaka')`,
    `t.status <> 'cancelled'`,
  ];
  const params = [month];
  appendSupportOfficeScope(where, params, officeScope, 't');

  if (normalizedOffice) {
    params.push(normalizedOffice);
    where.push(`(t.office_name = $${params.length} OR t.zone = $${params.length})`);
  }
  if (categoryId) {
    if (!/^\d+$/.test(categoryId)) return { error: 'Invalid category filter.' };
    params.push(Number(categoryId));
    where.push(`t.category_id = $${params.length}`);
  }
  if (technicianId) {
    if (!/^\d+$/.test(technicianId)) return { error: 'Invalid technician filter.' };
    params.push(Number(technicianId));
    where.push(assignedToUserSql('t', `$${params.length}`));
  }
  if (isFieldTechnician(req.user) && req.user?.id) {
    params.push(Number(req.user.id));
    where.push(assignedToUserSql('t', `$${params.length}`));
  }

  const [ticketsRes, categoriesRes, techniciansRes] = await Promise.all([
    pool.query(
      `SELECT t.id, t.ticket_no, t.status, t.category_id, t.assigned_to, t.additional_technician_ids,
              t.office_name, t.subject, t.description, t.resolution_note,
              t.is_on_call, t.is_priority_user, t.is_vip_user,
              t.created_at, t.opened_at, t.resolved_at, t.closed_at,
              TO_CHAR(t.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS created_date,
              COALESCE(NULLIF(BTRIM(t.customer_snapshot->>'pppoe_username'), ''), NULLIF(BTRIM(c.pppoe_username), '')) AS user_id,
              COALESCE(NULLIF(BTRIM(t.customer_snapshot->>'name'), ''), NULLIF(BTRIM(t.customer_snapshot->>'pppoe_username'), ''), NULLIF(BTRIM(c.pppoe_username), '')) AS customer_name,
              COALESCE(NULLIF(BTRIM(t.customer_snapshot->>'phone'), ''), NULLIF(BTRIM(c.manual_phone), ''), NULLIF(BTRIM(c.phone), '')) AS phone,
              au.full_name AS assigned_to_name,
              COALESCE(NULLIF(BTRIM(cat.name_bn), ''), NULLIF(BTRIM(cat.name), ''), 'Uncategorized') AS category_name
       FROM support_tickets t
       LEFT JOIN network_customers c ON c.id = t.customer_id
       LEFT JOIN support_categories cat ON cat.id = t.category_id
       LEFT JOIN users au ON au.id = t.assigned_to
       WHERE ${where.join(' AND ')}
       ORDER BY t.created_at ASC, t.id ASC`,
      params
    ),
    pool.query(`SELECT id, name, name_bn FROM support_categories WHERE is_active = TRUE ORDER BY sort_order, name`),
    pool.query(`SELECT u.id, u.full_name FROM users u LEFT JOIN roles r ON u.role_id = r.id WHERE LOWER(u.status)='active' AND (LOWER(TRIM(u.role))='technician' OR LOWER(r.name)='technician') ORDER BY u.full_name`),
  ]);

  const baseTechNameById = new Map((techniciansRes.rows || []).map((t) => [Number(t.id), t.full_name]));
  const techNameById = await fetchMissingUserNames(ticketsRes.rows, baseTechNameById);
  const report = buildRepeatSupportReport({
    tickets: ticketsRes.rows,
    month,
    techNameById,
  });

  return {
    data: {
      ...report,
      office: normalizedOffice || 'All',
      branches: fetchAuthorizedOffices(req),
      canViewAllBranches: Boolean(officeScope.isHeadOffice),
      categories: categoriesRes.rows.filter((c) => !['qc_support', 'on_call_support'].includes(String(c.name || '').toLowerCase())),
      technicians: techniciansRes.rows,
    },
  };
};

const getRepeatSupportReport = async (req, res) => {
  try {
    const result = await resolveRepeatSupportData(req);
    if (result.error) return fail(res, result.error, result.status || 400);
    return success(res, result.data);
  } catch (error) {
    return serverError(res, error);
  }
};

const exportRepeatSupportReport = async (req, res) => {
  try {
    const result = await resolveRepeatSupportData(req);
    if (result.error) return fail(res, result.error, result.status || 400);
    const officeLabel = result.data.office === 'All' ? 'All Branches' : result.data.office;
    const wb = await buildRepeatSupportWorkbook(result.data, officeLabel);
    await sendWorkbook(res, wb, `repeat-support-report-${result.data.month}-${getDhakaToday()}.xlsx`);
  } catch (error) {
    return serverError(res, error);
  }
};

const exportTechnicianRegister = async (req, res) => {
  try {
    // Allow exporting up to 5000 rows matching active filters
    req.query.page = '1';
    req.query.limit = '200';
    const query = buildReportQuery(req);
    if (query.error) return fail(res, query.error, 400);

    // Override LIMIT to 5000 safely
    const unlimitedSql = query.rowsSql.replace(/LIMIT\s+\$\d+\s+OFFSET\s+\$\d+/i, 'LIMIT 5000 OFFSET 0');
    const [summaryResult, rowsResult] = await Promise.all([
      pool.query(query.summarySql, query.params),
      pool.query(unlimitedSql, query.params),
    ]);

    const wb = await buildRegisterWorkbook({
      month: query.month,
      day: query.day || '',
      fromDate: query.fromDate,
      toDate: query.toDate,
      periodType: query.periodType,
      summary: {
        tickets: Number(summaryResult.rows[0]?.tickets || 0),
        uniqueUsers: Number(summaryResult.rows[0]?.unique_users || 0),
        technicians: Number(summaryResult.rows[0]?.technicians || 0),
      },
      rows: rowsResult.rows,
    });
    const period = query.periodType === 'range'
      ? `${query.fromDate}_to_${query.toDate}`
      : (query.day || query.month);
    await sendWorkbook(res, wb, `technician-support-register-${period}-${getDhakaToday()}.xlsx`);
  } catch (error) {
    return serverError(res, error);
  }
};

const exportTicketsExcel = async (req, res) => {
  try {
    const allowedStatuses = new Set(['new','assigned','in_progress','waiting_customer','waiting_vendor','resolved','verification_pending','closed','reopened','cancelled']);
    const officeScope = req.supportOfficeScope || resolveSupportOffice(req.user);
    if (!officeScope) return fail(res, 'Your work location is not configured for support ticket access.', 403);

    const status = String(req.query.status || '').trim();
    const q = String(req.query.q || '').trim();
    const searchBy = String(req.query.searchBy || '').trim();
    const officeRaw = String(req.query.office || req.query.zone || '').trim();
    const office = officeRaw ? normalizeOfficeName(officeRaw) : '';
    const categoryIds = String(req.query.category_id || req.query.categoryId || '')
      .split(',').map((id) => id.trim()).filter((id) => /^\d+$/.test(id)).map(Number);
    const priority = String(req.query.priority || '').trim();
    const specialPriorityRaw = String(req.query.specialPriority || req.query.special_priority || '').trim().toLowerCase();
    const assignee = String(req.query.assignee || '').trim();
    const creator = String(req.query.creator || '').trim();
    const myUserId = String(req.query.myUserId || req.query.my || '').trim();
    const complaintNo = String(req.query.complaintNo || req.query.complaint_no || '').trim();
    const fromDate = String(req.query.fromDate || '').trim();
    const toDate = String(req.query.toDate || '').trim();
    const closeDate = String(req.query.closeDate || '').trim();
    const solvedFrom = String(req.query.solvedFrom || '').trim();
    const solvedTo = String(req.query.solvedTo || '').trim();
    const isAllQueue = req.query.allQueue === 'true';
    const hideOldSolved = req.query.hideOldSolved === 'true';
    const isHistory = req.query.isHistory === 'true';
    const isValidDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
    const escapeLike = (s) => String(s).replace(/([%_\\])/g, '\\$1');

    const params = [];
    const where = [];
    appendSupportOfficeScope(where, params, officeScope, 't');

    if (status) {
      const statuses = status.split(',').map((s) => s.trim()).filter((s) => allowedStatuses.has(s));
      if (statuses.length === 1) {
        params.push(statuses[0]);
        where.push(`t.status = $${params.length}`);
      } else if (statuses.length > 1) {
        params.push(statuses);
        where.push(`t.status = ANY($${params.length}::text[])`);
      }
    } else if (isHistory) {
      where.push(`t.status IN ('closed', 'resolved', 'cancelled')`);
    } else {
      where.push(`t.status <> 'cancelled'`);
    }

    if (isAllQueue && status) {
      where.push(`t.status <> 'cancelled'`);
    }
    if (hideOldSolved && (!status || isAllQueue)) {
      where.push(`NOT (t.status IN ('closed', 'resolved') AND COALESCE(DATE(t.closed_at AT TIME ZONE 'Asia/Dhaka'), DATE(t.resolved_at AT TIME ZONE 'Asia/Dhaka')) IS NOT NULL AND COALESCE(DATE(t.closed_at AT TIME ZONE 'Asia/Dhaka'), DATE(t.resolved_at AT TIME ZONE 'Asia/Dhaka')) < DATE((NOW() AT TIME ZONE 'Asia/Dhaka')))`);
    }

    if (office && office !== 'All') {
      params.push(office);
      where.push(`(t.office_name = $${params.length} OR t.zone = $${params.length})`);
    }
    if (categoryIds.length) {
      params.push([...new Set(categoryIds)]);
      where.push(`t.category_id = ANY($${params.length}::int[])`);
    }
    if (priority && ['critical','high','medium','low'].includes(priority)) {
      params.push(priority);
      where.push(`t.priority = $${params.length}`);
    }
    if (specialPriorityRaw) {
      if (specialPriorityRaw === 'any') where.push(`(COALESCE(t.is_on_call, FALSE) = TRUE OR COALESCE(t.is_priority_user, FALSE) = TRUE OR COALESCE(t.is_vip_user, FALSE) = TRUE)`);
      else if (specialPriorityRaw === 'on_call') where.push(`COALESCE(t.is_on_call, FALSE) = TRUE`);
      else if (specialPriorityRaw === 'priority_user') where.push(`COALESCE(t.is_priority_user, FALSE) = TRUE`);
      else if (specialPriorityRaw === 'vip_user') where.push(`COALESCE(t.is_vip_user, FALSE) = TRUE`);
      else return fail(res, 'Invalid special priority filter.', 400);
    }

    const techOnly = isFieldTechnician(req.user) && req.user?.id;
    if (techOnly) {
      params.push(Number(req.user.id));
      where.push(assignedToUserSql('t', `$${params.length}`));
    } else if (myUserId && /^\d+$/.test(myUserId)) {
      params.push(Number(myUserId));
      where.push(`(${assignedToUserSql('t', `$${params.length}`)} OR t.created_by = $${params.length})`);
    } else {
      if (assignee && /^\d+$/.test(assignee)) {
        params.push(Number(assignee));
        where.push(assignedToUserSql('t', `$${params.length}`));
      }
      if (creator) {
        if (/^\d+$/.test(creator)) {
          params.push(Number(creator));
          where.push(`t.created_by = $${params.length}`);
        } else {
          params.push(`%${escapeLike(creator)}%`);
          where.push(`cu.full_name ILIKE $${params.length} ESCAPE '\\'`);
        }
      }
    }

    if (complaintNo) {
      params.push(`%${escapeLike(complaintNo)}%`);
      where.push(`(t.complaint_no ILIKE $${params.length} ESCAPE '\\' OR t.ticket_no ILIKE $${params.length} ESCAPE '\\')`);
    }
    if (fromDate && isValidDate(fromDate)) {
      params.push(fromDate);
      where.push(`DATE(t.created_at AT TIME ZONE 'Asia/Dhaka') >= $${params.length}::date`);
    }
    if (toDate && isValidDate(toDate)) {
      params.push(toDate);
      where.push(`DATE(t.created_at AT TIME ZONE 'Asia/Dhaka') <= $${params.length}::date`);
    }
    if (closeDate && isValidDate(closeDate)) {
      params.push(closeDate);
      where.push(`DATE(t.closed_at AT TIME ZONE 'Asia/Dhaka') = $${params.length}::date`);
    }
    const solvedDay = `COALESCE(DATE(t.closed_at AT TIME ZONE 'Asia/Dhaka'), DATE(t.resolved_at AT TIME ZONE 'Asia/Dhaka'))`;
    if (solvedFrom && isValidDate(solvedFrom)) {
      params.push(solvedFrom);
      where.push(`${solvedDay} >= $${params.length}::date`);
    }
    if (solvedTo && isValidDate(solvedTo)) {
      params.push(solvedTo);
      where.push(`${solvedDay} <= $${params.length}::date`);
    }
    if (q) {
      params.push(`%${escapeLike(q)}%`);
      const p = `$${params.length}`;
      if (searchBy === 'phone') {
        where.push(`(COALESCE(c.manual_phone,c.phone,'') ILIKE ${p} ESCAPE '\\' OR COALESCE(t.customer_snapshot->>'phone','') ILIKE ${p} ESCAPE '\\')`);
      } else if (searchBy === 'username') {
        where.push(`(c.pppoe_username ILIKE ${p} ESCAPE '\\' OR t.ticket_no ILIKE ${p} ESCAPE '\\')`);
      } else if (searchBy === 'customer_name') {
        where.push(`(COALESCE(t.customer_snapshot->>'pppoe_username','') ILIKE ${p} ESCAPE '\\' OR c.pppoe_username ILIKE ${p} ESCAPE '\\' OR COALESCE(c.manual_address,c.address,'') ILIKE ${p} ESCAPE '\\')`);
      } else {
        where.push(`(t.ticket_no ILIKE ${p} ESCAPE '\\' OR t.subject ILIKE ${p} ESCAPE '\\' OR c.pppoe_username ILIKE ${p} ESCAPE '\\' OR COALESCE(c.manual_phone,c.phone,'') ILIKE ${p} ESCAPE '\\' OR cat.name_bn ILIKE ${p} ESCAPE '\\' OR au.full_name ILIKE ${p} ESCAPE '\\')`);
      }
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const dataRes = await pool.query(
      `SELECT t.*, c.pppoe_username, COALESCE(c.manual_phone, c.phone) AS phone,
              cat.name_bn AS category_name,
              au.full_name AS assigned_to_name,
              cu.full_name AS created_by_name,
              extra_techs.additional_technician_names,
              TO_CHAR(t.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS created_date,
              TO_CHAR(COALESCE(t.closed_at, t.resolved_at) AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS solved_date
       FROM support_tickets t
       LEFT JOIN network_customers c ON c.id = t.customer_id
       LEFT JOIN support_categories cat ON cat.id = t.category_id
       LEFT JOIN users au ON au.id = t.assigned_to
       LEFT JOIN users cu ON cu.id = t.created_by
       LEFT JOIN LATERAL (
         SELECT string_agg(DISTINCT eu.full_name, ', ' ORDER BY eu.full_name) AS additional_technician_names
         FROM jsonb_array_elements_text(
           CASE WHEN jsonb_typeof(t.additional_technician_ids) = 'array' THEN t.additional_technician_ids ELSE '[]'::jsonb END
         ) AS extra(uid)
         JOIN users eu ON extra.uid ~ '^[0-9]{1,18}$' AND eu.id = extra.uid::bigint
       ) extra_techs ON TRUE
       ${whereSql}
       ORDER BY t.created_at DESC, t.id DESC
       LIMIT 5000`,
      params
    );

    const wb = await buildTicketsWorkbook(dataRes.rows, {
      title: isHistory ? 'ISP Support History Report' : 'ISP Support Tickets Report',
      subtitle: `Exported ${dataRes.rows.length} record(s) on ${getDhakaToday()} (Asia/Dhaka)`,
    });
    await sendWorkbook(res, wb, `${isHistory ? 'support-history' : 'support-tickets'}-${getDhakaToday()}.xlsx`);
  } catch (error) {
    return serverError(res, error);
  }
};

const exportVerificationAnalyticsExcel = async (req, res) => {
  try {
    const month = String(req.query.month || getDhakaMonth()).trim();
    if (!validMonth(month)) return fail(res, 'A valid month is required (YYYY-MM).', 400);
    const officeScope = req.supportOfficeScope || resolveSupportOffice(req.user);
    if (!officeScope) return fail(res, 'Your work location is not configured for support ticket access.', 403);

    const where = [
      `a.started_at >= (($1 || '-01')::date::timestamp AT TIME ZONE 'Asia/Dhaka')`,
      `a.started_at < ((($1 || '-01')::date + INTERVAL '1 month')::timestamp AT TIME ZONE 'Asia/Dhaka')`,
    ];
    const params = [month];
    appendSupportOfficeScope(where, params, officeScope, 't');

    const rowsRes = await pool.query(
      `SELECT a.ticket_id, t.ticket_no, t.office_name,
              COALESCE(c.pppoe_username, t.customer_snapshot->>'pppoe_username') AS pppoe_username,
              COALESCE(cat.name_bn, cat.name, '—') AS category_name,
              au.full_name AS assigned_to_name,
              extra_techs.additional_technician_names,
              COALESCE(a.caller_name_snapshot, caller.full_name, '—') AS caller_name,
              a.outcome, a.note,
              TO_CHAR(a.started_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI') AS started_date
       FROM support_verification_call_attempts a
       JOIN support_tickets t ON t.id = a.ticket_id
       LEFT JOIN network_customers c ON c.id = t.customer_id
       LEFT JOIN support_categories cat ON cat.id = t.category_id
       LEFT JOIN users au ON au.id = t.assigned_to
       LEFT JOIN users caller ON caller.id = a.caller_id
       LEFT JOIN LATERAL (
         SELECT string_agg(DISTINCT eu.full_name, ', ' ORDER BY eu.full_name) AS additional_technician_names
         FROM jsonb_array_elements_text(
           CASE WHEN jsonb_typeof(t.additional_technician_ids) = 'array' THEN t.additional_technician_ids ELSE '[]'::jsonb END
         ) AS extra(uid)
         JOIN users eu ON extra.uid ~ '^[0-9]{1,18}$' AND eu.id = extra.uid::bigint
       ) extra_techs ON TRUE
       WHERE ${where.join(' AND ')}
       ORDER BY a.started_at DESC
       LIMIT 5000`,
      params
    );

    const wb = await buildVerificationAnalyticsWorkbook(rowsRes.rows, month);
    await sendWorkbook(res, wb, `verification-call-analytics-${month}-${getDhakaToday()}.xlsx`);
  } catch (error) {
    return serverError(res, error);
  }
};

module.exports = {
  getTechnicianHeatmap,
  exportTechnicianHeatmap,
  getRepeatSupportReport,
  exportRepeatSupportReport,
  exportTechnicianRegister,
  exportTicketsExcel,
  exportVerificationAnalyticsExcel,
};
