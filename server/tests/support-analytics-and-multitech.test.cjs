const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ADDITIONAL_TECH_EXISTS_SQL,
  assignedToUserSql,
  parseTechnicianIds,
  isUserAssignedToTicket,
} = require('../utilities/supportAssigneeSql');

const {
  validDate,
  validMonth,
  previousDateStr,
  formatTime12h,
  formatResolutionDuration,
  computeResolutionMinutes,
  buildHeatmapMatrix,
  buildRepeatSupportReport,
  formatWhatsAppClosingReport,
} = require('../utilities/supportAnalyticsUtils');

test('parseTechnicianIds handles primary, arrays, numeric strings, JSON strings, duplicates, and malformed inputs', () => {
  assert.deepEqual(
    parseTechnicianIds({ assigned_to: 10, additional_technician_ids: [10, '12', 15, 'bad', -1, 0, null] }),
    [10, 12, 15]
  );
  assert.deepEqual(
    parseTechnicianIds({ assigned_to: '7', additional_technician_ids: '["8", 9, 7]' }),
    [7, 8, 9]
  );
  assert.deepEqual(
    parseTechnicianIds({ assigned_to: null, additional_technician_ids: '{not-json' }),
    []
  );
  assert.deepEqual(parseTechnicianIds({}), []);
});

test('isUserAssignedToTicket recognizes primary and additional technicians only', () => {
  const ticket = { assigned_to: 4, additional_technician_ids: [9, '14'] };
  assert.equal(isUserAssignedToTicket(ticket, 4), true);
  assert.equal(isUserAssignedToTicket(ticket, '9'), true);
  assert.equal(isUserAssignedToTicket(ticket, 14), true);
  assert.equal(isUserAssignedToTicket(ticket, 99), false);
  assert.equal(isUserAssignedToTicket(ticket, 0), false);
  assert.equal(isUserAssignedToTicket(ticket, 'abc'), false);
});

test('SQL helpers generate guarded JSONB multi-technician membership checks', () => {
  const extraSql = ADDITIONAL_TECH_EXISTS_SQL('st', '$2');
  assert.ok(extraSql.includes("jsonb_typeof(st.additional_technician_ids) = 'array'"));
  assert.ok(extraSql.includes("^[0-9]{1,18}$"));
  assert.ok(extraSql.includes('$2'));

  const combined = assignedToUserSql('t', '$3');
  assert.ok(combined.includes('t.assigned_to = $3'));
  assert.ok(combined.includes('OR EXISTS'));
});

test('date and month validators enforce real calendar dates', () => {
  assert.equal(validMonth('2026-11'), true);
  assert.equal(validMonth('2026-13'), false);
  assert.equal(validMonth('26-11'), false);

  assert.equal(validDate('2026-02-28'), true);
  assert.equal(validDate('2026-02-29'), false);
  assert.equal(validDate('2024-02-29'), true);
  assert.equal(validDate('2026-12-32'), false);

  assert.equal(previousDateStr('2026-03-01'), '2026-02-28');
  assert.equal(previousDateStr('2026-01-01'), '2025-12-31');
  assert.equal(previousDateStr('invalid'), '');
});

test('duration helpers compute and format resolution times accurately', () => {
  assert.equal(formatResolutionDuration(null), '—');
  assert.equal(formatResolutionDuration(45), '45 mins');
  assert.equal(formatResolutionDuration(60), '1 hr');
  assert.equal(formatResolutionDuration(90), '1.5 hrs');
  assert.equal(formatResolutionDuration(1500), '1d 1h');

  assert.equal(
    computeResolutionMinutes({
      opened_at: '2026-11-10T04:00:00Z',
      resolved_at: '2026-11-10T05:30:00Z',
    }),
    90
  );
  assert.equal(
    computeResolutionMinutes({
      opened_at: '2026-11-10T06:00:00Z',
      resolved_at: '2026-11-10T05:00:00Z',
    }),
    null
  );
});

