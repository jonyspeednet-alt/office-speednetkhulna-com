const pool = require('../utilities/db');
const { success, fail, notFound, serverError } = require('../utilities/apiResponse');
const { syncConfiguredDevices } = require('../services/mikrotikSupportService');
const { normalizeOfficeName, ALLOWED_OFFICE_NAMES } = require('../constants/branches');

const allowedStatuses = new Set(['new','assigned','in_progress','waiting_customer','waiting_vendor','resolved','verification_pending','closed','reopened','cancelled']);
const TERMINAL_STATUSES = new Set(['closed','resolved','cancelled']);
// escape % _ \ for ILIKE: parameter is still parameterized but wildcards inside value must be neutralized
const escapeLike = (s) => String(s).replace(/([%_\\])/g, '\\$1');
const STATUS_TRANSITIONS = {
  new: ['assigned','in_progress','waiting_customer','waiting_vendor','resolved','closed','cancelled'],
  assigned: ['in_progress','waiting_customer','waiting_vendor','resolved','closed','cancelled'],
  in_progress: ['waiting_customer','waiting_vendor','resolved','closed','cancelled'],
  waiting_customer: ['assigned','in_progress','resolved','closed','cancelled'],
  waiting_vendor: ['assigned','in_progress','resolved','closed','cancelled'],
  verification_pending: ['resolved','closed','reopened','assigned'],
  resolved: ['closed','reopened'],
  closed: ['reopened'],
  reopened: ['assigned','in_progress','waiting_customer','waiting_vendor','resolved','closed','cancelled'],
  cancelled: ['reopened']
};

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
    const safe = escapeLike(q);
    const rows = await pool.query(`SELECT id, router_id, pppoe_username, package_profile, service, remote_address, disabled, is_online, comment_raw,
      COALESCE(manual_phone, phone) AS phone, alternate_phones, COALESCE(manual_address, address) AS address, parse_status, last_synced_at
      FROM network_customers WHERE pppoe_username ILIKE $1 ESCAPE '\\' OR COALESCE(manual_phone, phone, '') ILIKE $1 ESCAPE '\\' OR comment_raw ILIKE $1 ESCAPE '\\'
      ORDER BY is_online DESC, disabled ASC, pppoe_username ASC LIMIT 30`, [`%${safe}%`]);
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
    const myUserId = String(req.query.myUserId || req.query.my || '').trim();
    const complaintNo = String(req.query.complaintNo || req.query.complaint_no || '').trim();
    const fromDate = String(req.query.fromDate || '').trim();
    const toDate = String(req.query.toDate || '').trim();
    const closeDate = String(req.query.closeDate || '').trim();
    const isHistory = req.query.isHistory === 'true';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitRaw = parseInt(req.query.limit, 10) || 50;
    const limit = Math.min(200, Math.max(10, limitRaw));
    const offset = (page - 1) * limit;
    const isValidDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));

    const params = [];
    const where = [];

    if (status) {
      const statuses = String(status).split(',').map(s=>s.trim()).filter(s=>allowedStatuses.has(s));
      if (statuses.length === 1) {
        params.push(statuses[0]);
        where.push(`t.status = $${params.length}`);
      } else if (statuses.length > 1) {
        params.push(statuses);
        where.push(`t.status = ANY($${params.length}::text[])`);
      }
    } else if (isHistory) {
      // only apply history filter when no explicit status filter
      where.push(`t.status IN ('closed', 'resolved')`);
    }

    if (office && office !== 'All') {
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

    if (myUserId && /^\d+$/.test(myUserId)) {
      params.push(Number(myUserId));
      where.push(`(t.assigned_to = $${params.length} OR t.created_by = $${params.length})`);
    } else {
      if (assignee) {
        if (/^\d+$/.test(assignee)) {
          params.push(Number(assignee));
          where.push(`t.assigned_to = $${params.length}`);
        } else {
          params.push(`%${escapeLike(assignee)}%`);
          where.push(`au.full_name ILIKE $${params.length} ESCAPE '\\'`);
        }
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

    if (fromDate) {
      if (!isValidDate(fromDate)) return fail(res, 'Invalid fromDate format (YYYY-MM-DD)', 400);
      params.push(fromDate);
      where.push(`DATE(t.created_at AT TIME ZONE 'Asia/Dhaka') >= $${params.length}::date`);
    }
    if (toDate) {
      if (!isValidDate(toDate)) return fail(res, 'Invalid toDate format (YYYY-MM-DD)', 400);
      params.push(toDate);
      where.push(`DATE(t.created_at AT TIME ZONE 'Asia/Dhaka') <= $${params.length}::date`);
    }
    if (closeDate) {
      if (!isValidDate(closeDate)) return fail(res, 'Invalid closeDate format (YYYY-MM-DD)', 400);
      params.push(closeDate);
      where.push(`DATE(t.closed_at AT TIME ZONE 'Asia/Dhaka') = $${params.length}::date`);
    }

    if (q) {
      const safeQ = escapeLike(q);
      const like = `%${safeQ}%`;
      params.push(like);
      const p = params.length;
      if (searchBy === 'phone') {
        where.push(`COALESCE(c.manual_phone,c.phone,'') ILIKE $${p} ESCAPE '\\'`);
      } else if (searchBy === 'username') {
        where.push(`(c.pppoe_username ILIKE $${p} ESCAPE '\\' OR t.ticket_no ILIKE $${p} ESCAPE '\\')`);
      } else if (searchBy === 'customer_name') {
        where.push(`(COALESCE(t.customer_snapshot->>'pppoe_username','') ILIKE $${p} ESCAPE '\\' OR c.pppoe_username ILIKE $${p} ESCAPE '\\' OR COALESCE(c.manual_address,c.address,'') ILIKE $${p} ESCAPE '\\')`);
      } else {
        where.push(`(t.ticket_no ILIKE $${p} ESCAPE '\\' OR t.subject ILIKE $${p} ESCAPE '\\' OR t.complaint_no ILIKE $${p} ESCAPE '\\' OR c.pppoe_username ILIKE $${p} ESCAPE '\\' OR COALESCE(c.manual_phone,c.phone,'') ILIKE $${p} ESCAPE '\\')`);
      }
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const countSql = `SELECT COUNT(*)::int AS total FROM support_tickets t LEFT JOIN network_customers c ON c.id=t.customer_id LEFT JOIN users au ON au.id=t.assigned_to LEFT JOIN users cu ON cu.id=t.created_by LEFT JOIN support_categories cat ON cat.id=t.category_id ${whereSql}`;
    const dataSql = `SELECT t.*, c.pppoe_username, c.package_profile, COALESCE(c.manual_phone,c.phone) AS phone, COALESCE(c.manual_address,c.address) AS address, cat.name_bn AS category_name,
      v.id AS verification_id, v.is_verified, v.feedback_remarks,
      au.full_name AS assigned_to_name,
      cu.full_name AS created_by_name
      FROM support_tickets t 
      LEFT JOIN network_customers c ON c.id=t.customer_id 
      LEFT JOIN support_categories cat ON cat.id=t.category_id
      LEFT JOIN support_verifications v ON v.ticket_id=t.id
      LEFT JOIN users au ON au.id = t.assigned_to
      LEFT JOIN users cu ON cu.id = t.created_by
      ${whereSql} 
      ORDER BY t.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;

    const [countRes, dataRes] = await Promise.all([
      pool.query(countSql, params),
      pool.query(dataSql, [...params, limit, offset])
    ]);
    const total = countRes.rows[0].total;
    // keep backward-compat: if client expects array, also support paginated object
    if (req.query.page || req.query.limit) {
      return success(res, { rows: dataRes.rows, total, page, limit, totalPages: Math.ceil(total / limit) });
    }
    // legacy path without pagination params: return rows array but set header for future
    res.set('X-Total-Count', String(total));
    return success(res, dataRes.rows);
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

    // dashboard filter must consider legacy zone column as well, and technician matching must handle typos
    const dashboardWhere = whereClause ? whereClause.replace('WHERE office_name = $1', `WHERE (office_name = $1 OR zone = $1)`) : '';
    const [counts, overdueRes, responseTimeRes, categories, technicians] = await Promise.all([
      pool.query(`SELECT status, COUNT(*)::int AS count FROM support_tickets ${dashboardWhere} GROUP BY status`, params),
      pool.query(`SELECT COUNT(*)::int AS overdue FROM support_tickets ${dashboardWhere ? dashboardWhere + ' AND' : 'WHERE'} due_at < NOW() AND status NOT IN ('closed','cancelled')`, params),
      pool.query(`SELECT COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (first_response_at - created_at))))::int, 0) AS seconds FROM support_tickets ${dashboardWhere ? dashboardWhere + ' AND' : 'WHERE'} first_response_at IS NOT NULL`, params),
      pool.query(`SELECT id, name, name_bn, default_priority FROM support_categories WHERE is_active=TRUE ORDER BY sort_order, name`),
      pool.query(`SELECT id, full_name, phone FROM users WHERE LOWER(status)='active' AND LOWER(department) LIKE '%network%operation%' AND designation ~* 'tec.*(ician|itian|nician)' ORDER BY full_name`)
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
    const ALLOWED_SOURCES = new Set(['phone','email','walk_in','facebook','other']);
    const ALLOWED_PRIORITIES = new Set(['critical','high','medium','low']);
    const ALLOWED_CONN = new Set(['Fiber','CAT','Console','Wireless','Cat6','Other']);
    let { customer_id, category_id, subject, description, source = 'phone', priority = 'medium', office_name = 'Corporate Office', connection_type = 'Fiber', send_sms = false, complaint_no = null, zone = null } = req.body || {};
    source = String(source).trim().toLowerCase();
    priority = String(priority).trim().toLowerCase();
    connection_type = String(connection_type).trim();
    if (!ALLOWED_SOURCES.has(source)) return fail(res, 'Invalid source', 400);
    if (!ALLOWED_PRIORITIES.has(priority)) return fail(res, 'Invalid priority', 400);
    if (!ALLOWED_CONN.has(connection_type)) connection_type = 'Fiber';
    const normalizedOffice = normalizeOfficeName(office_name);
    if (!ALLOWED_OFFICE_NAMES.has(normalizedOffice)) {
      return fail(res, 'Invalid Office / Branch.', 400);
    }
    if (!String(subject || '').trim()) return fail(res, 'Subject is required.');
    if (String(subject).trim().length > 200) return fail(res, 'Subject must be <= 200 chars.', 400);
    if (String(description || '').trim().length > 2000) return fail(res, 'Description must be <= 2000 chars.', 400);
    if (!customer_id) return fail(res, 'Please select a MikroTik customer.');
    if (!normalizedOffice) return fail(res, 'Please select Office / Branch.');
    if (category_id) {
      const cat = await client.query('SELECT id FROM support_categories WHERE id=$1 AND is_active=TRUE', [Number(category_id)]);
      if (!cat.rowCount) return fail(res, 'Invalid category.', 400);
    }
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
    let { status, assigned_to, note, resolution_note, priority, category_id, complain_phone, description, send_sms, subject, complaint_no } = req.body || {};
    if (status && !allowedStatuses.has(status)) return fail(res, 'Invalid ticket status');
    if (priority && !['critical','high','medium','low'].includes(priority)) return fail(res, 'Invalid priority');
    if (subject !== undefined && subject !== null && String(subject).trim().length > 200) return fail(res, 'Subject must be <= 200 chars.', 400);
    if (description !== undefined && description !== null && String(description).trim().length > 2000) return fail(res, 'Description must be <= 2000 chars.', 400);
    if (complaint_no !== undefined && complaint_no !== null && String(complaint_no).trim().length > 50) return fail(res, 'Complaint number must be <= 50 chars.', 400);
    if (req.body.office_name && !ALLOWED_OFFICE_NAMES.has(normalizeOfficeName(req.body.office_name))) return fail(res, 'Invalid Office / Branch.', 400);
    if (req.body.connection_type && !['Fiber','CAT','Console','Wireless','Cat6','Other'].includes(String(req.body.connection_type).trim())) return fail(res, 'Invalid connection type.', 400);
    if (category_id) {
      const catChk = await pool.query('SELECT id FROM support_categories WHERE id=$1 AND is_active=TRUE', [Number(category_id)]);
      if (!catChk.rowCount) return fail(res, 'Invalid category.', 400);
    }
    
    // Resolve assigned_to: frontend sends full_name or id — validate FK and scope to active technicians
    let assignedUserId = null;
    let assignFailed = false;
    if (assigned_to !== undefined && assigned_to !== null && String(assigned_to).trim() !== '') {
      const raw = String(assigned_to).trim();
      if (/^\d+$/.test(raw)) {
        const chk = await client.query(`SELECT id FROM users WHERE id=$1 AND LOWER(status)='active'`, [Number(raw)]);
        if (chk.rowCount) assignedUserId = Number(raw);
        else assignFailed = true;
      } else {
        const found = await client.query(`SELECT id FROM users WHERE TRIM(full_name) ILIKE TRIM($1) AND LOWER(status)='active' ORDER BY id ASC LIMIT 1`, [raw]);
        if (found.rowCount) assignedUserId = found.rows[0].id;
        else assignFailed = true;
      }
      if (!assignedUserId && !assignFailed) assignedUserId = null;
    } else if (assigned_to === '') {
      assignedUserId = null;
    }
    if (assignFailed) {
      return fail(res, `Technician "${assigned_to}" not found or inactive.`);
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
    const isUnassignAttempt = req.body.assigned_to === '';

    // --- Terminal guard: closed/cancelled cannot be edited without reopen; resolved->closed allowed ---
    const hasEditFields = !!(priority || category_id || (description && String(description).trim() !== String(row.description||'').trim()) || req.body.office_name || req.body.connection_type || req.body.complaint_no || req.body.subject || resolution_note);
    if (TERMINAL_STATUSES.has(row.status)) {
      const isResolvedToClosed = row.status === 'resolved' && newStatus === 'closed';
      if (newStatus !== row.status && newStatus !== 'reopened' && !isResolvedToClosed) {
        await client.query('ROLLBACK');
        return fail(res, `Ticket already ${row.status}. Only ${row.status === 'resolved' ? 'close or reopen' : 'reopen'} is allowed.`, 409);
      }
      if (newStatus === row.status && (isReassigned || isUnassignAttempt || hasEditFields)) {
        await client.query('ROLLBACK');
        return fail(res, `Solved/Closed ticket cannot be edited or re-assigned. Please reopen first.`, 409);
      }
      // resolved->closed is allowed but must not carry re-assign/edit side-effects
      if (isResolvedToClosed && (isReassigned || isUnassignAttempt || hasEditFields)) {
        await client.query('ROLLBACK');
        return fail(res, `Cannot edit/re-assign while closing a resolved ticket. Close first, or reopen to edit.`, 409);
      }
    }

    // --- Status transition validation ---
    if (newStatus !== row.status) {
      const allowed = STATUS_TRANSITIONS[row.status] || [];
      if (!allowed.includes(newStatus)) {
        await client.query('ROLLBACK');
        return fail(res, `Invalid status transition: ${row.status} → ${newStatus}`, 409);
      }
    }

    // Workflow: NOC creates Pending (new) → Manager assigns → Processing (assigned) — auto if still pending
    if (isReassigned && ['new','waiting_customer','reopened'].includes(row.status) && (!status || status === row.status)) {
      newStatus = 'assigned';
    }

    const cleanId = parseInt(req.params.id, 10);
    const cleanUserId = req.user?.id ? parseInt(req.user.id, 10) : null;
    const cleanCatId = category_id ? parseInt(category_id, 10) : null;
    const cleanAssigned = assignedUserId ? parseInt(assignedUserId, 10) : null;
    const isUnassign = isUnassignAttempt;
    const normalizedOffice = req.body.office_name ? normalizeOfficeName(req.body.office_name) : null;
    const connType = req.body.connection_type ? String(req.body.connection_type).trim() : null;
    const cleanSubject = subject !== undefined && String(subject).trim() !== '' ? String(subject).trim() : null;
    const cleanComplaintNo = complaint_no !== undefined && String(complaint_no).trim() !== '' ? String(complaint_no).trim() : null;

    const shouldIncrementReopen = newStatus === 'reopened' && row.status !== 'reopened';
    const updated = await client.query(`WITH p AS (
      SELECT $1::int AS id, $2::varchar(30) AS status, $3::int AS assigned_to, $9::boolean AS is_unassign,
             $4::varchar(20) AS priority, $5::int AS category_id,
             $6::text AS description, $7::text AS resolution_note, $8::int AS user_id,
             $10::varchar(100) AS office_name, $11::varchar(30) AS connection_type, $12::boolean AS inc_reopen,
             $13::varchar(200) AS subject, $14::varchar(50) AS complaint_no
    )
    UPDATE support_tickets AS t SET 
      status=p.status, 
      assigned_to=CASE WHEN p.is_unassign THEN NULL ELSE COALESCE(p.assigned_to,t.assigned_to) END, 
      priority=COALESCE(p.priority,t.priority), 
      category_id=COALESCE(p.category_id,t.category_id),
      subject=COALESCE(p.subject,t.subject),
      complaint_no=COALESCE(p.complaint_no,t.complaint_no),
      description=COALESCE(p.description,t.description),
      resolution_note=COALESCE(p.resolution_note,t.resolution_note),
      office_name=COALESCE(p.office_name,t.office_name),
      zone=COALESCE(p.office_name,t.zone),
      connection_type=COALESCE(p.connection_type,t.connection_type),
      first_response_at=CASE WHEN t.first_response_at IS NULL AND p.status <> 'new' THEN NOW() ELSE t.first_response_at END,
      resolved_at=CASE WHEN p.status='reopened' THEN NULL WHEN p.status IN ('resolved','closed') AND t.resolved_at IS NULL THEN NOW() ELSE t.resolved_at END,
      closed_at=CASE WHEN p.status='reopened' THEN NULL WHEN p.status='closed' AND t.closed_at IS NULL THEN NOW() ELSE t.closed_at END, 
      reopen_count=CASE WHEN p.inc_reopen THEN t.reopen_count + 1 ELSE t.reopen_count END,
      updated_by=p.user_id, 
      updated_at=NOW() FROM p WHERE t.id=p.id RETURNING t.*`, 
      [cleanId, String(newStatus), cleanAssigned, priority || null, cleanCatId, description || null, resolution_note || null, cleanUserId, isUnassign, normalizedOffice, connType, shouldIncrementReopen, cleanSubject, cleanComplaintNo]);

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
    if (cleanSubject && cleanSubject !== row.subject) track('subject', row.subject, cleanSubject);
    if (cleanComplaintNo && cleanComplaintNo !== row.complaint_no) track('complaint_no', row.complaint_no, cleanComplaintNo);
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
    const existing = await pool.query('SELECT id, ticket_no, status FROM support_tickets WHERE id=$1', [id]);
    if (!existing.rowCount) return notFound(res, 'Ticket not found');
    if (TERMINAL_STATUSES.has(existing.rows[0].status)) {
      return fail(res, `Solved/Closed ticket (${existing.rows[0].status}) cannot be deleted. Reopen or contact admin.`, 409);
    }
    await pool.query('DELETE FROM support_tickets WHERE id=$1', [id]);
    return success(res, { message: `Ticket ${existing.rows[0].ticket_no} deleted` });
  } catch (error) { return serverError(res, error); }
};

// --- Verification Call Handlers ---
const saveVerificationCall = async (req, res) => {
  try {
    const { ticket_id, q1_technical, q2_media, q3_customercare, q4_payment, q5_service_satisfaction, q6_time_satisfaction, q7_technician_behavior, feedback_remarks } = req.body || {};
    if (!ticket_id) return fail(res, 'Ticket ID required');
    const ticketCheck = await pool.query('SELECT status FROM support_tickets WHERE id=$1', [ticket_id]);
    if (!ticketCheck.rowCount) return notFound(res, 'Ticket not found');
    if (!['closed','resolved'].includes(ticketCheck.rows[0].status)) {
      return fail(res, 'Verification is allowed only for Solved/Closed tickets.', 409);
    }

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

const updateSmsTemplate = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return fail(res, 'Invalid template ID', 400);
    const { template_name, template_type = 'Custom', message_body } = req.body || {};
    if (!template_name || !String(template_name).trim()) return fail(res, 'Template name is required', 400);
    if (!message_body || !String(message_body).trim()) return fail(res, 'Message body is required', 400);
    if (String(template_name).trim().length > 100) return fail(res, 'Template name must be <= 100 chars', 400);
    if (String(message_body).trim().length > 1000) return fail(res, 'Message body must be <= 1000 chars', 400);
    const existing = await pool.query('SELECT id FROM sms_templates WHERE id=$1', [id]);
    if (!existing.rowCount) return notFound(res, 'Template not found');
    const result = await pool.query(
      `UPDATE sms_templates SET template_name=$1, template_type=$2, message_body=$3, updated_at=NOW() WHERE id=$4 RETURNING *`,
      [String(template_name).trim(), String(template_type).trim() || 'Custom', String(message_body).trim(), id]
    );
    return success(res, result.rows[0]);
  } catch (error) { return serverError(res, error); }
};

const getSmsTemplate = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return fail(res, 'Invalid template ID', 400);
    const result = await pool.query('SELECT * FROM sms_templates WHERE id=$1', [id]);
    if (!result.rowCount) return notFound(res, 'Template not found');
    return success(res, result.rows[0]);
  } catch (error) { return serverError(res, error); }
};

const addTicketComment = async (req, res) => {
  try {
    const ticketId = parseInt(req.params.id, 10);
    if (isNaN(ticketId)) return fail(res, 'Invalid ticket ID');
    const { comment, is_internal } = req.body || {};
    if (!comment || !String(comment).trim()) return fail(res, 'Comment is required');
    const ticket = await pool.query('SELECT id, customer_id, status FROM support_tickets WHERE id=$1', [ticketId]);
    if (!ticket.rowCount) return notFound(res, 'Ticket not found');
    if (TERMINAL_STATUSES.has(ticket.rows[0].status)) {
      return fail(res, `Cannot comment on ${ticket.rows[0].status} ticket. Reopen first.`, 409);
    }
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
  saveVerificationCall, getSmsTemplates, getSmsTemplate, createSmsTemplate, updateSmsTemplate, deleteSmsTemplate, sendSmsPortal,
  syncMikrotik, getSyncRuns 
};
