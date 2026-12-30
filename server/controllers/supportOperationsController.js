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
} = require('../utilities/supportAnalyticsUtils');
const {
  buildOperationsClosingWorkbook,
  buildOperationsTableWorkbook,
} = require('../utilities/supportExcelBuilder');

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

  if (hay.includes('camera_problem')) return 'camera_problem';
  if (hay.includes('line_open') || hay.includes('line open')) return 'line_open';
  if (hay.includes('pc_connect')) return 'pc_connect';
  if (hay.includes('tv_issue')) return 'tv_issue';
  if (hay.includes('slow_connection')) return 'slow_connection';
  if (hay.includes('qc_support') || hay.includes('qc')) return 'qc_support';
  if (hay.includes('on_call_support') || hay.includes('on call')) return 'on_call_support';
  if (hay.includes('new_connection') || hay.includes('new connection')) return 'new_connection';
  if (hay.includes('re_connect') || hay.includes('re-connect')) return 're_connect';
  if (connType === 'conseal' || hay.includes('conseal')) return 'conseal';
  if (hay.includes('shifting')) return 'shifting';
  if (hay.includes('no_connection') || hay.includes('no connection')) return 'no_connection';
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

  const techFilterMode = String(req.query.techFilterMode || 'date').trim() === 'month' ? 'month' : 'date';
  const techDate = String(req.query.techDate || date).trim();
  const techMonth = String(req.query.techMonth || month).trim();
  if (techFilterMode === 'date' && !validDate(techDate)) {
    return { error: 'A valid techDate is required (YYYY-MM-DD).' };
  }
  if (techFilterMode === 'month' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(techMonth)) {
    return { error: 'A valid techMonth is required (YYYY-MM).' };
  }
  const needsSeparateTechQuery = techFilterMode === 'month' || techDate !== date;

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

  const techWhere = techFilterMode === 'month'
    ? [
        `t.created_at >= (($1 || '-01')::date::timestamp AT TIME ZONE 'Asia/Dhaka')`,
        `t.created_at < ((($1 || '-01')::date + INTERVAL '1 month')::timestamp AT TIME ZONE 'Asia/Dhaka')`,
        `t.status <> 'cancelled'`,
        `(t.office_name = $2 OR t.zone = $2)`,
      ]
    : [
        `DATE(t.created_at AT TIME ZONE 'Asia/Dhaka') = $1::date`,
        `t.status <> 'cancelled'`,
        `(t.office_name = $2 OR t.zone = $2)`,
      ];
  const techParams = [techFilterMode === 'month' ? techMonth : techDate, officeName];

  const [teamsRes, rostersRes, closingLogRes, dayTicketsRes, monthTicketsRes, techsRes, techTicketsRes, monthRostersRes] = await Promise.all([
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
              TO_CHAR(t.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS ticket_date,
              cat.name AS category_name_raw,
              COALESCE(NULLIF(BTRIM(cat.name_bn), ''), NULLIF(BTRIM(cat.name), ''), 'Others') AS category_label
       FROM support_tickets t
       LEFT JOIN support_categories cat ON cat.id = t.category_id
       WHERE ${dayWhere.join(' AND ')}`,
      dayParams
    ),
    pool.query(
      `SELECT t.id, t.assigned_to, t.additional_technician_ids,
              TO_CHAR(t.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS ticket_date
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
    needsSeparateTechQuery
      ? pool.query(
          `SELECT t.id, t.ticket_no, t.status, t.assigned_to, t.additional_technician_ids,
                  t.connection_type, t.office_name,
                  TO_CHAR(t.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS ticket_date,
                  cat.name AS category_name_raw,
                  COALESCE(NULLIF(BTRIM(cat.name_bn), ''), NULLIF(BTRIM(cat.name), ''), 'Others') AS category_label
           FROM support_tickets t
           LEFT JOIN support_categories cat ON cat.id = t.category_id
           WHERE ${techWhere.join(' AND ')}`,
          techParams
        )
      : Promise.resolve(null),
    pool.query(
      `SELECT TO_CHAR(roster_date, 'YYYY-MM-DD') AS roster_date, team_id, technician_ids
       FROM support_daily_team_rosters
       WHERE office_name = $1
         AND roster_date >= ($2 || '-01')::date
         AND roster_date < (($2 || '-01')::date + INTERVAL '1 month')::date`,
      [officeName, month]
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
  for (const tt of techTicketsRes?.rows || []) {
    for (const id of parseTechnicianIds(tt)) if (!techById.has(id)) missingUserIds.add(id);
  }
  for (const r of rostersRes.rows || []) {
    const ids = Array.isArray(r?.technician_ids) ? r.technician_ids.map(Number) : [];
    for (const id of ids) if (Number.isInteger(id) && id > 0 && !techById.has(id)) missingUserIds.add(id);
  }
  for (const team of teamsRes.rows || []) {
    const ids = Array.isArray(team?.default_technician_ids) ? team.default_technician_ids.map(Number) : [];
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

  // Track which technicians are rostered on Single Support teams (saved roster, falling back to default members)
  const singleSupportRosterTechIds = new Set();
  for (const team of teamsRes.rows || []) {
    if (team.team_group !== 'single_support') continue;
    const roster = rosterByTeamId.get(Number(team.id));
    const sourceIds = roster
      ? (Array.isArray(roster.technician_ids) ? roster.technician_ids : [])
      : (Array.isArray(team.default_technician_ids) ? team.default_technician_ids : []);
    for (const rawId of sourceIds) {
      const id = Number(rawId);
      if (Number.isInteger(id) && id > 0) singleSupportRosterTechIds.add(id);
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
        categoryCounts: {
          camera_problem: 0,
          dhcp_connection: 0,
          line_open: 0,
          new_connection: 0,
          no_connection: 0,
          onu_loss: 0,
          pon_blink_db_high: 0,
          frequently_disconnect: 0,
          others: 0,
          pc_connect: 0,
          re_connect: 0,
          qc_support: 0,
          password_change: 0,
          router_configure: 0,
          shifting_connection: 0,
          tv_issue: 0,
          slow_connection: 0,
          on_call_support: 0,
        },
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
        categoryCounts: {
          camera_problem: 0,
          dhcp_connection: 0,
          line_open: 0,
          new_connection: 0,
          no_connection: 0,
          onu_loss: 0,
          pon_blink_db_high: 0,
          frequently_disconnect: 0,
          others: 0,
          pc_connect: 0,
          re_connect: 0,
          qc_support: 0,
          password_change: 0,
          router_configure: 0,
          shifting_connection: 0,
          tv_issue: 0,
          slow_connection: 0,
          on_call_support: 0,
        },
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
    for (const techId of assignedIds) {
      if (!ticketsByTechId.has(techId)) ticketsByTechId.set(techId, []);
      ticketsByTechId.get(techId).push({ ...t, bucket, isDone });
    }
  }

  const techTickets = techTicketsRes ? (techTicketsRes.rows || []) : dayTickets;
  for (const t of techTickets) {
    const bucket = classifyTicketForClosing(t);
    const categoryKey = bucket === 'shifting'
      ? 'shifting_connection'
      : bucket === 'db_issue'
        ? 'pon_blink_db_high'
        : bucket === 'dhcp'
          ? 'dhcp_connection'
          : bucket === 'conseal'
            ? 'new_connection'
            : bucket;
    const assignedIds = parseTechnicianIds(t);
    const isSoloTicket = assignedIds.length === 1;
    for (const techId of assignedIds) {
      const p = ensurePerson(techId);
      p.total += 1;
      if (p.categoryCounts[categoryKey] !== undefined) p.categoryCounts[categoryKey] += 1;
      if (bucket === 'new_connection' || bucket === 're_connect' || bucket === 'conseal') p.newConnection += 1;
      else if (bucket === 'shifting') p.shifting += 1;
      else if (bucket === 'no_connection') p.noConnection += 1;
      else if (bucket === 'onu_loss' || bucket === 'db_issue') p.onuPon += 1;
      else p.others += 1;

      if (singleSupportRosterTechIds.has(techId)) {
        const s = ensureSingle(techId);
        s.total += 1;
        if (s.categoryCounts[categoryKey] !== undefined) s.categoryCounts[categoryKey] += 1;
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

  // Date-aware monthly solved counts per team (using each date's saved roster, falling back to team defaults)
  const monthRostersByDate = new Map();
  for (const mr of monthRostersRes.rows || []) {
    if (!mr.roster_date) continue;
    if (!monthRostersByDate.has(mr.roster_date)) monthRostersByDate.set(mr.roster_date, new Map());
    const ids = Array.isArray(mr.technician_ids)
      ? mr.technician_ids.map(Number).filter((id) => Number.isInteger(id) && id > 0)
      : [];
    monthRostersByDate.get(mr.roster_date).set(Number(mr.team_id), ids);
  }

  const defaultMembersByTeamId = new Map();
  for (const team of teamsRes.rows || []) {
    const ids = Array.isArray(team.default_technician_ids)
      ? team.default_technician_ids.map(Number).filter((id) => Number.isInteger(id) && id > 0)
      : [];
    defaultMembersByTeamId.set(Number(team.id), ids);
  }

  const monthlyCompletedByTeamId = new Map();
  for (const mt of monthTicketsRes.rows || []) {
    const assignedIds = parseTechnicianIds(mt);
    if (!assignedIds.length) continue;
    const assignedSet = new Set(assignedIds);
    const dateRosters = monthRostersByDate.get(mt.ticket_date);

    for (const team of teamsRes.rows || []) {
      const teamId = Number(team.id);
      const rosterIds = dateRosters?.get(teamId)
        ?? (defaultMembersByTeamId.get(teamId)?.length ? defaultMembersByTeamId.get(teamId) : null)
        ?? (Array.isArray(rosterByTeamId.get(teamId)?.technician_ids) ? rosterByTeamId.get(teamId).technician_ids.map(Number) : []);
      if (rosterIds.some((id) => assignedSet.has(id))) {
        monthlyCompletedByTeamId.set(teamId, (monthlyCompletedByTeamId.get(teamId) || 0) + 1);
      }
    }
  }

  // Map teams + daily rosters (with fallback to default_technician_ids) + live task counts
  const teams = (teamsRes.rows || []).map((team) => {
    const teamId = Number(team.id);
    const roster = rosterByTeamId.get(teamId);
    const defaultIds = defaultMembersByTeamId.get(teamId) || [];
    const hasCustomRoster = Boolean(roster);
    const memberIds = hasCustomRoster
      ? (Array.isArray(roster.technician_ids) ? roster.technician_ids.map(Number).filter((id) => Number.isInteger(id) && id > 0) : [])
      : defaultIds;
    const activeLeadId = hasCustomRoster ? roster.lead_technician_id : team.default_lead_technician_id;
    const members = memberIds.map((id) => ({
      id,
      name: techById.get(id)?.full_name || `Tech #${id}`,
      isLead: Number(activeLeadId) === id,
    }));

    const seenTicketIds = new Set();
    const catCountMap = new Map();
    let teamDone = 0;
    const monthlyTotal = monthlyCompletedByTeamId.get(teamId) || 0;
    for (const mid of memberIds) {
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
      id: teamId,
      team_code: team.team_code,
      team_group: team.team_group,
      display_name: team.display_name,
      sort_order: Number(team.sort_order || 0),
      rosterNotes: roster?.notes || '',
      lead_technician_id: activeLeadId ? Number(activeLeadId) : null,
      isUsingDefault: !hasCustomRoster && defaultIds.length > 0,
      hasCustomRoster,
      default_technician_ids: defaultIds,
      default_lead_technician_id: team.default_lead_technician_id ? Number(team.default_lead_technician_id) : null,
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

  // Aggregate work per non-single-support team (date-aware: each ticket counted once per team)
  const teamStatsMap = new Map();
  for (const team of teamsRes.rows || []) {
    if (team.team_group === 'single_support') continue;
    teamStatsMap.set(Number(team.id), {
      id: Number(team.id),
      team_code: team.team_code,
      name: team.display_name || team.team_code,
      team_group: team.team_group,
      total: 0,
      newConnection: 0,
      shifting: 0,
      noConnection: 0,
      onuPon: 0,
      others: 0,
      categoryCounts: {
        camera_problem: 0,
        dhcp_connection: 0,
        line_open: 0,
        new_connection: 0,
        no_connection: 0,
        onu_loss: 0,
        pon_blink_db_high: 0,
        frequently_disconnect: 0,
        others: 0,
        pc_connect: 0,
        re_connect: 0,
        qc_support: 0,
        password_change: 0,
        router_configure: 0,
        shifting_connection: 0,
        tv_issue: 0,
        slow_connection: 0,
        on_call_support: 0,
      },
    });
  }
  for (const t of techTickets) {
    const assignedIds = parseTechnicianIds(t);
    if (!assignedIds.length) continue;
    const assignedSet = new Set(assignedIds);
    const bucket = classifyTicketForClosing(t);
    const categoryKey = bucket === 'shifting'
      ? 'shifting_connection'
      : bucket === 'db_issue'
        ? 'pon_blink_db_high'
        : bucket === 'dhcp'
          ? 'dhcp_connection'
          : bucket === 'conseal'
            ? 'new_connection'
            : bucket;
    const dateRosters = monthRostersByDate.get(t.ticket_date);

    for (const team of teamsRes.rows || []) {
      if (team.team_group === 'single_support') continue;
      const teamId = Number(team.id);
      const rosterIds = dateRosters?.get(teamId)
        ?? (defaultMembersByTeamId.get(teamId)?.length ? defaultMembersByTeamId.get(teamId) : null)
        ?? (Array.isArray(rosterByTeamId.get(teamId)?.technician_ids) ? rosterByTeamId.get(teamId).technician_ids.map(Number) : []);
      if (!rosterIds.some((id) => assignedSet.has(id))) continue;

      const ts = teamStatsMap.get(teamId);
      ts.total += 1;
      if (ts.categoryCounts[categoryKey] !== undefined) ts.categoryCounts[categoryKey] += 1;
      if (bucket === 'new_connection' || bucket === 're_connect' || bucket === 'conseal') ts.newConnection += 1;
      else if (bucket === 'shifting') ts.shifting += 1;
      else if (bucket === 'no_connection') ts.noConnection += 1;
      else if (bucket === 'onu_loss' || bucket === 'db_issue') ts.onuPon += 1;
      else ts.others += 1;
    }
  }
  const workPerTeam = Array.from(teamStatsMap.values()).sort((a, b) => (b.total - a.total) || a.team_code.localeCompare(b.team_code));

  const authorizedBranches = officeScope.isHeadOffice
    ? BRANCHES.map((b) => ({ name: b.name, displayName: b.code === 'CO' ? 'Head Office (Corporate Office)' : b.name }))
    : [{ name: officeScope.office, displayName: officeScope.office }];

  return {
    data: {
      date,
      month,
      officeName,
      techFilterMode,
      techDate,
      techMonth,
      branches: authorizedBranches,
      canEdit: Boolean(resolvePermission(req.user, 'support.ticket.assign')),
      summary,
      closingLog,
      teams,
      monthlyRanking,
      workPerPerson,
      workPerTeam,
      singleSupport,
      technicians: (techsRes.rows || []).map((t) => ({
        ...t,
        work_location: normalizeOfficeName(t.work_location),
      })),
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
    const report = String(req.query.report || '').trim();
    if (report && !['team-work', 'single-support', 'all'].includes(report)) {
      return fail(res, 'Invalid operations report type.', 400);
    }
    const wb = report
      ? await buildOperationsTableWorkbook(result.data, report)
      : await buildOperationsClosingWorkbook(result.data);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const period = result.data.techFilterMode === 'month' ? result.data.techMonth : result.data.techDate;
    const filename = report
      ? `operations-${report === 'all' ? 'team-reports' : report}-${period}.xlsx`
      : `daily-closing-${result.data.date}.xlsx`;
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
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
    return success(res, created.rows[0], 201);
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
    const defaultTechIds = req.body?.default_technician_ids !== undefined
      ? [...new Set((Array.isArray(req.body.default_technician_ids) ? req.body.default_technician_ids : []).map(Number))].filter((n) => Number.isInteger(n) && n > 0)
      : (Array.isArray(existing.rows[0].default_technician_ids) ? existing.rows[0].default_technician_ids : []);
    const defaultLeadId = req.body?.default_lead_technician_id !== undefined
      ? (req.body.default_lead_technician_id ? Number(req.body.default_lead_technician_id) : (defaultTechIds[0] || null))
      : existing.rows[0].default_lead_technician_id;

    if (!teamCode || !displayName || !ALLOWED_GROUPS.has(teamGroup)) return fail(res, 'Invalid team fields.', 400);

    const updated = await pool.query(
      `UPDATE support_operation_teams
       SET team_code = $2, team_group = $3, display_name = $4, sort_order = $5, is_active = $6,
           default_technician_ids = $7::jsonb, default_lead_technician_id = $8,
           updated_by = $9, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        id,
        teamCode,
        teamGroup,
        displayName,
        sortOrder,
        isActive,
        JSON.stringify(defaultTechIds),
        defaultLeadId && defaultTechIds.includes(Number(defaultLeadId)) ? Number(defaultLeadId) : (defaultTechIds[0] || null),
        req.user?.id || null,
      ]
    );
    return success(res, updated.rows[0], 200);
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
    return success(res, { id }, 200);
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
    return success(res, saved.rows[0], 200);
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
    return success(res, { copiedCount: copied.rowCount, sourceDate: prevDate }, 200);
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
    return success(res, saved.rows[0], 200);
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
