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
        assigned_to INTEGER NULL,
        opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        first_response_at TIMESTAMPTZ NULL,
        due_at TIMESTAMPTZ NULL,
        resolved_at TIMESTAMPTZ NULL,
        closed_at TIMESTAMPTZ NULL,
        resolution_note TEXT NULL,
        reopen_count INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER NULL,
        updated_by INTEGER NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK (status IN ('new','assigned','in_progress','waiting_customer','waiting_vendor','resolved','verification_pending','closed','reopened','cancelled')),
        CHECK (priority IN ('critical','high','medium','low'))
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_status_created ON support_tickets (status, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_customer ON support_tickets (customer_id, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS support_ticket_events (
        id BIGSERIAL PRIMARY KEY,
        ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        event_type VARCHAR(40) NOT NULL,
        message TEXT NULL,
        old_status VARCHAR(30) NULL,
        new_status VARCHAR(30) NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_by INTEGER NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_support_ticket_events_ticket ON support_ticket_events (ticket_id, created_at ASC)`,
      `INSERT INTO support_categories (name, name_bn, default_priority, sort_order) VALUES
        ('internet_down', 'ইন্টারনেট সংযোগ নেই', 'high', 10),
        ('slow_speed', 'ইন্টারনেট স্লো', 'medium', 20),
        ('router_onu', 'রাউটার / ONU সমস্যা', 'medium', 30),
        ('billing', 'বিলিং সমস্যা', 'medium', 40),
        ('relocation', 'সংযোগ স্থানান্তর', 'low', 50),
        ('other', 'অন্যান্য', 'low', 99)
       ON CONFLICT (name) DO NOTHING`
    ];
    for (const statement of statements) await pool.query(statement);
    initialized = true;
    console.log('[Support] tables ready');
  } catch (error) {
    console.error('[Support] schema initialization failed:', error.message);
  } finally {
    initializing = false;
  }
};

module.exports = { initSupportTables };