test('buildHeatmapMatrix credits both primary and additional technicians and skips legacy qc/on_call columns unless used', () => {
  const result = buildHeatmapMatrix({
    month: '2026-11',
    categories: [
      { id: 1, name: 'pon_blink', name_bn: 'PON Blink' },
      { id: 2, name: 'onu_loss', name_bn: 'ONU LOSS' },
      { id: 912, name: 'qc_support', name_bn: 'QC Support' },
      { id: 918, name: 'on_call_support', name_bn: 'On-Call Support' },
    ],
    technicians: [
      { id: 1, full_name: 'A. Rahman', work_location: 'Corporate Office' },
      { id: 2, full_name: 'M. Karim', work_location: 'Corporate Office' },
    ],
    tickets: [
      {
        id: 101,
        category_id: 1,
        category_name: 'PON Blink',
        assigned_to: 1,
        additional_technician_ids: [2],
        opened_at: '2026-11-01T04:00:00Z',
        resolved_at: '2026-11-01T05:00:00Z',
      },
      {
        id: 102,
        category_id: 1,
        category_name: 'PON Blink',
        assigned_to: 1,
        additional_technician_ids: [],
        opened_at: '2026-11-02T04:00:00Z',
        resolved_at: '2026-11-02T06:00:00Z',
      },
      {
        id: 103,
        category_id: 2,
        category_name: 'ONU LOSS',
        assigned_to: 2,
        additional_technician_ids: [],
        opened_at: '2026-11-03T04:00:00Z',
        resolved_at: '2026-11-03T07:00:00Z',
      },
    ],
  });

  assert.equal(result.categories.length, 2);
  assert.equal(result.summary.totalTicketsSolved, 3);
  assert.equal(result.summary.totalCreditedAssignments, 4);
  assert.equal(result.summary.topPerformer.name, 'A. Rahman');
  assert.equal(result.summary.topPerformer.count, 2);
  assert.equal(result.summary.topCategory.label, 'PON Blink');
  assert.equal(result.summary.topCategory.count, 2);
  assert.equal(result.summary.avgResolutionLabel, '2 hrs');
  assert.equal(result.columnTotals['1'], 3);
  assert.equal(result.columnTotals['2'], 1);
  assert.equal(result.grandTotal, 4);

  const rahman = result.rows.find((r) => r.id === 1);
  const karim = result.rows.find((r) => r.id === 2);
  assert.equal(rahman.counts['1'], 2);
  assert.equal(karim.counts['1'], 1);
  assert.equal(karim.counts['2'], 1);
});

test('buildRepeatSupportReport flags users with >= 2 tickets and triggers Same Tech Re-visit Alert correctly', () => {
  const techNameById = new Map([
    [1, 'A. Rahman'],
    [2, 'T. Ahmed'],
    [3, 'S. Hasan'],
  ]);

  const result = buildRepeatSupportReport({
    month: '2026-11',
    techNameById,
    tickets: [
      // Single-ticket user -> must NOT appear in repeat rows
      {
        id: 1,
        user_id: 'usr-single',
        customer_name: 'Single User',
        category_name: 'Slow Connection',
        assigned_to: 1,
        created_at: '2026-11-01T04:00:00Z',
        created_date: '2026-11-01',
        status: 'closed',
      },
      // Same tech revisits (tech 1 handles 2 visits) -> alert MUST trigger
      {
        id: 2,
        user_id: 'usr-revisit',
        customer_name: 'Revisit User',
        category_name: 'PON Blink',
        assigned_to: 1,
        created_at: '2026-11-02T04:00:00Z',
        created_date: '2026-11-02',
        status: 'closed',
        opened_at: '2026-11-02T04:00:00Z',
        resolved_at: '2026-11-02T04:45:00Z',
        resolution_note: 'Connector cleaned',
      },
      {
        id: 3,
        user_id: 'usr-revisit',
        customer_name: 'Revisit User',
        category_name: 'PON Blink',
        assigned_to: 1,
        additional_technician_ids: [2],
        created_at: '2026-11-09T04:00:00Z',
        created_date: '2026-11-09',
        status: 'open',
        resolution_note: 'Re-spliced drop cable',
        is_vip_user: true,
      },
      // Different techs -> repeat user YES, Same Tech Re-visit Alert NO
      {
        id: 4,
        user_id: 'usr-diff',
        customer_name: 'Different Tech User',
        category_name: 'ONU LOSS',
        assigned_to: 2,
        created_at: '2026-11-05T04:00:00Z',
        created_date: '2026-11-05',
        status: 'closed',
      },
      {
        id: 5,
        user_id: 'usr-diff',
        customer_name: 'Different Tech User',
        category_name: 'ONU LOSS',
        assigned_to: 3,
        created_at: '2026-11-12T04:00:00Z',
        created_date: '2026-11-12',
        status: 'closed',
      },
    ],
  });

  assert.equal(result.summary.totalMonthlyTickets, 5);
  assert.equal(result.summary.repeatSupportTickets, 4);
  assert.equal(result.summary.affectedRepeatUsers, 2);
  assert.equal(result.summary.sameTechRevisitUsers, 1);
  assert.equal(result.summary.repeatSupportPercent, 80);

  const revisitUser = result.rows.find((r) => r.userId === 'usr-revisit');
  assert.ok(revisitUser);
  assert.equal(revisitUser.hasSameTechRevisitAlert, true);
  assert.equal(revisitUser.hasActiveTicket, true);
  assert.equal(revisitUser.timeline[0].sameTechRevisit, false);
  assert.equal(revisitUser.timeline[1].sameTechRevisit, true);
  assert.equal(revisitUser.timeline[1].isVipUser, true);

  const diffUser = result.rows.find((r) => r.userId === 'usr-diff');
  assert.ok(diffUser);
  assert.equal(diffUser.hasSameTechRevisitAlert, false);
});

