const pool = require('../utilities/db');
const { success, fail, notFound, serverError } = require('../utilities/apiResponse');
const { syncConfiguredDevices } = require('../services/mikrotikSupportService');
const { normalizeOfficeName, ALLOWED_OFFICE_NAMES } = require('../constants/branches');

const allowedStatuses = new Set(['new','assigned','in_progress','waiting_customer','waiting_vendor','resolved','verification_pending','closed','reopened','cancelled']);

// Standard ticket number: SUP-YYYYMMDD-XXXX where XXXX is zero-padded daily sequence (0001, 0002 ...)
// Uses support_ticket_counters table for atomic per-day increment, timezone Asia/Dhaka
const generateTicketNo = async (client) => {
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }); // YYYY-MM-DD
  const datePart = todayStr.replace(/-/g, '');
  const res = await client.query(
    `INSERT INTO support_ticket_counters (date, last_seq)
     VALUES ($1::date, 1)
     ON CONFLICT (date) DO UPDATE SET last_seq = support_ticket_counters.last_seq + 1, updated_at = NOW()
     RETURNING last_seq`,
    [todayStr]
  );
  const seq = res.rows[0].last_seq;
  return `SUP-${datePart}-${String(seq).padStart(4, '0')}`;
};

const searchCustomers = async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return success(res, []);
    const rows = await pool.query(`SELECT id, router_id, pppoe_username, package_profile, service, remote_address, disabled, is_online, comment_raw,
      COALESCE(manual_phone, phone) AS phone, alternate_phones, COALESCE(manual_address, address) AS address, parse_status, last_synced_at
      FROM network_customers WHERE pppoe_username ILIKE $1 OR COALESCE(manual_phone, phone, '') ILIKE $1 OR comment_raw ILIKE $1
      ORDER BY is_online DESC, disabled ASC, pppoe_username ASC LIMIT 30`, [`%${q}%`]);
    return success(res, rows.rows);
  } catch (error) { return serverError(res, error); }
};

