const pool = require('../utilities/db');
const { success, fail, notFound, serverError } = require('../utilities/apiResponse');
const { resolveSupportOffice, appendSupportOfficeScope } = require('../middleware/supportOfficeScope');
const { normalizeOfficeName, ALLOWED_OFFICE_NAMES, BRANCHES } = require('../constants/branches');
const { parseTechnicianIds } = require('../utilities/supportAssigneeSql');
const { resolvePermission } = require('../utilities/permissionRegistry');
const {
  getDhakaToday,
  validDate,
  previousDateStr,
  formatWhatsAppClosingReport,
} = require('../utilities/supportAnalyticsUtils');
const { buildOperationsClosingWorkbook } = require('../utilities/supportExcelBuilder');

const ALLOWED_GROUPS = new Set(['fiber_deployment', 'single_support', 'fiber_maintenance']);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const safeInt = (v, max = 99999) => {
  const n = Number.parseInt(v, 10);
  if (!Number.isInteger(n) || n < 0) return 0;
  return Math.min(n, max);
};

const resolveAuthorizedOffice = (req, requested) => {
  const scope = req.supportOfficeScope || resolveSupportOffice(req.user);
  if (!scope) return { error: 'Your work location is not configured for support ticket access.', status: 403 };
  if (!scope.isHeadOffice) {
    const reqNorm = requested ? normalizeOfficeName(requested) : scope.office;
    if (requested && reqNorm !== scope.office) {
      return { error: 'You can only manage operations for your assigned office.', status: 403 };
    }
    return { officeName: scope.office, officeScope: scope };
  }
  const officeName = requested ? normalizeOfficeName(requested) : 'Corporate Office';
  if (!ALLOWED_OFFICE_NAMES.has(officeName)) {
    return { error: 'Invalid Office / Branch.', status: 400 };
  }
  return { officeName, officeScope: scope };
};

const classifyTicketForClosing = (ticket) => {
  const cat = String(ticket.category_name_raw || ticket.category_name || '').toLowerCase();
  const label = String(ticket.category_label || '').toLowerCase();
  const connType = String(ticket.connection_type || '').toLowerCase();
  const hay = `${cat} ${label}`;

  if (hay.includes('new_connection') || hay.includes('new connection')) return 'new_connection';
  if (hay.includes('re_connect') || hay.includes('re-connect')) return 're_connect';
  if (connType === 'conseal' || hay.includes('conseal')) return 'conseal';
  if (hay.includes('shifting')) return 'shifting';
  if (hay.includes('no_connection') || hay.includes('no connection') || hay.includes('line_open') || hay.includes('line open')) return 'no_connection';
  if (hay.includes('onu_loss') || hay.includes('onu loss')) return 'onu_loss';
  if (hay.includes('pon_blink') || hay.includes('db high') || hay.includes('db_high')) return 'db_issue';
  if (hay.includes('frequently_disconnect') || hay.includes('frequently disconnect')) return 'frequently_disconnect';
  if (hay.includes('dhcp')) return 'dhcp';
  if (hay.includes('router_configure') || hay.includes('router configure')) return 'router_configure';
  if (hay.includes('password_change') || hay.includes('password change')) return 'password_change';
  return 'others';
};

