// Pure decoupled helpers for ISP Support Analytics, Heatmap Matrix,
// Repeat Support / Same Tech Re-visit Alert, and WhatsApp Closing Report.
// Strictly uses Asia/Dhaka timezone for calendar date formatting.

const { parseTechnicianIds } = require('./supportAssigneeSql');

const DHAKA_TZ = 'Asia/Dhaka';

const getDhakaDateParts = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  return {
    year: parts.find((p) => p.type === 'year')?.value || '',
    month: parts.find((p) => p.type === 'month')?.value || '',
    day: parts.find((p) => p.type === 'day')?.value || '',
  };
};

const getDhakaToday = (date = new Date()) => {
  const { year, month, day } = getDhakaDateParts(date);
  return `${year}-${month}-${day}`;
};

const getDhakaMonth = (date = new Date()) => {
  const { year, month } = getDhakaDateParts(date);
  return `${year}-${month}`;
};

const validMonth = (month) => {
  const s = String(month || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return false;
  const [y, m] = s.split('-').map(Number);
  return y >= 1900 && y <= 9999 && m >= 1 && m <= 12;
};

const validDate = (dateStr) => {
  const s = String(dateStr || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const previousDateStr = (dateStr) => {
  if (!validDate(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
};

const formatDisplayDate = (dateStr) => {
  if (!validDate(String(dateStr || '').slice(0, 10))) return String(dateStr || '—');
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, d)));
};

const formatResolutionDuration = (minutes) => {
  if (minutes === null || minutes === undefined || !Number.isFinite(Number(minutes)) || Number(minutes) < 0) {
    return '—';
  }
  const mins = Math.round(Number(minutes));
  if (mins < 60) return `${mins} mins`;
  const hrs = mins / 60;
  if (hrs < 24) {
    const rounded = Math.round(hrs * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} ${rounded === 1 ? 'hr' : 'hrs'}`;
  }
  const days = Math.floor(mins / 1440);
  const remHrs = Math.round((mins % 1440) / 60);
  return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
};

const computeResolutionMinutes = (ticket) => {
  const startRaw = ticket?.opened_at || ticket?.created_at;
  const endRaw = ticket?.resolved_at || ticket?.closed_at;
  if (!startRaw || !endRaw) return null;
  const start = new Date(startRaw).getTime();
  const end = new Date(endRaw).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return (end - start) / 60000;
};

const getInitials = (name) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const normalizeCategoryKey = (ticket) => {
  const name = String(ticket?.category_name || ticket?.category_label || 'Uncategorized').trim();
  return name || 'Uncategorized';
};

/**
 * Build Branch & Category-wise Technician Monthly Heatmap Matrix (Feature #5).
 * Confirmed rule: Credit BOTH primary (assigned_to) and additional assigned technicians.
 */
const buildHeatmapMatrix = ({ tickets = [], categories = [], technicians = [], month = '' }) => {
  const categoryList = [];
  const catSeen = new Set();
  for (const cat of categories) {
    const id = Number(cat.id);
    if (!Number.isInteger(id) || catSeen.has(id)) continue;
    // Exclude legacy special categories from matrix columns unless tickets use them
    const normName = String(cat.name || '').toLowerCase();
    if (normName === 'qc_support' || normName === 'on_call_support') continue;
    catSeen.add(id);
    categoryList.push({
      id,
      key: String(id),
      name: String(cat.name || '').trim(),
      label: String(cat.name_bn || cat.name || `Category ${id}`).trim(),
    });
  }

  const techMap = new Map();
  for (const t of technicians) {
    const id = Number(t.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    techMap.set(id, {
      id,
      name: String(t.full_name || t.name || `Tech ${id}`).trim(),
      initials: getInitials(t.full_name || t.name || `T${id}`),
      office_name: String(t.work_location || t.office_name || '').trim(),
      counts: {},
      total: 0,
    });
  }

  const columnTotals = {};
  const categoryTotalsByKey = new Map();
  let resolutionSum = 0;
  let resolutionCount = 0;
  let maxCellCount = 0;
  let creditedAssignments = 0;

  for (const ticket of tickets) {
    const dur = computeResolutionMinutes(ticket);
    if (dur !== null) {
      resolutionSum += dur;
      resolutionCount += 1;
    }

    const catKey = ticket.category_id ? String(Number(ticket.category_id)) : 'uncategorized';
    const catLabel = normalizeCategoryKey(ticket);
    if (!categoryList.some((c) => c.key === catKey)) {
      categoryList.push({
        id: ticket.category_id ? Number(ticket.category_id) : null,
        key: catKey,
        name: catKey,
        label: catLabel,
      });
    }

    categoryTotalsByKey.set(catKey, (categoryTotalsByKey.get(catKey) || 0) + 1);

    const assignedIds = parseTechnicianIds(ticket);
    if (!assignedIds.length) continue;

    for (const techId of assignedIds) {
      if (!techMap.has(techId)) {
        const fallbackName = ticket._techNames?.get(techId) ||
          (Number(ticket.assigned_to) === techId && ticket.assigned_to_name ? ticket.assigned_to_name : `Tech #${techId}`);
        techMap.set(techId, {
          id: techId,
          name: String(fallbackName).trim(),
          initials: getInitials(fallbackName),
          office_name: String(ticket.office_name || '').trim(),
          counts: {},
          total: 0,
        });
      }
      const row = techMap.get(techId);
      const next = (row.counts[catKey] || 0) + 1;
      row.counts[catKey] = next;
      row.total += 1;
      columnTotals[catKey] = (columnTotals[catKey] || 0) + 1;
      creditedAssignments += 1;
      if (next > maxCellCount) maxCellCount = next;
    }
  }

  const rows = Array.from(techMap.values())
    .sort((a, b) => (b.total - a.total) || a.name.localeCompare(b.name));

  const topPerformer = rows.find((r) => r.total > 0) || null;
  let topCategory = null;
  for (const cat of categoryList) {
    const count = categoryTotalsByKey.get(cat.key) || 0;
    if (count > 0 && (!topCategory || count > topCategory.count)) {
      topCategory = { key: cat.key, label: cat.label, count };
    }
  }

  const avgResolutionMinutes = resolutionCount > 0 ? resolutionSum / resolutionCount : null;

  return {
    month,
    summary: {
      totalTicketsSolved: tickets.length,
      totalCreditedAssignments: creditedAssignments,
      activeTechnicians: rows.filter((r) => r.total > 0).length,
      topPerformer: topPerformer ? { id: topPerformer.id, name: topPerformer.name, count: topPerformer.total } : null,
      topCategory,
      avgResolutionMinutes: avgResolutionMinutes !== null ? Math.round(avgResolutionMinutes) : null,
      avgResolutionLabel: avgResolutionMinutes !== null ? formatResolutionDuration(avgResolutionMinutes) : '—',
      maxCellCount,
    },
    categories: categoryList,
    rows,
    columnTotals,
    grandTotal: creditedAssignments,
  };
};

