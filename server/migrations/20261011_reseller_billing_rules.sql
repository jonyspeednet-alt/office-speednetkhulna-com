-- server/migrations/20261011_reseller_billing_rules.sql
-- Recurring billing rules (discount / adjustment / OTC override per reseller+month).
-- NOTE: server/.gitignore ignores *.sql, so this file needs `git add -f`.
-- No migration runner exists: apply manually via psql AND rely on the
-- boot-time mirror in server/controllers/reseller/dbSetup.js (initResellerBillingRules).
-- Additive only: no DROP. Rollback = set is_active = FALSE (never DROP TABLE post-launch).

CREATE TABLE IF NOT EXISTS reseller_billing_rules (
  id BIGSERIAL PRIMARY KEY,
  reseller_id INTEGER NOT NULL REFERENCES resellers(id) ON DELETE CASCADE,
  rule_type VARCHAR(40) NOT NULL, -- 'discount_pct' | 'discount_fixed' | 'recurring_adjustment' | 'otc_override'
  effective_month DATE NOT NULL,   -- YYYY-MM-01 (month-truncated)
  end_month DATE NULL,             -- NULL = ongoing
  amount NUMERIC(14,2) NOT NULL DEFAULT 0, -- pct rules: 0 < p <= 100
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  note TEXT NULL,
  idempotency_key VARCHAR(128) NULL,
  created_by INTEGER NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  CONSTRAINT chk_rbr_month_trunc CHECK (effective_month = DATE_TRUNC('month', effective_month)::date),
  CONSTRAINT chk_rbr_end_after_start CHECK (end_month IS NULL OR end_month >= effective_month),
  CONSTRAINT chk_rbr_rule_type CHECK (rule_type IN ('discount_pct','discount_fixed','recurring_adjustment','otc_override'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_rbr_active_reseller_type_month
  ON reseller_billing_rules (reseller_id, rule_type, effective_month)
  WHERE deleted_at IS NULL AND is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_rbr_reseller_month ON reseller_billing_rules (reseller_id, effective_month DESC) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_rbr_lookup ON reseller_billing_rules (reseller_id, rule_type, is_active) WHERE deleted_at IS NULL;

-- Idempotency dedupe scope: one client key per reseller (same pattern as billing_logs).
CREATE UNIQUE INDEX IF NOT EXISTS uq_rbr_idempotency_reseller
  ON reseller_billing_rules (reseller_id, idempotency_key)
  WHERE deleted_at IS NULL AND idempotency_key IS NOT NULL;