const buildClosingDashboardPayload = async (req) => {
  const date = String(req.query.date || getDhakaToday()).trim();
  if (!validDate(date)) return { error: 'A valid date is required (YYYY-MM-DD).' };

  const officeResult = resolveAuthorizedOffice(req, req.query.office);
  if (officeResult.error) return officeResult;
  const { officeName, officeScope } = officeResult;
  const month = date.slice(0, 7);

  const dayWhere = [
    `DATE(t.created_at AT TIME ZONE 'Asia/Dhaka') = $1::date`,
    `t.status <> 'cancelled'`,
    `(t.office_name = $2 OR t.zone = $2)`,
  ];
  const dayParams = [date, officeName];

  const monthWhere = [
    `t.created_at >= (($1 || '-01')::date::timestamp AT TIME ZONE 'Asia/Dhaka')`,
    `t.created_at < ((($1 || '-01')::date + INTERVAL '1 month')::timestamp AT TIME ZONE 'Asia/Dhaka')`,
    `t.status IN ('closed', 'resolved')`,
    `(t.office_name = $2 OR t.zone = $2)`,
  ];
  const monthParams = [month, officeName];

  const [teamsRes, rostersRes, closingLogRes, dayTicketsRes, monthTicketsRes, techsRes] = await Promise.all([
    pool.query(
      `SELECT * FROM support_operation_teams WHERE office_name = $1 AND is_active = TRUE ORDER BY sort_order, team_code`,
      [officeName]
    ),
    pool.query(
      `SELECT * FROM support_daily_team_rosters WHERE roster_date = $1::date AND office_name = $2`,
      [date, officeName]
    ),
    pool.query(
      `SELECT * FROM support_daily_closing_logs WHERE log_date = $1::date AND office_name = $2 LIMIT 1`,
      [date, officeName]
    ),
    pool.query(
      `SELECT t.id, t.ticket_no, t.status, t.assigned_to, t.additional_technician_ids,
              t.connection_type, t.office_name,
              cat.name AS category_name_raw,
              COALESCE(NULLIF(BTRIM(cat.name_bn), ''), NULLIF(BTRIM(cat.name), ''), 'Others') AS category_label
       FROM support_tickets t
       LEFT JOIN support_categories cat ON cat.id = t.category_id
       WHERE ${dayWhere.join(' AND ')}`,
      dayParams
    ),
    pool.query(
      `SELECT t.id, t.assigned_to, t.additional_technician_ids
       FROM support_tickets t
       WHERE ${monthWhere.join(' AND ')}`,
      monthParams
    ),
    pool.query(
      `SELECT u.id, u.full_name, u.work_location
       FROM users u LEFT JOIN roles r ON u.role_id = r.id
       WHERE LOWER(u.status) = 'active'
         AND (LOWER(TRIM(u.role)) = 'technician' OR LOWER(r.name) = 'technician')
       ORDER BY u.full_name`
    ),
  ]);

  const techById = new Map((techsRes.rows || []).map((t) => [Number(t.id), {
    ...t,
    work_location: normalizeOfficeName(t.work_location),
  }]));
  const rosterByTeamId = new Map((rostersRes.rows || []).map((r) => [Number(r.team_id), r]));

  // Fallback lookup so non-Technician / inactive assignees never render as "Tech #123"
  const missingUserIds = new Set();
  for (const t of dayTicketsRes.rows || []) {
    for (const id of parseTechnicianIds(t)) if (!techById.has(id)) missingUserIds.add(id);
  }
  for (const mt of monthTicketsRes.rows || []) {
    for (const id of parseTechnicianIds(mt)) if (!techById.has(id)) missingUserIds.add(id);
  }
  for (const r of rostersRes.rows || []) {
    const ids = Array.isArray(r?.technician_ids) ? r.technician_ids.map(Number) : [];
    for (const id of ids) if (Number.isInteger(id) && id > 0 && !techById.has(id)) missingUserIds.add(id);
  }
  if (missingUserIds.size > 0) {
    const extraUsersRes = await pool.query(
      `SELECT id, full_name, work_location FROM users WHERE id = ANY($1::int[])`,
      [Array.from(missingUserIds)]
    );
    for (const u of extraUsersRes.rows || []) {
      techById.set(Number(u.id), { ...u, work_location: normalizeOfficeName(u.work_location) });
    }
  }

  // Track which technicians are rostered on Single Support teams today
  const singleSupportRosterTechIds = new Set();
  for (const team of teamsRes.rows || []) {
    if (team.team_group !== 'single_support') continue;
    const roster = rosterByTeamId.get(Number(team.id));
    if (Array.isArray(roster?.technician_ids)) {
      for (const rawId of roster.technician_ids) {
        const id = Number(rawId);
        if (Number.isInteger(id) && id > 0) singleSupportRosterTechIds.add(id);
      }
    }
  }

  const closingRow = closingLogRes.rows[0] || {};
  const closingLog = {
    log_date: date,
    office_name: officeName,
    opening_time: closingRow.opening_time || '09:30',
    closing_time: closingRow.closing_time || '19:30',
    onu_open_count: Number(closingRow.onu_open_count || 0),
    maintenance_count: Number(closingRow.maintenance_count || 0),
    slotting_breakdown: {
      fiber_to_fiber: 0,
      cat_to_fiber: 0,
      console_to_fiber: 0,
      room_shifting: 0,
      ...(closingRow.slotting_breakdown || {}),
    },
    extra_metrics: {
      wall_fees: 0,
      area_maintenance: 0,
      vlan_maintenance: 0,
      tj_box_repair: 0,
      ...(closingRow.extra_metrics || {}),
    },
    custom_notes: closingRow.custom_notes || '',
  };

  const dayTickets = dayTicketsRes.rows || [];
  let activeCount = 0;
  let completedCount = 0;
  let pendingCount = 0;

  const nc = { fiber: 0, reConnection: 0, conseal: 0, total: 0 };
  const cs = { noConnection: 0, dbIssue: 0, frequentlyDisconnect: 0, dhcp: 0, routerConfigure: 0, passwordChange: 0, onuLoss: 0, others: 0, total: 0 };

  const personStats = new Map();
  const singleSupportStats = new Map();

  const ensurePerson = (techId) => {
    if (!personStats.has(techId)) {
      const info = techById.get(techId);
      personStats.set(techId, {
        id: techId,
        name: info?.full_name || `Tech #${techId}`,
        total: 0,
        newConnection: 0,
        shifting: 0,
        noConnection: 0,
        onuPon: 0,
        others: 0,
      });
    }
    return personStats.get(techId);
  };

  const ensureSingle = (techId) => {
    if (!singleSupportStats.has(techId)) {
      const info = techById.get(techId);
      singleSupportStats.set(techId, {
        id: techId,
        name: info?.full_name || `Tech #${techId}`,
        noConnection: 0,
        routerConfigure: 0,
        frequentlyDisconnect: 0,
        dhcp: 0,
        passwordChange: 0,
        reConnect: 0,
        others: 0,
        total: 0,
      });
    }
    return singleSupportStats.get(techId);
  };

  const ticketsByTechId = new Map();
  for (const t of dayTickets) {
    const status = String(t.status || '');
    const isDone = status === 'closed' || status === 'resolved';
    if (isDone) completedCount += 1;
    else if (status === 'in_progress' || status === 'assigned' || status === 'verification_pending') activeCount += 1;
    else pendingCount += 1;

    const bucket = classifyTicketForClosing(t);
    if (bucket === 'new_connection') { nc.fiber += 1; nc.total += 1; }
    else if (bucket === 're_connect') { nc.reConnection += 1; nc.total += 1; }
    else if (bucket === 'conseal') { nc.conseal += 1; nc.total += 1; }
    else if (bucket === 'no_connection') { cs.noConnection += 1; cs.total += 1; }
    else if (bucket === 'db_issue') { cs.dbIssue += 1; cs.total += 1; }
    else if (bucket === 'frequently_disconnect') { cs.frequentlyDisconnect += 1; cs.total += 1; }
    else if (bucket === 'dhcp') { cs.dhcp += 1; cs.total += 1; }
    else if (bucket === 'router_configure') { cs.routerConfigure += 1; cs.total += 1; }
    else if (bucket === 'password_change') { cs.passwordChange += 1; cs.total += 1; }
    else if (bucket === 'onu_loss') { cs.onuLoss += 1; cs.total += 1; }
    else { cs.others += 1; cs.total += 1; }

    const assignedIds = parseTechnicianIds(t);
    const isSoloTicket = assignedIds.length === 1;
    for (const techId of assignedIds) {
      if (!ticketsByTechId.has(techId)) ticketsByTechId.set(techId, []);
      ticketsByTechId.get(techId).push({ ...t, bucket, isDone });

      const p = ensurePerson(techId);
      p.total += 1;
      if (bucket === 'new_connection' || bucket === 're_connect' || bucket === 'conseal') p.newConnection += 1;
      else if (bucket === 'shifting') p.shifting += 1;
      else if (bucket === 'no_connection') p.noConnection += 1;
      else if (bucket === 'onu_loss' || bucket === 'db_issue') p.onuPon += 1;
      else p.others += 1;

      if (singleSupportRosterTechIds.has(techId) || isSoloTicket) {
        const s = ensureSingle(techId);
        s.total += 1;
        if (bucket === 'no_connection') s.noConnection += 1;
        else if (bucket === 'router_configure') s.routerConfigure += 1;
        else if (bucket === 'frequently_disconnect') s.frequentlyDisconnect += 1;
        else if (bucket === 'dhcp') s.dhcp += 1;
        else if (bucket === 'password_change') s.passwordChange += 1;
        else if (bucket === 're_connect') s.reConnect += 1;
        else s.others += 1;
      }
    }
  }

  // Monthly solved counts per technician
  const monthlyByTechId = new Map();
  for (const mt of monthTicketsRes.rows || []) {
    for (const techId of parseTechnicianIds(mt)) {
      monthlyByTechId.set(techId, (monthlyByTechId.get(techId) || 0) + 1);
    }
  }

  // Map teams + daily rosters + live task counts
  const teams = (teamsRes.rows || []).map((team) => {
    const roster = rosterByTeamId.get(Number(team.id));
    const memberIds = Array.isArray(roster?.technician_ids)
      ? roster.technician_ids.map(Number).filter((id) => Number.isInteger(id) && id > 0)
      : [];
    const members = memberIds.map((id) => ({
      id,
      name: techById.get(id)?.full_name || `Tech #${id}`,
      isLead: Number(roster?.lead_technician_id) === id,
    }));

    const seenTicketIds = new Set();
    const catCountMap = new Map();
    let teamDone = 0;
    let monthlyTotal = 0;
    for (const mid of memberIds) {
      monthlyTotal += monthlyByTechId.get(mid) || 0;
      for (const tk of ticketsByTechId.get(mid) || []) {
        if (seenTicketIds.has(tk.id)) continue;
        seenTicketIds.add(tk.id);
        if (tk.isDone) teamDone += 1;
        catCountMap.set(tk.category_label, (catCountMap.get(tk.category_label) || 0) + 1);
      }
    }
    const categoryBreakdown = Array.from(catCountMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);

    return {
      id: Number(team.id),
      team_code: team.team_code,
      team_group: team.team_group,
      display_name: team.display_name,
      sort_order: Number(team.sort_order || 0),
      rosterNotes: roster?.notes || '',
      lead_technician_id: roster?.lead_technician_id ? Number(roster.lead_technician_id) : null,
      members,
      taskTotal: seenTicketIds.size,
      completedCount: teamDone,
      pendingCount: Math.max(0, seenTicketIds.size - teamDone),
      monthlyCompleted: monthlyTotal,
      categoryBreakdown,
    };
  });

  const slottingTotal =
    Number(closingLog.slotting_breakdown.fiber_to_fiber || 0) +
    Number(closingLog.slotting_breakdown.cat_to_fiber || 0) +
    Number(closingLog.slotting_breakdown.console_to_fiber || 0) +
    Number(closingLog.slotting_breakdown.room_shifting || 0);

  const summary = {
    active: activeCount,
    todaysTasks: dayTickets.length,
    completed: completedCount,
    pending: pendingCount,
    newConnection: nc,
    slottingTotal,
    customerService: cs,
  };

  const monthlyRanking = teams
    .map((t) => ({ team_code: t.team_code, display_name: t.display_name, team_group: t.team_group, total: t.monthlyCompleted }))
    .sort((a, b) => (b.total - a.total) || a.team_code.localeCompare(b.team_code));

  const workPerPerson = Array.from(personStats.values()).sort((a, b) => b.total - a.total);
  const singleSupport = Array.from(singleSupportStats.values()).sort((a, b) => b.total - a.total);

  const whatsappPreview = formatWhatsAppClosingReport({
    date,
    officeName,
    closingLog,
    summary,
    teams,
  });

  const authorizedBranches = officeScope.isHeadOffice
    ? BRANCHES.map((b) => ({ name: b.name, displayName: b.code === 'CO' ? 'Head Office (Corporate Office)' : b.name }))
    : [{ name: officeScope.office, displayName: officeScope.office }];

  return {
    data: {
      date,
      month,
      officeName,
      branches: authorizedBranches,
      canEdit: Boolean(resolvePermission(req.user, 'support.ticket.assign')),
      summary,
      closingLog,
      teams,
      monthlyRanking,
      workPerPerson,
      singleSupport,
      technicians: (techsRes.rows || []).map((t) => ({
        ...t,
        work_location: normalizeOfficeName(t.work_location),
      })),
      whatsappPreview,
    },
  };
};

