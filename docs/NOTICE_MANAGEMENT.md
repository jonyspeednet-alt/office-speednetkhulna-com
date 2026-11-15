# Notice Management

## Existing production schema

The office database uses the existing public.office_notices table. Do not create a second notices table. The production table already contains historical notice rows. The initializer preserves those rows and adds only missing columns and indexes.

## Data model

- Existing columns remain: id, reference_no, title, content, category, priority, is_pinned, is_active, effective_date, expires_at, created_by, created_by_name, created_at and updated_at.
- Additive fields: status (draft, published, archived), audience_type (everyone, roles, departments, users), audience_ids (JSONB string identifiers), publish_at, archived_at and updated_by.
- Legacy rows receive safe defaults: status=published and audience_type=everyone. Existing notice content, category, priority, pin, active and date values are not rewritten.
- Archiving is a status change; the API does not hard-delete notice records.

## Database initialization

server/utilities/noticeInit.js performs an idempotent additive schema check in a transaction and takes a transaction-scoped advisory lock so parallel API workers do not race. It inserts the sidebar menu only when the route is absent and reuses the existing p_notices / notices.manage permission.

The initializer runs on server startup and is also awaited by notice handlers so an early request cannot race schema initialization.

## API

- GET /api/notices: authenticated dashboard feed, audience-filtered for the current user.
- GET /api/notices/manage: management list (notices.manage).
- GET /api/notices/manage/options: role, department and employee options (notices.manage).
- POST /api/notices: create notice (notices.manage).
- PUT /api/notices/:id: update notice (notices.manage).
- PATCH /api/notices/:id/status: publish, unpublish, archive or restore (notices.manage).

All SQL is parameterized. Dashboard responses are private, no-store. Published notices are additionally filtered by effective date, expiry date and publish time.

## Verification

Run from server/: npm test
Run from client/: npm run lint
Run from client/: npm run build

Do not run the startup initializer manually against production from a developer machine. Let the reviewed deployment perform the schema check after a current database backup is verified.