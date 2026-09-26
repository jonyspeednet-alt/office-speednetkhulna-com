const pool = require('./db');

let initialized = false;
let initializing = false;

const initSupportTables = async () => {
  if (initialized || initializing) return;
  initializing = true;
  try {
    const statements = [
      `CREATE TABLE IF NOT EXISTS network_customers (
        id BIGSERIAL PRIMARY KEY,
        router_id TEXT NOT NULL,
        pppoe_username TEXT NOT NULL,
        package_profile TEXT NULL,
        service TEXT NULL,
        remote_address TEXT NULL,
        disabled BOOLEAN NOT NULL DEFAULT FALSE,
        is_online BOOLEAN NOT NULL DEFAULT FALSE,
        comment_raw TEXT NULL,
        phone TEXT NULL,
        alternate_phones JSONB NOT NULL DEFAULT '[]'::jsonb,
        address TEXT NULL,
        parse_status VARCHAR(30) NOT NULL DEFAULT 'no_phone',
        parse_confidence VARCHAR(20) NOT NULL DEFAULT 'low',
        manual_phone TEXT NULL,
        manual_address TEXT NULL,
        last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(router_id, pppoe_username)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_network_customers_search ON network_customers (pppoe_username)`,
      `CREATE INDEX IF NOT EXISTS idx_network_customers_phone ON network_customers (phone)`,
      `ALTER TABLE network_customers ADD COLUMN IF NOT EXISTS vlan_id TEXT NULL`,
      `ALTER TABLE network_customers ADD COLUMN IF NOT EXISTS vlan_name TEXT NULL`,
      `ALTER TABLE network_customers ADD COLUMN IF NOT EXISTS session_service TEXT NULL`,
      `CREATE TABLE IF NOT EXISTS mikrotik_sync_runs (
        id BIGSERIAL PRIMARY KEY,
        router_id TEXT NOT NULL,
        status VARCHAR(20) NOT NULL,
        records_seen INTEGER NOT NULL DEFAULT 0,
        records_synced INTEGER NOT NULL DEFAULT 0,
        error_message TEXT NULL,
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ NULL
      )`,
      `CREATE TABLE IF NOT EXISTS mikrotik_routers (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        protocol TEXT NOT NULL DEFAULT 'api' CHECK (protocol IN ('api','rest')),
        host TEXT NULL,
        base_url TEXT NULL,
        port INTEGER NULL,
        username TEXT NOT NULL,
        password_enc TEXT NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        last_synced_at TIMESTAMPTZ NULL,
        last_sync_status VARCHAR(20) NULL,
        last_error TEXT NULL,
        created_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
        updated_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK ((protocol = 'api' AND host IS NOT NULL) OR (protocol = 'rest' AND base_url IS NOT NULL))
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mikrotik_routers_active ON mikrotik_routers (is_active) WHERE is_active = TRUE`,
      `CREATE TABLE IF NOT EXISTS support_categories (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        name_bn TEXT NOT NULL,
        default_priority VARCHAR(20) NOT NULL DEFAULT 'medium',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS support_tickets (
        id BIGSERIAL PRIMARY KEY,
        ticket_no TEXT NOT NULL UNIQUE,
        customer_id BIGINT NULL REFERENCES network_customers(id),
        customer_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
        category_id INTEGER NULL REFERENCES support_categories(id),
        subject TEXT NOT NULL,
        description TEXT NULL,
        source VARCHAR(30) NOT NULL DEFAULT 'phone',
        status VARCHAR(30) NOT NULL DEFAULT 'new',
        priority VARCHAR(20) NOT NULL DEFAULT 'medium',
        assigned_to INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
        office_name VARCHAR(100) NOT NULL DEFAULT 'Corporate Office',
        connection_type VARCHAR(50) NOT NULL DEFAULT 'Fiber',
        complaint_no VARCHAR(100) NULL,
        zone VARCHAR(100) NULL,
        subzone VARCHAR(100) NULL,
        box_area VARCHAR(100) NULL,
        opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        first_response_at TIMESTAMPTZ NULL,
        due_at TIMESTAMPTZ NULL,
        resolved_at TIMESTAMPTZ NULL,
        closed_at TIMESTAMPTZ NULL,
        resolution_note TEXT NULL,
        reopen_count INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
        updated_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK (status IN ('new','assigned','in_progress','waiting_customer','waiting_vendor','resolved','verification_pending','closed','reopened','cancelled')),
        CHECK (priority IN ('critical','high','medium','low'))
      )`,
      `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS office_name VARCHAR(100) NOT NULL DEFAULT 'Corporate Office'`,
      `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS connection_type VARCHAR(50) NOT NULL DEFAULT 'Fiber'`,
      `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS connection_subtype VARCHAR(30) NULL`,
      `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS complaint_no VARCHAR(100)`,
      `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS zone VARCHAR(100)`,
      `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS subzone VARCHAR(100)`,
      `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS box_area VARCHAR(100)`,
      `ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS additional_technician_ids JSONB NOT NULL DEFAULT '[]'::jsonb`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_status_created ON support_tickets (status, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_customer ON support_tickets (customer_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_office ON support_tickets (office_name)`,
      `CREATE TABLE IF NOT EXISTS support_ticket_events (
        id BIGSERIAL PRIMARY KEY,
        ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        event_type VARCHAR(40) NOT NULL,
        message TEXT NULL,
        old_status VARCHAR(30) NULL,
        new_status VARCHAR(30) NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_ticket_events_ticket ON support_ticket_events (ticket_id, created_at ASC)`,
      `CREATE TABLE IF NOT EXISTS support_verifications (
        id SERIAL PRIMARY KEY,
        ticket_id BIGINT UNIQUE REFERENCES support_tickets(id) ON DELETE CASCADE,
        q1_technical BOOLEAN DEFAULT true,
        q2_media BOOLEAN DEFAULT true,
        q3_customercare BOOLEAN DEFAULT true,
        q4_payment BOOLEAN DEFAULT true,
        q5_service_satisfaction BOOLEAN DEFAULT true,
        q6_time_satisfaction BOOLEAN DEFAULT true,
        q7_technician_behavior BOOLEAN DEFAULT true,
        feedback_remarks TEXT,
        verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        is_verified BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`,
      `ALTER TABLE support_verifications ALTER COLUMN ticket_id TYPE BIGINT USING ticket_id::bigint` ,
      `CREATE TABLE IF NOT EXISTS sms_templates (
        id SERIAL PRIMARY KEY,
        template_name VARCHAR(255) NOT NULL,
        template_type VARCHAR(50) DEFAULT 'Custom',
        message_body TEXT NOT NULL,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )`,
      `ALTER TABLE sms_templates ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`,
      `CREATE TABLE IF NOT EXISTS sms_logs (
        id SERIAL PRIMARY KEY,
        recipient_phone VARCHAR(50) NOT NULL,
        message_body TEXT NOT NULL,
        status VARCHAR(50) DEFAULT 'Sent',
        sent_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`,
      `ALTER TABLE sms_logs ALTER COLUMN status TYPE TEXT`,
      `CREATE TABLE IF NOT EXISTS sms_rate_counters (
        user_id TEXT PRIMARY KEY,
        hour_window TEXT,
        hour_count INT NOT NULL DEFAULT 0,
        day_window TEXT,
        day_count INT NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS support_ticket_comments (
        id BIGSERIAL PRIMARY KEY,
        ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        customer_id BIGINT REFERENCES network_customers(id) ON DELETE SET NULL,
        comment TEXT NOT NULL,
        is_internal BOOLEAN NOT NULL DEFAULT false,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS ticket_attachments (
        id BIGSERIAL PRIMARY KEY,
        ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        file_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_size INTEGER NULL,
        mime_type VARCHAR(50) NULL,
        uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS device_tokens (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        fcm_token TEXT NOT NULL UNIQUE,
        platform VARCHAR(20) NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens (user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_ticket_attachments_ticket ON ticket_attachments (ticket_id, created_at ASC)`,
      `CREATE INDEX IF NOT EXISTS idx_support_ticket_comments_ticket ON support_ticket_comments (ticket_id, created_at ASC)`,
      `CREATE INDEX IF NOT EXISTS idx_support_ticket_comments_customer ON support_ticket_comments (customer_id, created_at DESC)`,
      `INSERT INTO support_categories (name, name_bn, default_priority, sort_order) VALUES
        ('camera_problem', 'Camera Problem', 'medium', 10),
        ('dhcp_connection', 'DHCP Connection', 'medium', 15),
        ('line_open', 'Line open', 'high', 20),
        ('new_connection', 'New Connection', 'medium', 25),
        ('no_connection', 'No Connection', 'high', 30),
        ('onu_loss', 'ONU LOSS', 'high', 35),
        ('pon_blink_db_high', 'PON Blink / DB High Issue', 'high', 40),
        ('frequently_disconnect', 'Frequently Disconnect', 'medium', 45),
        ('others', 'Others', 'low', 50),
        ('pc_connect', 'PC Connect', 'medium', 55),
        ('re_connect', 'Re-Connect', 'medium', 60),
        ('qc_support', 'QC Support', 'medium', 65),
        ('password_change', 'Password Change', 'low', 70),
        ('router_configure', 'Router Configure', 'medium', 75),
        ('shifting_connection', 'Shifting Connection', 'low', 80),
        ('tv_issue', 'TV issue', 'medium', 85),
        ('slow_connection', 'Slow Connection', 'medium', 90),
        ('on_call_support', 'On Call Support', 'medium', 95)
       ON CONFLICT (name) DO NOTHING`,
      `UPDATE support_categories SET is_active=false WHERE name IN ('internet_down','slow_speed','router_onu','billing','relocation','other')`
    ];
    for (const statement of statements) await pool.query(statement);
    await ensureTechnicianRole();
    initialized = true;
    console.log('[Support] tables ready');
  } catch (error) {
    console.error('[Support] schema initialization failed:', error.message);
  } finally {
    initializing = false;
  }
};

// Field-technician role for the mobile app: ticket view + update only
// (no assign/create/mikrotik). Insert-only — never overwrites an existing
// role of the same name, so admin customizations survive restarts.
// Runs in its own try/catch so a missing roles table (older DB) can never
// break support-table initialization.
const ensureTechnicianRole = async () => {
  try {
    const existing = await pool.query(
      `SELECT id FROM roles WHERE LOWER(name) = 'technician' LIMIT 1`
    );
    let roleId = existing.rows[0]?.id;
    if (!roleId) {
      const created = await pool.query(
        `INSERT INTO roles (name, permissions) VALUES ('Technician', $1) RETURNING id`,
        [JSON.stringify({ p_support_view: true, p_support_update: true })]
      );
      roleId = created.rows[0].id;
      console.log('[Support] Technician role created');
    }
    // Keep RBAC v2 normalized table in sync (same logic as roleController
    // syncRolePermissions; unknown catalog keys are silently skipped).
    await pool.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT $1, p.id FROM jsonb_each($2::jsonb) AS kv(key, value)
       JOIN permissions p ON p.legacy_key = kv.key
       WHERE kv.value IN ('true'::jsonb, '1'::jsonb, '"1"'::jsonb)
       AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = $1 AND rp.permission_id = p.id)`,
      [roleId, JSON.stringify({ p_support_view: true, p_support_update: true })]
    );
  } catch (error) {
    console.error('[Support] technician role seed skipped:', error.message);
  }
};

module.exports = { initSupportTables };