const getClosingDashboard = async (req, res) => {
  try {
    const result = await buildClosingDashboardPayload(req);
    if (result.error) return fail(res, result.error, result.status || 400);
    return success(res, result.data);
  } catch (error) {
    return serverError(res, error);
  }
};

const exportClosingDashboard = async (req, res) => {
  try {
    const result = await buildClosingDashboardPayload(req);
    if (result.error) return fail(res, result.error, result.status || 400);
    const wb = await buildOperationsClosingWorkbook(result.data);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="daily-closing-${result.data.date}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (error) {
    return serverError(res, error);
  }
};

const listTeams = async (req, res) => {
  try {
    const officeResult = resolveAuthorizedOffice(req, req.query.office);
    if (officeResult.error) return fail(res, officeResult.error, officeResult.status || 400);
    const result = await pool.query(
      `SELECT * FROM support_operation_teams WHERE office_name = $1 AND is_active = TRUE ORDER BY sort_order, team_code`,
      [officeResult.officeName]
    );
    return success(res, result.rows);
  } catch (error) {
    return serverError(res, error);
  }
};

const createTeam = async (req, res) => {
  try {
    const officeResult = resolveAuthorizedOffice(req, req.body?.office_name);
    if (officeResult.error) return fail(res, officeResult.error, officeResult.status || 400);
    const teamCode = String(req.body?.team_code || '').trim().toUpperCase();
    const teamGroup = String(req.body?.team_group || 'fiber_deployment').trim().toLowerCase();
    const displayName = String(req.body?.display_name || '').trim();
    const sortOrder = safeInt(req.body?.sort_order ?? 100, 9999);

    if (!teamCode || teamCode.length > 30) return fail(res, 'Team code is required (max 30 chars).', 400);
    if (!ALLOWED_GROUPS.has(teamGroup)) return fail(res, 'Invalid team group.', 400);
    if (!displayName || displayName.length > 120) return fail(res, 'Display name is required (max 120 chars).', 400);

    const created = await pool.query(
      `INSERT INTO support_operation_teams (office_name, team_code, team_group, display_name, sort_order, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $6)
       RETURNING *`,
      [officeResult.officeName, teamCode, teamGroup, displayName, sortOrder, req.user?.id || null]
    );
    return success(res, created.rows[0], 'Team created', 201);
  } catch (error) {
    if (error.code === '23505') return fail(res, 'Team code already exists for this office.', 409);
    return serverError(res, error);
  }
};