const listTickets = async (req, res) => {
  try {
    const status = String(req.query.status || '').trim();
    const q = String(req.query.q || '').trim();
    const searchBy = String(req.query.searchBy || '').trim();
    const officeRaw = String(req.query.office || req.query.zone || '').trim();
    const office = officeRaw ? normalizeOfficeName(officeRaw) : '';
    const categoryId = String(req.query.category_id || req.query.categoryId || '').trim();
    const priority = String(req.query.priority || '').trim();
    const assignee = String(req.query.assignee || '').trim();
    const creator = String(req.query.creator || '').trim();
    const complaintNo = String(req.query.complaintNo || req.query.complaint_no || '').trim();
    const fromDate = String(req.query.fromDate || '').trim();
    const toDate = String(req.query.toDate || '').trim();
    const closeDate = String(req.query.closeDate || '').trim();
    const isHistory = req.query.isHistory === 'true';

    const params = [];
    const where = [];

    if (status) {
      const statuses = String(status).split(',').map(s=>s.trim()).filter(s=>allowedStatuses.has(s));
      if (statuses.length === 1) {
        params.push(statuses[0]);
        where.push(`t.status = $${params.length}`);
      } else if (statuses.length > 1) {
        // use ANY with array for IN semantics
        params.push(statuses);
        where.push(`t.status = ANY($${params.length}::text[])`);
      }
    }

    if (office && office !== 'All') {
      // support both office_name and legacy zone for back-compat
      params.push(office);
      where.push(`(t.office_name = $${params.length} OR t.zone = $${params.length})`);
    }

    if (categoryId && /^\d+$/.test(categoryId)) {
      params.push(Number(categoryId));
      where.push(`t.category_id = $${params.length}`);
    }

    if (priority && ['critical','high','medium','low'].includes(priority)) {
      params.push(priority);
      where.push(`t.priority = $${params.length}`);
    }

    if (assignee) {
      // assigned_to is INTEGER FK to users; filter by user name or id
      params.push(`%${assignee}%`);
      where.push(`(au.full_name ILIKE $${params.length} OR CAST(t.assigned_to AS TEXT) ILIKE $${params.length})`);
    }

    if (creator) {
      params.push(`%${creator}%`);
      where.push(`(cu.full_name ILIKE $${params.length} OR CAST(t.created_by AS TEXT) ILIKE $${params.length})`);
    }

    if (complaintNo) {
      params.push(`%${complaintNo}%`);
      where.push(`(t.complaint_no ILIKE $${params.length} OR t.ticket_no ILIKE $${params.length})`);
    }

    if (fromDate) {
      params.push(fromDate);
      where.push(`DATE(t.created_at AT TIME ZONE 'Asia/Dhaka') >= $${params.length}::date`);
    }
    if (toDate) {
      params.push(toDate);
      where.push(`DATE(t.created_at AT TIME ZONE 'Asia/Dhaka') <= $${params.length}::date`);
    }

    if (closeDate) {
      params.push(closeDate);
      where.push(`DATE(t.closed_at AT TIME ZONE 'Asia/Dhaka') = $${params.length}::date`);
    }

    if (isHistory) {
      where.push(`t.status IN ('closed', 'resolved')`);
    }

    if (q) {
      const like = `%${q}%`;
      params.push(like);
      const p = params.length;
      if (searchBy === 'phone') {
        where.push(`COALESCE(c.manual_phone,c.phone,'') ILIKE $${p}`);
      } else if (searchBy === 'username') {
        where.push(`(c.pppoe_username ILIKE $${p} OR t.ticket_no ILIKE $${p})`);
      } else if (searchBy === 'customer_name') {
        where.push(`(t.customer_snapshot->>'name' ILIKE $${p} OR c.pppoe_username ILIKE $${p})`);
      } else {
        where.push(`(t.ticket_no ILIKE $${p} OR t.subject ILIKE $${p} OR t.complaint_no ILIKE $${p} OR c.pppoe_username ILIKE $${p} OR COALESCE(c.manual_phone,c.phone,'') ILIKE $${p})`);
      }
    }

    const queryStr = `SELECT t.*, c.pppoe_username, c.package_profile, COALESCE(c.manual_phone,c.phone) AS phone, COALESCE(c.manual_address,c.address) AS address, cat.name_bn AS category_name,
      v.id AS verification_id, v.is_verified, v.feedback_remarks,
      au.full_name AS assigned_to_name,
      cu.full_name AS created_by_name
      FROM support_tickets t 
      LEFT JOIN network_customers c ON c.id=t.customer_id 
      LEFT JOIN support_categories cat ON cat.id=t.category_id
      LEFT JOIN support_verifications v ON v.ticket_id=t.id
      LEFT JOIN users au ON au.id = t.assigned_to
      LEFT JOIN users cu ON cu.id = t.created_by
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} 
      ORDER BY t.created_at DESC LIMIT 1000`;

    const result = await pool.query(queryStr, params);
    return success(res, result.rows);
  } catch (error) { return serverError(res, error); }
};

const getDashboard = async (req, res) => {
  try {
    const officeRaw = String(req.query.office || req.query.zone || '').trim();
    const office = officeRaw ? normalizeOfficeName(officeRaw) : '';
    const params = [];
    let whereClause = '';
    if (office && office !== 'All') {
      params.push(office);
      whereClause = `WHERE office_name = $1`;
    }

    const [counts, overdueRes, responseTimeRes, categories, technicians] = await Promise.all([
      pool.query(`SELECT status, COUNT(*)::int AS count FROM support_tickets ${whereClause} GROUP BY status`, params),
      pool.query(`SELECT COUNT(*)::int AS overdue FROM support_tickets ${whereClause ? whereClause + ' AND' : 'WHERE'} due_at < NOW() AND status NOT IN ('closed','cancelled')`, params),
      pool.query(`SELECT COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (first_response_at - created_at))))::int, 0) AS seconds FROM support_tickets ${whereClause ? whereClause + ' AND' : 'WHERE'} first_response_at IS NOT NULL`, params),
      pool.query(`SELECT id, name, name_bn, default_priority FROM support_categories WHERE is_active=TRUE ORDER BY sort_order, name`),
      pool.query(`SELECT id, full_name, phone FROM users WHERE LOWER(status)='active' AND department='Network Operation' AND designation ILIKE '%technician%' ORDER BY full_name`)
    ]);

    const statusCounts = Object.fromEntries(counts.rows.map((r) => [r.status, r.count]));
    return success(res, {
      counts: statusCounts,
      totalTickets: Object.values(statusCounts).reduce((total, count) => total + Number(count || 0), 0),
      avgResponseSeconds: Number(responseTimeRes.rows[0].seconds || 0),
      overdue: overdueRes.rows[0].overdue,
      categories: categories.rows,
      technicians: technicians.rows
    });
  } catch (error) { return serverError(res, error); }
};

