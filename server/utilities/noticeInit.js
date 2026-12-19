const pool = require('./db');

let initialized = false;
let initializing = null;

const initOfficeNoticeSchema = async () => {
  if (initialized) return true;
  if (initializing) return initializing;

  initializing = (async () => {
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('office_notices_schema_v1'))");

      // Preserve the existing office_notices table and its records. This
      // CREATE is only for a fresh database; all existing columns are retained.
      await client.query(`
        CREATE TABLE IF NOT EXISTS public.office_notices (
          id SERIAL PRIMARY KEY,
          reference_no VARCHAR(100) NULL,
          title VARCHAR(255) NOT NULL,
          content TEXT NOT NULL,
          category VARCHAR(50) NOT NULL DEFAULT 'general',
          priority VARCHAR(20) NOT NULL DEFAULT 'normal',
          is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
          expires_at DATE NULL,
          created_by INTEGER NULL REFERENCES public.users(id) ON DELETE SET NULL,
          created_by_name VARCHAR(255) NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      const additiveColumns = [
        "ALTER TABLE public.office_notices ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'published'",
        "ALTER TABLE public.office_notices ADD COLUMN IF NOT EXISTS audience_type VARCHAR(20) NOT NULL DEFAULT 'everyone'",
        "ALTER TABLE public.office_notices ADD COLUMN IF NOT EXISTS audience_ids JSONB NOT NULL DEFAULT '[]'::jsonb",
        'ALTER TABLE public.office_notices ADD COLUMN IF NOT EXISTS publish_at TIMESTAMPTZ NULL',
        'ALTER TABLE public.office_notices ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL',
        'ALTER TABLE public.office_notices ADD COLUMN IF NOT EXISTS updated_by INTEGER NULL REFERENCES public.users(id) ON DELETE SET NULL',
        'ALTER TABLE public.office_notices ADD COLUMN IF NOT EXISTS show_popup BOOLEAN NOT NULL DEFAULT FALSE',
      ];
      for (const statement of additiveColumns) await client.query(statement);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.office_notice_reads (
          notice_id INTEGER NOT NULL REFERENCES public.office_notices(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
          acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (notice_id, user_id)
        )
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_office_notice_reads_user
        ON public.office_notice_reads (user_id)
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_office_notices_visibility
        ON public.office_notices (status, is_active, effective_date, publish_at)
      `);
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_office_notices_audience
        ON public.office_notices USING GIN (audience_ids)
      `);

      // The existing p_notices permission is reused. Only seed a missing
      // menu entry so role-based sidebar filtering can expose this module.
      await client.query(`
        INSERT INTO public.sidebar_menus
          (menu_name, link, icon, permission_column, category, sort_order, parent_id, is_visible)
        SELECT
          'Notice Management', '/notice-management', 'fa-bullhorn',
          'p_notices', 'System', 58, NULL, 1
        WHERE NOT EXISTS (
          SELECT 1 FROM public.sidebar_menus
          WHERE LOWER(TRIM(link)) = '/notice-management'
        )
      `);

      await client.query('COMMIT');
      initialized = true;
      console.log('[Notice] office_notices schema ready');
      return true;
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('[Notice] schema initialization failed:', error.message);
      throw error;
    } finally {
      if (client) client.release();
      initializing = null;
    }
  })();

  return initializing;
};

module.exports = { initOfficeNoticeSchema };