const updateTeam = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'Invalid team ID.', 400);
    const existing = await pool.query(`SELECT * FROM support_operation_teams WHERE id = $1`, [id]);
    if (!existing.rowCount) return notFound(res, 'Team not found.');

    const officeResult = resolveAuthorizedOffice(req, existing.rows[0].office_name);
    if (officeResult.error) return fail(res, officeResult.error, officeResult.status || 403);

    const teamCode = req.body?.team_code !== undefined ? String(req.body.team_code).trim().toUpperCase() : existing.rows[0].team_code;
    const teamGroup = req.body?.team_group !== undefined ? String(req.body.team_group).trim().toLowerCase() : existing.rows[0].team_group;
    const displayName = req.body?.display_name !== undefined ? String(req.body.display_name).trim() : existing.rows[0].display_name;
    const sortOrder = req.body?.sort_order !== undefined ? safeInt(req.body.sort_order, 9999) : existing.rows[0].sort_order;
    const isActive = req.body?.is_active !== undefined ? Boolean(req.body.is_active) : existing.rows[0].is_active;

    if (!teamCode || !displayName || !ALLOWED_GROUPS.has(teamGroup)) return fail(res, 'Invalid team fields.', 400);

    const updated = await pool.query(
      `UPDATE support_operation_teams
       SET team_code = $2, team_group = $3, display_name = $4, sort_order = $5, is_active = $6, updated_by = $7, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id, teamCode, teamGroup, displayName, sortOrder, isActive, req.user?.id || null]
    );
    return success(res, updated.rows[0], 'Team updated');
  } catch (error) {
    if (error.code === '23505') return fail(res, 'Team code already exists for this office.', 409);
    return serverError(res, error);
  }
};

const deleteTeam = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'Invalid team ID.', 400);
    const existing = await pool.query(`SELECT * FROM support_operation_teams WHERE id = $1`, [id]);
    if (!existing.rowCount) return notFound(res, 'Team not found.');

    const officeResult = resolveAuthorizedOffice(req, existing.rows[0].office_name);
    if (officeResult.error) return fail(res, officeResult.error, officeResult.status || 403);

    await pool.query(`UPDATE support_operation_teams SET is_active = FALSE, updated_by = $2, updated_at = NOW() WHERE id = $1`, [id, req.user?.id || null]);
    return success(res, { id }, 'Team archived');
  } catch (error) {
    return serverError(res, error);
  }
};

const saveDailyRoster = async (req, res) => {
  try {
    const rosterDate = String(req.body?.roster_date || '').trim();
    if (!validDate(rosterDate)) return fail(res, 'Valid roster_date is required (YYYY-MM-DD).', 400);
    const teamId = parseInt(req.body?.team_id, 10);
    if (!Number.isInteger(teamId) || teamId <= 0) return fail(res, 'Valid team_id is required.', 400);

    const teamRes = await pool.query(`SELECT * FROM support_operation_teams WHERE id = $1 AND is_active = TRUE`, [teamId]);
    if (!teamRes.rowCount) return notFound(res, 'Team not found.');
    const officeResult = resolveAuthorizedOffice(req, teamRes.rows[0].office_name);
    if (officeResult.error) return fail(res, officeResult.error, officeResult.status || 403);

    const rawTechIds = Array.isArray(req.body?.technician_ids) ? req.body.technician_ids : [];
    const technicianIds = [...new Set(rawTechIds.map(Number))].filter((id) => Number.isInteger(id) && id > 0);
    const leadId = req.body?.lead_technician_id ? Number(req.body.lead_technician_id) : (technicianIds[0] || null);
    const notes = String(req.body?.notes || '').trim().slice(0, 500) || null;

    const saved = await pool.query(
      `INSERT INTO support_daily_team_rosters (roster_date, office_name, team_id, technician_ids, lead_technician_id, notes, updated_by, updated_at)
       VALUES ($1::date, $2, $3, $4::jsonb, $5, $6, $7, NOW())
       ON CONFLICT (roster_date, team_id)
       DO UPDATE SET technician_ids = EXCLUDED.technician_ids, lead_technician_id = EXCLUDED.lead_technician_id, notes = EXCLUDED.notes, updated_by = EXCLUDED.updated_by, updated_at = NOW()
       RETURNING *`,
      [rosterDate, teamRes.rows[0].office_name, teamId, JSON.stringify(technicianIds), leadId && technicianIds.includes(leadId) ? leadId : (technicianIds[0] || null), notes, req.user?.id || null]
    );
    return success(res, saved.rows[0], 'Daily team roster saved');
  } catch (error) {
    return serverError(res, error);
  }
};

const copyPreviousRoster = async (req, res) => {
  try {
    const targetDate = String(req.body?.roster_date || '').trim();
    if (!validDate(targetDate)) return fail(res, 'Valid roster_date is required (YYYY-MM-DD).', 400);
    const officeResult = resolveAuthorizedOffice(req, req.body?.office_name);
    if (officeResult.error) return fail(res, officeResult.error, officeResult.status || 400);

    const prevDate = previousDateStr(targetDate);
    const copied = await pool.query(
      `INSERT INTO support_daily_team_rosters (roster_date, office_name, team_id, technician_ids, lead_technician_id, notes, updated_by, updated_at)
       SELECT $1::date, office_name, team_id, technician_ids, lead_technician_id, notes, $4, NOW()
       FROM support_daily_team_rosters
       WHERE roster_date = $2::date AND office_name = $3
       ON CONFLICT (roster_date, team_id) DO NOTHING
       RETURNING team_id`,
      [targetDate, prevDate, officeResult.officeName, req.user?.id || null]
    );
    return success(res, { copiedCount: copied.rowCount, sourceDate: prevDate }, copied.rowCount ? `Copied ${copied.rowCount} team roster(s) from ${prevDate}` : `No new rosters copied from ${prevDate}`);
  } catch (error) {
    return serverError(res, error);
  }
};

const saveClosingLog = async (req, res) => {
  try {
    const logDate = String(req.body?.log_date || '').trim();
    if (!validDate(logDate)) return fail(res, 'Valid log_date is required (YYYY-MM-DD).', 400);
    const officeResult = resolveAuthorizedOffice(req, req.body?.office_name);
    if (officeResult.error) return fail(res, officeResult.error, officeResult.status || 400);

    const openingTime = req.body?.opening_time ? String(req.body.opening_time).trim() : null;
    const closingTime = req.body?.closing_time ? String(req.body.closing_time).trim() : null;
    if (openingTime && !TIME_RE.test(openingTime)) return fail(res, 'Opening time must be HH:mm format.', 400);
    if (closingTime && !TIME_RE.test(closingTime)) return fail(res, 'Closing time must be HH:mm format.', 400);

    const slRaw = req.body?.slotting_breakdown || {};
    const slotting = {
      fiber_to_fiber: safeInt(slRaw.fiber_to_fiber),
      cat_to_fiber: safeInt(slRaw.cat_to_fiber),
      console_to_fiber: safeInt(slRaw.console_to_fiber),
      room_shifting: safeInt(slRaw.room_shifting),
    };
    const exRaw = req.body?.extra_metrics || {};
    const extra = {
      wall_fees: safeInt(exRaw.wall_fees),
      area_maintenance: safeInt(exRaw.area_maintenance),
      vlan_maintenance: safeInt(exRaw.vlan_maintenance),
      tj_box_repair: safeInt(exRaw.tj_box_repair),
    };
    const customNotes = String(req.body?.custom_notes || '').trim().slice(0, 1500) || null;

    const saved = await pool.query(
      `INSERT INTO support_daily_closing_logs (log_date, office_name, opening_time, closing_time, onu_open_count, maintenance_count, slotting_breakdown, extra_metrics, custom_notes, updated_by, updated_at)
       VALUES ($1::date, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, NOW())
       ON CONFLICT (log_date, office_name)
       DO UPDATE SET opening_time = EXCLUDED.opening_time, closing_time = EXCLUDED.closing_time,
         onu_open_count = EXCLUDED.onu_open_count, maintenance_count = EXCLUDED.maintenance_count,
         slotting_breakdown = EXCLUDED.slotting_breakdown, extra_metrics = EXCLUDED.extra_metrics,
         custom_notes = EXCLUDED.custom_notes, updated_by = EXCLUDED.updated_by, updated_at = NOW()
       RETURNING *`,
      [logDate, officeResult.officeName, openingTime, closingTime, safeInt(req.body?.onu_open_count), safeInt(req.body?.maintenance_count), JSON.stringify(slotting), JSON.stringify(extra), customNotes, req.user?.id || null]
    );
    return success(res, saved.rows[0], 'Daily closing details saved');
  } catch (error) {
    return serverError(res, error);
  }
};

module.exports = {
  getClosingDashboard,
  exportClosingDashboard,
  listTeams,
  createTeam,
  updateTeam,
  deleteTeam,
  saveDailyRoster,
  copyPreviousRoster,
  saveClosingLog,
};