const createTicket = async (req, res) => {
  const client = await pool.connect();
  try {
    const { customer_id, category_id, subject, description, source = 'phone', priority = 'medium', office_name = 'Corporate Office', connection_type = 'Fiber', send_sms = false, complaint_no = null, zone = null } = req.body || {};
    const normalizedOffice = normalizeOfficeName(office_name);
    if (!ALLOWED_OFFICE_NAMES.has(normalizedOffice) && !ALLOWED_OFFICE_NAMES.has(String(office_name).trim())) {
      // allow but normalize to Corporate Office if unknown to avoid DB bloat
    }
    if (!String(subject || '').trim()) return fail(res, 'Subject is required.');
    if (!customer_id) return fail(res, 'Please select a MikroTik customer.');
    if (!normalizedOffice) return fail(res, 'Please select Office / Branch.');
    const customer = await client.query(`SELECT id, router_id, pppoe_username, package_profile, remote_address, disabled, is_online, comment_raw, COALESCE(manual_phone,phone) AS phone, COALESCE(manual_address,address) AS address, last_synced_at FROM network_customers WHERE id=$1`, [customer_id]);
    if (!customer.rowCount) return fail(res, 'Customer not found.', 404);

    await client.query('BEGIN');
    const ticketNo = await generateTicketNo(client);
    const created = await client.query(`INSERT INTO support_tickets 
      (ticket_no, customer_id, customer_snapshot, category_id, subject, description, source, priority, office_name, connection_type, complaint_no, zone, created_by, updated_by)
      VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13) RETURNING *`, 
      [ticketNo, customer_id, JSON.stringify(customer.rows[0]), category_id || null, String(subject).trim(), String(description || '').trim() || null, source, priority, normalizedOffice, connection_type, String(complaint_no || '').trim() || null, String(zone || normalizedOffice).trim() || null, req.user?.id || null]);
    
    await client.query(`INSERT INTO support_ticket_events (ticket_id,event_type,message,new_status,created_by) VALUES ($1,'created',$2,'new',$3)`, [created.rows[0].id, 'Ticket created', req.user?.id || null]);
    if (String(description || '').trim()) {
      await client.query(`INSERT INTO support_ticket_comments (ticket_id, customer_id, comment, created_by) VALUES ($1,$2,$3,$4)`, [created.rows[0].id, customer_id, String(description).trim(), req.user?.id || null]);
    }
    
    await client.query('COMMIT');

    if (send_sms && customer.rows[0].phone) {
      (async () => {
        try {
          const { sendSms, logSms } = require('../utilities/smsService');
          const r = await sendSms({ msisdn: customer.rows[0].phone, sms: `Your support ticket ${created.rows[0].ticket_no} created. SpeedNet will contact you soon.` });
          await logSms({ recipient_phone: customer.rows[0].phone, message_body: `Ticket ${created.rows[0].ticket_no} created`, status: (r.success ? 'Sent' : `Failed: ${r.data?.error_message || r.error}`).substring(0,50), sent_by: req.user?.id || null });
        } catch (e) { console.error('[SMS create] failed:', e.message); }
      })();
    }

    return success(res, created.rows[0], 201);
  } catch (error) { try { await client.query('ROLLBACK'); } catch {} return serverError(res, error); } finally { client.release(); }
};

const getTicket = async (req, res) => {
  try {
    const ticket = await pool.query(`SELECT t.*, c.pppoe_username, c.package_profile, COALESCE(c.manual_phone,c.phone) AS phone, COALESCE(c.manual_address,c.address) AS address, cat.name_bn AS category_name 
      FROM support_tickets t 
      LEFT JOIN network_customers c ON c.id=t.customer_id 
      LEFT JOIN support_categories cat ON cat.id=t.category_id 
      WHERE t.id=$1`, [req.params.id]);
    if (!ticket.rowCount) return notFound(res, 'Ticket not found.');
    
    const events = await pool.query(`SELECT e.*, COALESCE(u.full_name,'') AS actor_name FROM support_ticket_events e LEFT JOIN users u ON u.id=e.created_by WHERE e.ticket_id=$1 ORDER BY e.created_at ASC`, [req.params.id]);
    const verification = await pool.query(`SELECT * FROM support_verifications WHERE ticket_id=$1`, [req.params.id]);

    return success(res, { ticket: ticket.rows[0], events: events.rows, verification: verification.rows[0] || null });
  } catch (error) { return serverError(res, error); }
};