/**
 * Build Repeat Support & Recurring Issue Analysis Report (Feature #6).
 * Confirmed rule: >= 2 tickets for the same PPPoE user in the selected month triggers Repeat Support.
 * Same Tech Re-visit Alert triggers when the same technician handles >= 2 visits for that user in the month.
 */
const buildRepeatSupportReport = ({ tickets = [], month = '', techNameById = new Map() }) => {
  const byUser = new Map();

  for (const ticket of tickets) {
    const userId = String(ticket.user_id || ticket.pppoe_username || '').trim();
    if (!userId) continue;
    const userKey = userId.toLowerCase();
    if (!byUser.has(userKey)) {
      byUser.set(userKey, {
        userId,
        customerName: String(ticket.customer_name || userId).trim(),
        phone: String(ticket.phone || '').trim(),
        branch: String(ticket.office_name || 'Corporate Office').trim(),
        tickets: [],
      });
    }
    byUser.get(userKey).tickets.push(ticket);
  }

  const totalMonthlyTickets = tickets.length;
  const repeatUsers = [];
  let repeatSupportTickets = 0;
  const recurringCategoryGlobal = new Map();

  for (const group of byUser.values()) {
    if (group.tickets.length < 2) continue;

    // Sort chronologically for the timeline
    const visits = [...group.tickets].sort((a, b) => {
      const ta = new Date(a.created_at || 0).getTime();
      const tb = new Date(b.created_at || 0).getTime();
      if (ta !== tb) return ta - tb;
      return Number(a.id || 0) - Number(b.id || 0);
    });

    repeatSupportTickets += visits.length;

    const catCounts = new Map();
    const techCounts = new Map();
    const techVisitSeen = new Map();

    const timeline = visits.map((visit) => {
      const catLabel = normalizeCategoryKey(visit);
      catCounts.set(catLabel, (catCounts.get(catLabel) || 0) + 1);
      recurringCategoryGlobal.set(catLabel, (recurringCategoryGlobal.get(catLabel) || 0) + 1);

      const assignedIds = parseTechnicianIds(visit);
      const techs = assignedIds.map((id) => {
        const name = techNameById.get(id) ||
          (Number(visit.assigned_to) === id && visit.assigned_to_name ? visit.assigned_to_name : `Tech #${id}`);
        techCounts.set(id, { id, name, count: (techCounts.get(id)?.count || 0) + 1 });
        const seen = (techVisitSeen.get(id) || 0) + 1;
        techVisitSeen.set(id, seen);
        return {
          id,
          name,
          initials: getInitials(name),
          visitNumber: seen,
          isRevisit: seen >= 2,
        };
      });

      const durMins = computeResolutionMinutes(visit);
      const isRevisitVisit = techs.some((t) => t.isRevisit);

      return {
        id: Number(visit.id),
        ticketNo: visit.ticket_no || `TKT-${visit.id}`,
        date: visit.created_date ? String(visit.created_date).slice(0, 10) : getDhakaToday(new Date(visit.created_at)),
        displayDate: formatDisplayDate(visit.created_date || getDhakaToday(new Date(visit.created_at))),
        category: catLabel,
        status: visit.status || 'new',
        resolutionMinutes: durMins !== null ? Math.round(durMins) : null,
        resolutionDuration: durMins !== null ? formatResolutionDuration(durMins) : 'Open',
        action: String(visit.resolution_note || visit.description || visit.subject || '—').trim(),
        technicians: techs,
        sameTechRevisit: isRevisitVisit,
        isOnCall: Boolean(visit.is_on_call),
        isPriorityUser: Boolean(visit.is_priority_user),
        isVipUser: Boolean(visit.is_vip_user),
      };
    });

    const categories = Array.from(catCounts.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => (b.count - a.count) || a.label.localeCompare(b.label));

    const technicians = Array.from(techCounts.values())
      .sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name))
      .map((t) => ({ ...t, hasRevisitAlert: t.count >= 2 }));

    const hasSameTechRevisitAlert = technicians.some((t) => t.hasRevisitAlert);
    const hasActiveTicket = visits.some((v) => !['closed', 'resolved', 'cancelled'].includes(String(v.status || '')));

    repeatUsers.push({
      userId: group.userId,
      customerName: group.customerName,
      phone: group.phone,
      branch: group.branch,
      totalVisits: visits.length,
      categoryCount: categories.length,
      categories,
      categoriesSummary: `${categories.length} ${categories.length === 1 ? 'Category' : 'Categories'}: ${categories.map((c) => `${c.label} (${c.count})`).join(', ')}`,
      uniqueTechCount: technicians.length,
      technicians,
      hasSameTechRevisitAlert,
      hasActiveTicket,
      timeline,
    });
  }

  repeatUsers.sort((a, b) =>
    (b.totalVisits - a.totalVisits) ||
    (Number(b.hasSameTechRevisitAlert) - Number(a.hasSameTechRevisitAlert)) ||
    a.userId.localeCompare(b.userId)
  );

  let topRecurringIssue = null;
  for (const [label, count] of recurringCategoryGlobal.entries()) {
    if (!topRecurringIssue || count > topRecurringIssue.count) {
      topRecurringIssue = { label, count };
    }
  }

  const repeatPct = totalMonthlyTickets > 0
    ? Math.round((repeatSupportTickets / totalMonthlyTickets) * 1000) / 10
    : 0;

  return {
    month,
    summary: {
      totalMonthlyTickets,
      repeatSupportTickets,
      repeatSupportPercent: repeatPct,
      affectedRepeatUsers: repeatUsers.length,
      sameTechRevisitUsers: repeatUsers.filter((u) => u.hasSameTechRevisitAlert).length,
      topRecurringIssue,
    },
    rows: repeatUsers,
  };
};

