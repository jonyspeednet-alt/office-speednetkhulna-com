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

## Date & Timezone (`Asia/Dhaka`) Handling (Mandatory)

This project operates in **`Asia/Dhaka` (UTC+6)**. To prevent 1-day date shifts and timezone bugs:

1. **Never use `toISOString().slice(0, 10)` or `getUTCFullYear()`/`getUTCMonth()`/`getUTCDate()` on local `Date` objects** to extract `YYYY-MM-DD` calendar dates—when the server or client is in `Asia/Dhaka` (UTC+6), local midnight (`00:00 +06:00`) is `18:00 UTC` of the **previous day**, which shifts dates back by 1 day.
2. **PostgreSQL `DATE` Columns:**
   - Prefer `TO_CHAR(col, 'YYYY-MM-DD')` in SQL `SELECT` queries so dates are returned as plain `YYYY-MM-DD` strings.
   - If a `node-postgres` `DATE` value is received as a JS `Date` object, extract its calendar date using local getters (`getFullYear()`, `getMonth() + 1`, `getDate()`) or `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' })`, **never** UTC getters.
3. **Current Date / Time in Dhaka:** Always use `Asia/Dhaka` (`Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' })` or existing helpers like `getDhakaTodayStr()`) instead of `new Date().toISOString().slice(0, 10)`.
4. **Date-Only Arithmetic:** When iterating or comparing `YYYY-MM-DD` strings, parse them explicitly (e.g., `parseIsoDateUtc` + `formatIsoDateUtc` only on UTC-midnight-constructed dates) or use string comparison (`YYYY-MM-DD` sorts lexicographically).