const updateTicket = async (req, res) => {
  const client = await pool.connect();
  try {
    let { status, assigned_to, note, resolution_note, priority, category_id, complain_phone, description, send_sms } = req.body || {};
    if (status && !allowedStatuses.has(status)) return fail(res, 'Invalid ticket status');
    if (priority && !['critical','high','medium','low'].includes(priority)) return fail(res, 'Invalid priority');
    
    // Resolve assigned_to: frontend sends full_name, need user id — exact match only
    let assignedUserId = null;
    let assignFailed = false;
    if (assigned_to !== undefined && assigned_to !== null && String(assigned_to).trim() !== '') {
      const raw = String(assigned_to).trim();
      if (/^\d+$/.test(raw)) {
        assignedUserId = Number(raw);
      } else {
        const found = await client.query(`SELECT id FROM users WHERE TRIM(full_name) ILIKE TRIM($1) LIMIT 1`, [raw]);
        if (found.rowCount) assignedUserId = found.rows[0].id;
        else assignFailed = true;
      }
      if (!assignedUserId && !assignFailed) assignedUserId = null;
    } else if (assigned_to === '') {
      assignedUserId = null;
    }
    if (assignFailed) {
      return fail(res, `Technician "${assigned_to}" not found.`);
    }

    await client.query('BEGIN');
    const existing = await client.query('SELECT * FROM support_tickets WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!existing.rowCount) {
      await client.query('ROLLBACK');
      return notFound(res, 'Ticket not found.');
    }
    const row = existing.rows[0]; 
    let newStatus = status || row.status;
    const isReassigned = assignedUserId !== null && assignedUserId !== row.assigned_to;
    // Workflow: NOC creates Pending (new) → Manager assigns → Processing (assigned) — auto if still pending
    if (isReassigned && ['new','waiting_customer','reopened'].includes(row.status) && (!status || status === row.status)) {
      newStatus = 'assigned';
    }

    const cleanId = parseInt(req.params.id, 10);
    const cleanUserId = req.user?.id ? parseInt(req.user.id, 10) : null;
    const cleanCatId = category_id ? parseInt(category_id, 10) : null;
    const cleanAssigned = assignedUserId ? parseInt(assignedUserId, 10) : null;
    const isUnassign = req.body.assigned_to === '';

    const updated = await client.query(`WITH p AS (
      SELECT $1::int AS id, $2::varchar(30) AS status, $3::int AS assigned_to, $9::boolean AS is_unassign,
             $4::varchar(20) AS priority, $5::int AS category_id,
             $6::text AS description, $7::text AS resolution_note, $8::int AS user_id
    )
    UPDATE support_tickets AS t SET 
      status=p.status, 
      assigned_to=CASE WHEN p.is_unassign THEN NULL ELSE COALESCE(p.assigned_to,t.assigned_to) END, 
      priority=COALESCE(p.priority,t.priority), 
      category_id=COALESCE(p.category_id,t.category_id),
      description=COALESCE(p.description,t.description),
      resolution_note=COALESCE(p.resolution_note,t.resolution_note),
      first_response_at=CASE WHEN t.first_response_at IS NULL AND p.status <> 'new' THEN NOW() ELSE t.first_response_at END,
      resolved_at=CASE WHEN p.status IN ('resolved','closed') AND t.resolved_at IS NULL THEN NOW() ELSE t.resolved_at END,
      closed_at=CASE WHEN p.status='closed' AND t.closed_at IS NULL THEN NOW() ELSE t.closed_at END, 
      updated_by=p.user_id, 
      updated_at=NOW() FROM p WHERE t.id=p.id RETURNING t.*`, 
      [cleanId, String(newStatus), cleanAssigned, priority || null, cleanCatId, description || null, resolution_note || null, cleanUserId, isUnassign]);

    // Build field-level diff for audit trail
    const changes = {};
    const track = (field, oldVal, newVal) => {
      const o = oldVal == null ? '' : String(oldVal);
      const n = newVal == null ? '' : String(newVal);
      if (n && o !== n) changes[field] = { from: o || '-', to: n };
    };
    // priority, category, description, resolution_note, office/connection from body if provided
    if (priority && priority !== row.priority) track('priority', row.priority, priority);
    if (cleanCatId && cleanCatId !== row.category_id) track('category', row.category_id, cleanCatId);
    if (description && String(description).trim() !== String(row.description || '').trim()) track('description', (String(row.description||'').trim().substring(0,30) || '-'), (String(description).trim().substring(0,30) || '-'));
    if (resolution_note && resolution_note !== row.resolution_note) track('resolution_note', (row.resolution_note||'').substring(0,40), (resolution_note||'').substring(0,40));
    if (req.body.office_name && req.body.office_name !== row.office_name) track('office', row.office_name, req.body.office_name);
    if (req.body.connection_type && req.body.connection_type !== row.connection_type) track('connection_type', row.connection_type, req.body.connection_type);

    const hasChanges = Object.keys(changes).length > 0;
    const shouldLog = newStatus !== row.status || note || isReassigned || hasChanges || resolution_note;

    if (shouldLog) {
      let eventType = 'note';
      let msg = note || '';
      if (isReassigned) { eventType = row.assigned_to ? 'reassigned' : 'assigned'; msg = `${eventType === 'reassigned' ? 'Re-assigned' : 'Assigned'} technician: ${assigned_to} (was ${row.assigned_to ? `ID:${row.assigned_to}` : 'Unassigned'})`; }
      else if (newStatus !== row.status) { eventType = 'status_changed'; msg = `Status: ${row.status} → ${newStatus}`; if (note) msg += ` — ${note}`; if (resolution_note && newStatus === 'closed') msg += ` — Report: ${resolution_note.substring(0,80)}`; }
      else if (hasChanges) { eventType = 'edited'; const keys = Object.keys(changes); msg = keys.length === 1 && keys[0] === 'description' ? 'Edited description' : `Edited: ${keys.join(', ')}`; if (note) msg += ` — ${note}`; }
      else if (note) { eventType = 'note'; msg = note; }
      else if (resolution_note) { eventType = 'note'; msg = resolution_note; }

      await client.query(`INSERT INTO support_ticket_events (ticket_id,event_type,message,old_status,new_status,metadata,created_by) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`, 
        [cleanId, eventType, msg, row.status, newStatus, JSON.stringify({ assigned_to: assigned_to || null, changes, note: note || null, resolution_note: resolution_note || null }), cleanUserId]);
    }
    
    await client.query('COMMIT'); 

    // Auto SMS (non-blocking) — keep local only
    if (send_sms || isReassigned) {
      (async () => {
        try {
          const { sendSms, logSms } = require('../utilities/smsService');
          const customerPhone = updated.rows[0].customer_snapshot?.phone || row.customer_snapshot?.phone;
          const techPhoneRow = cleanAssigned ? await pool.query('SELECT phone FROM users WHERE id=$1', [cleanAssigned]) : null;
          const techPhone = techPhoneRow?.rows?.[0]?.phone;
          if (isReassigned && techPhone) {
            const r = await sendSms({ msisdn: techPhone, sms: `New ticket assigned: ${row.ticket_no} - ${updated.rows[0].subject || ''}. Please check office portal.` });
            await logSms({ recipient_phone: techPhone, message_body: `Assigned ${row.ticket_no}`, status: (r.success ? 'Sent' : `Failed: ${r.data?.error_message || r.error}`).substring(0,50), sent_by: cleanUserId });
          }
          if (customerPhone && (newStatus === 'closed' || newStatus === 'resolved')) {
            const r2 = await sendSms({ msisdn: customerPhone, sms: `Your support ticket ${row.ticket_no} is now ${newStatus}. SpeedNet - Thank you.` });
            await logSms({ recipient_phone: customerPhone, message_body: `Ticket ${row.ticket_no} ${newStatus}`, status: (r2.success ? 'Sent' : `Failed: ${r2.data?.error_message || r2.error}`).substring(0,50), sent_by: cleanUserId });
          }
        } catch (e) { console.error('[SMS auto] failed:', e.message); }
      })();
    }

    return success(res, updated.rows[0]);
  } catch (error) { try { await client.query('ROLLBACK'); } catch {} return serverError(res, error); } finally { client.release(); }
};