const formatTime12h = (timeStr) => {
  const raw = String(timeStr || '').trim();
  if (!raw) return '—';
  if (/\b(am|pm)\b/i.test(raw)) return raw;
  const m = raw.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return raw;
  const hour24 = Number(m[1]);
  const mins = m[2];
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 || 12;
  return `${String(hour12).padStart(2, '0')}:${mins} ${period}`;
};

/**
 * Format WhatsApp Closing Report text (Feature #4).
 */
const formatWhatsAppClosingReport = ({
  date,
  officeName,
  closingLog = {},
  summary = {},
  teams = [],
}) => {
  const displayDate = formatDisplayDate(date);
  const opening = formatTime12h(closingLog.opening_time || '09:30');
  const closing = formatTime12h(closingLog.closing_time || '19:30');
  const onuOpen = Number(closingLog.onu_open_count || 0);
  const maint = Number(closingLog.maintenance_count || 0);
  const slotting = closingLog.slotting_breakdown || {};
  const extra = closingLog.extra_metrics || {};
  const nc = summary.newConnection || {};
  const cs = summary.customerService || {};

  const pad = (n) => String(Number(n || 0)).padStart(2, '0');
  const lines = [
    `*ISP DAILY OPERATIONS (${officeName})*`,
    `Date: ${displayDate}`,
    `Opening: ${opening} | Closed: ${closing}`,
    `ONU Open: ${pad(onuOpen)} | Maintenance: ${pad(maint)}`,
    '',
    `*1. New Connection — Total: ${pad(nc.total)}*`,
    `• Fiber Optic: ${pad(nc.fiber)}`,
    `• Re-Connection: ${pad(nc.reConnection)}`,
    `• Conseal: ${pad(nc.conseal)}`,
    '',
    `*2. Slotting Connection — Total: ${pad(summary.slottingTotal)}*`,
    `• Fiber to Fiber: ${pad(slotting.fiber_to_fiber)}`,
    `• Cat to Fiber: ${pad(slotting.cat_to_fiber)}`,
    `• Conseal to Fiber: ${pad(slotting.console_to_fiber)}`,
    `• Room Shifting: ${pad(slotting.room_shifting)}`,
    '',
    `*3. Customer Service — Total: ${pad(cs.total)}*`,
    `• No Connection: ${pad(cs.noConnection)} | DB Issue: ${pad(cs.dbIssue)}`,
    `• Frequently Disconnect: ${pad(cs.frequentlyDisconnect)} | DHCP: ${pad(cs.dhcp)}`,
    `• Router Configure: ${pad(cs.routerConfigure)} | Password Change: ${pad(cs.passwordChange)}`,
    `• ONU LOSS: ${pad(cs.onuLoss)} | Slow/Other: ${pad(cs.others)}`,
  ];

  const activeTeams = teams.filter((t) => (t.members && t.members.length > 0) || t.taskTotal > 0);
  if (activeTeams.length) {
    lines.push('', '*Team Deployment Summary*');
    for (const t of activeTeams) {
      const memberNames = (t.members || []).map((m) => m.name).join(', ') || 'Unassigned';
      lines.push(`• ${t.team_code} (${memberNames}): ${t.completedCount}/${t.taskTotal} done`);
    }
  }

  const extraParts = [
    Number(extra.wall_fees || 0) > 0 ? `Wall Fees: ${pad(extra.wall_fees)}` : '',
    Number(extra.area_maintenance || 0) > 0 ? `Area Maint: ${pad(extra.area_maintenance)}` : '',
    Number(extra.vlan_maintenance || 0) > 0 ? `VLAN Maint: ${pad(extra.vlan_maintenance)}` : '',
    Number(extra.tj_box_repair || 0) > 0 ? `TJ Box Repair: ${pad(extra.tj_box_repair)}` : '',
  ].filter(Boolean);
  if (extraParts.length) {
    lines.push('', `*4. Maintenance & Extra*`, `• ${extraParts.join(' | ')}`);
  }

  if (closingLog.custom_notes && String(closingLog.custom_notes).trim()) {
    lines.push('', `Note: ${String(closingLog.custom_notes).trim()}`);
  }

  return lines.join('\n');
};

module.exports = {
  DHAKA_TZ,
  getDhakaToday,
  getDhakaMonth,
  validMonth,
  validDate,
  previousDateStr,
  formatDisplayDate,
  formatTime12h,
  formatResolutionDuration,
  computeResolutionMinutes,
  getInitials,
  buildHeatmapMatrix,
  buildRepeatSupportReport,
  formatWhatsAppClosingReport,
};
