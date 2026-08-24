const pool = require("./db");

let tablesInitialized = false;
let initInProgress = false;
let lastInitFailedAt = 0;
const INIT_COOLDOWN_MS = 60_000;

const initPartnerOnboardingTables = async () => {
  if (tablesInitialized) return;
  if (initInProgress) return;
  if (Date.now() - lastInitFailedAt < INIT_COOLDOWN_MS) return;
  initInProgress = true;
  try {
    const runQuery = async (sql, params = []) => {
      try {
        await pool.query(sql, params);
      } catch (error) {
        if (
          error?.code === "42501" ||
          String(error?.message || "").toLowerCase().includes("must be owner")
        ) {
          console.warn(`[PartnerOnboarding] DDL skipped (insufficient privilege): ${sql.substring(0, 60)}...`);
          return;
        }
        console.error(`[PartnerOnboarding] DDL error: ${error.message}`);
        console.error(`[PartnerOnboarding] Failed SQL: ${sql.substring(0, 120)}...`);
        throw error;
      }
    };

    // Main onboarding forms table — additive only, never touches resellers
    await runQuery(`
      CREATE TABLE IF NOT EXISTS partner_onboardings (
        id BIGSERIAL PRIMARY KEY,
        ref_number VARCHAR(60) NOT NULL UNIQUE,
        status VARCHAR(30) NOT NULL DEFAULT 'draft',
        reseller_id INT NULL REFERENCES resellers(id) ON DELETE SET NULL,
        reseller_code VARCHAR(100),
        partner_name TEXT NOT NULL,
        partner_type VARCHAR(30) NOT NULL DEFAULT 'mac',
        contact_number VARCHAR(50),
        address TEXT,
        onboarding_date DATE,
        latitude NUMERIC(10,7),
        longitude NUMERIC(10,7),
        photo_path TEXT,
        revenue_sharing VARCHAR(20),
        dist_total_capacity NUMERIC,
        dist_req_rate NUMERIC,
        pop_declared BOOLEAN,
        pop_address TEXT,
        pop_type VARCHAR(30),
        agreement_duration TEXT,
        agreement_start_date DATE,
        agreement_expiry_date DATE,
        current_customers INT,
        previous_isp TEXT,
        has_due BOOLEAN,
        due_amount NUMERIC(12,2),
        form_data JSONB NOT NULL DEFAULT '{}'::jsonb,
        submitted_by INT REFERENCES users(id) ON DELETE SET NULL,
        verified_by INT REFERENCES users(id) ON DELETE SET NULL,
        approved_by INT REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await runQuery(`CREATE INDEX IF NOT EXISTS idx_po_status ON partner_onboardings(status)`);
    await runQuery(`CREATE INDEX IF NOT EXISTS idx_po_reseller ON partner_onboardings(reseller_id)`);
    await runQuery(`CREATE INDEX IF NOT EXISTS idx_po_type ON partner_onboardings(partner_type)`);
    await runQuery(`CREATE INDEX IF NOT EXISTS idx_po_created_at ON partner_onboardings(created_at DESC)`);
    await runQuery(`CREATE INDEX IF NOT EXISTS idx_po_ref ON partner_onboardings(ref_number)`);

    // Ensure updated_at auto-touch (if column missing, add)
    await runQuery(`ALTER TABLE partner_onboardings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
    await runQuery(`ALTER TABLE partner_onboardings ADD COLUMN IF NOT EXISTS photo_path TEXT`);
    await runQuery(`ALTER TABLE partner_onboardings ADD COLUMN IF NOT EXISTS reseller_code VARCHAR(100)`);

    // Approvals child table
    await runQuery(`
      CREATE TABLE IF NOT EXISTS partner_onboarding_approvals (
        id BIGSERIAL PRIMARY KEY,
        onboarding_id BIGINT NOT NULL REFERENCES partner_onboardings(id) ON DELETE CASCADE,
        stage VARCHAR(80) NOT NULL,
        approver_name TEXT,
        approver_id INT REFERENCES users(id) ON DELETE SET NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        sign_date DATE,
        comment TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(onboarding_id, stage)
      )
    `);
    await runQuery(`CREATE INDEX IF NOT EXISTS idx_poa_onboarding ON partner_onboarding_approvals(onboarding_id)`);

    // Uploads dir for onboarding photos (best-effort, no DB)
    try {
      const path = require('path');
      const fs = require('fs');
      const dir = path.resolve(__dirname, '../../uploads/partner_onboarding');
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const keep = path.join(dir, '.gitkeep');
      if (!fs.existsSync(keep)) fs.writeFileSync(keep, '');
    } catch (e) {
      console.warn('[PartnerOnboarding] uploads dir ensure warning:', e.message);
    }

    tablesInitialized = true;
    console.log("[PartnerOnboarding] tables ready");
  } catch (error) {
    console.error("[PartnerOnboarding] init failed:", error.message);
    console.error("[PartnerOnboarding] stack:", error.stack);
    lastInitFailedAt = Date.now();
  } finally {
    initInProgress = false;
  }
};

module.exports = { initPartnerOnboardingTables };