const deleteTicket = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return fail(res, 'Invalid ticket ID');
    const existing = await pool.query('SELECT id, ticket_no FROM support_tickets WHERE id=$1', [id]);
    if (!existing.rowCount) return notFound(res, 'Ticket not found');
    await pool.query('DELETE FROM support_tickets WHERE id=$1', [id]);
    return success(res, { message: `Ticket ${existing.rows[0].ticket_no} deleted` });
  } catch (error) { return serverError(res, error); }
};

// --- Verification Call Handlers ---
const saveVerificationCall = async (req, res) => {
  try {
    const { ticket_id, q1_technical, q2_media, q3_customercare, q4_payment, q5_service_satisfaction, q6_time_satisfaction, q7_technician_behavior, feedback_remarks } = req.body || {};
    if (!ticket_id) return fail(res, 'Ticket ID required');

    const result = await pool.query(`INSERT INTO support_verifications 
      (ticket_id, q1_technical, q2_media, q3_customercare, q4_payment, q5_service_satisfaction, q6_time_satisfaction, q7_technician_behavior, feedback_remarks, verified_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (ticket_id) DO UPDATE SET
        q1_technical=EXCLUDED.q1_technical,
        q2_media=EXCLUDED.q2_media,
        q3_customercare=EXCLUDED.q3_customercare,
        q4_payment=EXCLUDED.q4_payment,
        q5_service_satisfaction=EXCLUDED.q5_service_satisfaction,
        q6_time_satisfaction=EXCLUDED.q6_time_satisfaction,
        q7_technician_behavior=EXCLUDED.q7_technician_behavior,
        feedback_remarks=EXCLUDED.feedback_remarks,
        verified_by=EXCLUDED.verified_by,
        created_at=NOW()
      RETURNING *`,
      [ticket_id, q1_technical ?? true, q2_media ?? true, q3_customercare ?? true, q4_payment ?? true, q5_service_satisfaction ?? true, q6_time_satisfaction ?? true, q7_technician_behavior ?? true, feedback_remarks || null, req.user?.id || null]
    );

    return success(res, result.rows[0]);
  } catch (error) { return serverError(res, error); }
};