test('formatTime12h converts 24-hour times to AM/PM and preserves existing AM/PM strings', () => {
  assert.equal(formatTime12h('09:30'), '09:30 AM');
  assert.equal(formatTime12h('19:30'), '07:30 PM');
  assert.equal(formatTime12h('00:15'), '12:15 AM');
  assert.equal(formatTime12h('12:00'), '12:00 PM');
  assert.equal(formatTime12h('08:45 AM'), '08:45 AM');
  assert.equal(formatTime12h(''), '—');
});

test('formatWhatsAppClosingReport includes office, date, AM/PM timings, sections 1-4, active teams, and custom notes', () => {
  const report = formatWhatsAppClosingReport({
    date: '2026-12-02',
    officeName: 'Corporate Office',
    closingLog: {
      opening_time: '09:30',
      closing_time: '19:30',
      onu_open_count: 5,
      maintenance_count: 2,
      slotting_breakdown: {
        fiber_to_fiber: 3,
        cat_to_fiber: 1,
        console_to_fiber: 0,
        room_shifting: 2,
      },
      extra_metrics: {
        wall_fees: 2,
        area_maintenance: 1,
        vlan_maintenance: 0,
        tj_box_repair: 3,
      },
      custom_notes: 'All feeder lines stable.',
    },
    summary: {
      newConnection: { total: 4, fiber: 3, reConnection: 1, conseal: 0 },
      slottingTotal: 6,
      customerService: {
        total: 10,
        noConnection: 2,
        dbIssue: 1,
        frequentlyDisconnect: 2,
        dhcp: 0,
        routerConfigure: 3,
        passwordChange: 1,
        onuLoss: 1,
        others: 0,
      },
    },
    teams: [
      {
        team_code: 'FD1',
        members: [{ name: 'Shahadat' }, { name: 'Akash' }],
        completedCount: 5,
        taskTotal: 6,
      },
      {
        team_code: 'FD2',
        members: [],
        completedCount: 0,
        taskTotal: 0,
      },
    ],
  });

  assert.ok(report.includes('*ISP DAILY OPERATIONS (Corporate Office)*'));
  assert.ok(report.includes('02 Dec 2026'));
  assert.ok(report.includes('Opening: 09:30 AM | Closed: 07:30 PM'));
  assert.ok(report.includes('ONU Open: 05 | Maintenance: 02'));
  assert.ok(report.includes('*1. New Connection — Total: 04*'));
  assert.ok(report.includes('*2. Slotting Connection — Total: 06*'));
  assert.ok(report.includes('*3. Customer Service — Total: 10*'));
  assert.ok(report.includes('*4. Maintenance & Extra*'));
  assert.ok(report.includes('Wall Fees: 02'));
  assert.ok(report.includes('Area Maint: 01'));
  assert.ok(report.includes('TJ Box Repair: 03'));
  assert.ok(!report.includes('VLAN Maint'));
  assert.ok(report.includes('• FD1 (Shahadat, Akash): 5/6 done'));
  assert.ok(!report.includes('FD2'));
  assert.ok(report.includes('Note: All feeder lines stable.'));
});
