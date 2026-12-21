# Project Engineering Guidelines

## Zero-Manual-Step, Zero-Data-Loss Database Changes (Mandatory)

Whenever a change requires a database schema, index, seed, menu, or permission update, **all** of the following rules apply:

1. **No Manual Production Steps:** Never require the operator to run ad-hoc SQL or manual migration commands on the production server during deploy. Make schema/data initialization run automatically and safely from application startup/initialization using this repository's existing idempotent initializer pattern (see `server/utilities/*Init.js`, `authSchemaReadiness.js`, and `publicEmployeeId.js`), or ensure the change works purely in code with zero DB changes.
2. **Idempotent & Re-runnable:** Every DDL/seed statement must be safe to execute repeatedly on both fresh databases and existing production databases:
   - Use `CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`.
   - Use `INSERT ... ON CONFLICT DO NOTHING` or `WHERE NOT EXISTS (...)` when seeding defaults, menus, or catalog rows.
   - Check column/table existence via `information_schema` or defensive guards when older production schemas may differ.
3. **Zero Data Loss & Zero Conflict with Existing Data:**
   - **Never** drop tables/columns, truncate data, overwrite user-configured rows, or break existing foreign keys/constraints automatically on startup.
   - When renaming labels or reorganizing UI groups (such as Permission Center labels), **keep existing DB keys, legacy keys, role JSON keys, and user overrides intact** (prefer UI/i18n/label maps over mutating stored keys).
   - Add new columns as nullable or with safe non-breaking defaults; backfill existing rows safely without overwriting non-null values (`WHERE col IS NULL`).
   - Run multi-step data mutations inside transactions (`BEGIN`/`COMMIT`/`ROLLBACK`) with proper error handling so partial failures never corrupt production state.
4. **Backward Compatibility During Rollout:** Keep old API/permission/field aliases working alongside new canonical ones whenever feasible, and add targeted regression tests proving idempotency and conflict safety.