// --- SMS Portal & Template Handlers ---
const getSmsTemplates = async (req, res) => {
  try {
    const result = await pool.query(`SELECT * FROM sms_templates ORDER BY id DESC`);
    return success(res, result.rows);
  } catch (error) { return serverError(res, error); }
};

const createSmsTemplate = async (req, res) => {
  try {
    const { template_name, template_type = 'Custom', message_body } = req.body || {};
    if (!template_name || !message_body) return fail(res, 'Template name & body are required');

    const result = await pool.query(`INSERT INTO sms_templates (template_name, template_type, message_body, created_by)
      VALUES ($1, $2, $3, $4) RETURNING *`, [template_name, template_type, message_body, req.user?.id || null]);
    return success(res, result.rows[0], 201);
  } catch (error) { return serverError(res, error); }
};

const deleteSmsTemplate = async (req, res) => {
  try {
    await pool.query(`DELETE FROM sms_templates WHERE id=$1`, [req.params.id]);
    return success(res, { message: 'Template deleted' });
  } catch (error) { return serverError(res, error); }
};

const addTicketComment = async (req, res) => {
  try {
    const ticketId = parseInt(req.params.id, 10);
    if (isNaN(ticketId)) return fail(res, 'Invalid ticket ID');
    const { comment, is_internal } = req.body || {};
    if (!comment || !String(comment).trim()) return fail(res, 'Comment is required');
    const ticket = await pool.query('SELECT id, customer_id FROM support_tickets WHERE id=$1', [ticketId]);
    if (!ticket.rowCount) return notFound(res, 'Ticket not found');
    const row = await pool.query(
      `INSERT INTO support_ticket_comments (ticket_id, customer_id, comment, is_internal, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [ticketId, ticket.rows[0].customer_id, String(comment).trim(), !!is_internal, req.user?.id || null]
    );
    const enriched = await pool.query(
      `SELECT c.*, u.full_name AS created_by_name FROM support_ticket_comments c LEFT JOIN users u ON u.id=c.created_by WHERE c.id=$1`,
      [row.rows[0].id]
    );
    return success(res, enriched.rows[0]);
  } catch (error) { return serverError(res, error); }
};

const listTicketComments = async (req, res) => {
  try {
    const ticketId = parseInt(req.params.id, 10);
    if (isNaN(ticketId)) return fail(res, 'Invalid ticket ID');
    const ticket = await pool.query('SELECT id, customer_id FROM support_tickets WHERE id=$1', [ticketId]);
    if (!ticket.rowCount) return notFound(res, 'Ticket not found');
    const comments = await pool.query(
      `SELECT c.*, u.full_name AS created_by_name, 'comment'::text AS kind FROM support_ticket_comments c LEFT JOIN users u ON u.id=c.created_by WHERE c.ticket_id=$1 ORDER BY c.created_at ASC`,
      [ticketId]
    );
    const events = await pool.query(
      `SELECT e.*, u.full_name AS created_by_name, 'event'::text AS kind FROM support_ticket_events e LEFT JOIN users u ON u.id=e.created_by WHERE e.ticket_id=$1 ORDER BY e.created_at ASC`,
      [ticketId]
    );
    const verifications = await pool.query(`SELECT v.*, u.full_name AS verified_by_name FROM support_verifications v LEFT JOIN users u ON u.id=v.verified_by WHERE v.ticket_id=$1`, [ticketId]);
    const timeline = [...comments.rows, ...events.rows].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    return success(res, { comments: comments.rows, events: events.rows, verifications: verifications.rows, timeline });
  } catch (error) { return serverError(res, error); }
};

const listCustomerComments = async (req, res) => {
  try {
    const customerId = parseInt(req.params.customerId, 10);
    if (isNaN(customerId)) return fail(res, 'Invalid customer ID');
    const rows = await pool.query(
      `SELECT c.*, t.ticket_no, t.status, t.subject, u.full_name AS created_by_name
       FROM support_ticket_comments c
       LEFT JOIN support_tickets t ON t.id=c.ticket_id
       LEFT JOIN users u ON u.id=c.created_by
       WHERE c.customer_id=$1 ORDER BY c.created_at DESC LIMIT 100`,
      [customerId]
    );
    // also include ticket-level history for the customer
    const tickets = await pool.query(
      `SELECT id, ticket_no, status, subject, description, resolution_note, created_at, resolved_at, closed_at FROM support_tickets WHERE customer_id=$1 ORDER BY created_at DESC LIMIT 20`,
      [customerId]
    );
    const events = await pool.query(
      `SELECT e.*, t.ticket_no, u.full_name AS created_by_name FROM support_ticket_events e
       LEFT JOIN support_tickets t ON t.id=e.ticket_id
       LEFT JOIN users u ON u.id=e.created_by
       WHERE e.ticket_id IN (SELECT id FROM support_tickets WHERE customer_id=$1) ORDER BY e.created_at ASC LIMIT 100`,
      [customerId]
    );
    return success(res, { comments: rows.rows, tickets: tickets.rows, events: events.rows });
  } catch (error) { return serverError(res, error); }
};

const sendSmsPortal = async (req, res) => {
  try {
    const { send_to, template_id, message_body } = req.body || {};
    if (!send_to || !message_body) return fail(res, 'Phone number and message are required');
    const { sendSms, logSms } = require('../utilities/smsService');
    const result = await sendSms({ msisdn: send_to, sms: message_body });
    const status = (result.success ? 'Sent' : `Failed: ${result.data?.error_message || result.error || 'Unknown'}`).substring(0, 50);
    const log = await pool.query(`INSERT INTO sms_logs (recipient_phone, message_body, status, sent_by)
      VALUES ($1, $2, $3, $4) RETURNING *`, [send_to, message_body, status, req.user?.id || null]);
    if (!result.success) return fail(res, `SMS failed: ${result.data?.error_message || result.error || 'Unknown error'}`, 500);
    return success(res, { success: true, message: 'SMS Sent Successfully', log: log.rows[0], provider: result.data });
  } catch (error) { return serverError(res, error); }
};

const syncMikrotik = async (req, res) => { try { return success(res, await syncConfiguredDevices()); } catch (error) { return fail(res, error.message, 503); } };
const getSyncRuns = async (req, res) => { try { const r=await pool.query(`SELECT router_id,status,records_seen,records_synced,error_message,started_at,completed_at FROM mikrotik_sync_runs ORDER BY id DESC LIMIT 30`); return success(res,r.rows); } catch(error) { return serverError(res,error); } };

module.exports = { 
  searchCustomers, listTickets, getDashboard, createTicket, getTicket, updateTicket, deleteTicket,
  addTicketComment, listTicketComments, listCustomerComments,
  saveVerificationCall, getSmsTemplates, createSmsTemplate, deleteSmsTemplate, sendSmsPortal,
  syncMikrotik, getSyncRuns 
};
