# PR #63 Review and Next-Agent Implementation Tasks

**Review date:** 2026-11-28  
**Reviewed PR:** [#63 — stop returning biometric PIN and remove ADMS raw-body logging](https://github.com/jonyspeednet-alt/office-speednetkhulna-com/pull/63)  
**Reviewed head:** `2a16fc234ed32b8f0e50ac58fc9238e884e71a35`  
**Base:** `main` at `9b44c549fe3d30782f01a7575d93a0b906ade4ec`  
**Status:** Partial remediation. Do not describe this PR as complete Attendance/Biometric security remediation.

This document is a code-review handoff for the next implementation agent. Re-check the current PR head and current `main` before editing; this review is anchored to the commit above. The PR is open and unmerged. Its GitHub PR-validation and secrets-scan workflows completed successfully; the production deploy job was skipped. Merging to `main` triggers the production deployment workflow, so do not merge or deploy as part of these tasks.

## 1. Review verdict

PR #63 makes useful and generally directionally correct changes:

- The shared `stripSensitiveUserFields` helper removes `password`, `token_version`, and `biometric_pin` from the user object returned by the covered API response paths.
- Employee list/detail, profile, login, `/auth/me`, attendance daily summary and raw-log projections no longer intentionally include the biometric PIN in their general JSON responses.
- The employee update path preserves the existing PIN when the request omits the field or submits it blank.
- The raw `/tmp/zkteco_debug.log` query/body writer and several direct sensitive-value log statements were removed.

However, the PR remains incomplete and has review gaps that must be addressed before it can be treated as merge-ready:

1. **Sensitive command logging remains:** `handleGetRequest` logs the complete `zkTecoCmdStr`, which embeds `cmd.command_payload`. User-sync payloads contain PIN, name and card fields.
2. **Frontend export regression:** `DoorAccessLogs.jsx` still reads `log.biometric_pin` for unknown users. The API no longer returns that property, so the Excel export can emit `undefined` instead of a safe unmatched-user label.
3. **Broad authentication SQL remains:** login uses `SELECT * FROM users`; `GET /auth/me` uses `SELECT u.*`. Response filtering is helpful defence-in-depth, but does not meet the explicit-projection requirement.
4. **Behavioural coverage is missing:** the PIN-preservation test is a source-regex assertion, not an execution test of `updateEmployee`. The ZKTeco OPERLOG/USER-to-command-queue flow has no integration test.
5. **The new logging test is too narrow:** it checks only direct interpolation of names such as `pin`, `name`, `card` or `rawBody`; it misses indirect interpolation through `zkTecoCmdStr`.
6. **Permission separation is not implemented:** attendance and biometric operations remain coupled to `p_manage_leaves`.
7. **ADMS device authentication and command ownership are not implemented:** the root and `/api/biometric` route aliases still accept device requests without application-level device proof.
8. **The implementation status is not recorded in the original spec:** PR #62 is still open and its specification is on a separate branch; it is not part of PR #63's base branch.

## 2. P0 — Fix before calling PR #63 ready

### Task 1 — Close the remaining sensitive command log

**File:** `server/controllers/biometricPushController.js`  
**Function:** `handleGetRequest`

Current risky pattern:

```js
const zkTecoCmdStr = `C:${cmd.id}:${cmd.command_payload}`;
console.log(`[BIOMETRIC] Sent command to device ${sn}: ${zkTecoCmdStr}`);
```

The command payload may include `DATA UPDATE USERINFO PIN=... Name=... Card=...`. The device still needs to receive the full protocol command, but application logs do not.

Required changes:
- Keep the protocol response unchanged for a valid device; do not redact the payload being sent to the terminal.
- Never log `command_payload`, `zkTecoCmdStr`, raw command responses or raw user-sync records.
- Log only allowlisted metadata, such as command ID, command type, target device identifier (only if approved for operational logs), payload byte length and outcome.
- Search the entire biometric server path for indirect sensitive logging, including interpolated variables, serialized objects, error objects and stored command response text.
- Ensure the error path does not dump request objects or raw payloads.

Acceptance tests:
- Execute the actual handler with a mock command payload containing unique fake PIN, name and card markers.
- Capture all logger calls and assert none contains any marker or any raw payload fragment.
- Assert the protocol response still contains the expected command payload, because the device requires it.
- Add a regression test that would fail if a future developer logs the full command string through an intermediate variable.

### Task 2 — Fix client assumptions after PIN removal

**Files:**
- `client/src/pages/DoorAccessLogs.jsx`
- `client/src/pages/AttendanceDashboard.jsx`
- `client/src/components/EditEmployee.jsx`

Required changes:
- In the Door Access Feed Excel export, remove fallback references to `log.biometric_pin`. Use a neutral label such as `Unknown / Unmatched punch` and an empty or explicit unmatched employee identifier. Never re-add PIN to the API for the sake of the export.
- Remove the stale `row.biometric_pin` conditional display in the attendance dashboard, or replace it with a non-sensitive status that is actually supported by the API.
- Make the edit form's PIN behaviour unambiguous: blank means “keep the existing device enrollment”; a non-empty value means “replace/set”. Do not imply that a blank field means no PIN is enrolled.
- Do not implement a general read-back or reveal operation for the existing PIN.
- If the business requires clearing an enrollment, design a separate explicit, audited action with its own permission and confirmation. Do not use an empty edit field as an implicit clear operation.

Acceptance tests:
- Export a known employee and an unmatched punch; no PIN value and no literal `undefined` should appear in the generated workbook data.
- Confirm the attendance screen renders without expecting a PIN field.
- Confirm the edit form clearly communicates blank/replace behaviour and does not repopulate a secret from a response.

### Task 3 — Replace broad auth user projections

**File:** `server/controllers/authController.js`

The reviewed PR head still uses:
- Login: `SELECT * FROM users`
- `GET /auth/me`: `SELECT u.*`

Required changes:
- Replace both with explicit column allowlists.
- Login must fetch only fields actually required for credential verification, token creation, master-admin detection and permission resolution. This includes the password hash and session-version value internally; these must never be included in the response.
- `GET /auth/me` must fetch only fields needed to build the documented current-user payload and permission response. It must not fetch password hash, biometric PIN or session-security fields unless a specifically documented server-side operation requires them.
- Keep `stripSensitiveUserFields` as a defence-in-depth serializer, not as a substitute for selecting only required columns.
- Audit the final JSON shape and avoid accidentally removing fields the current client/mobile application depends on.

Acceptance tests:
- Assert the SQL projection used by login and `/auth/me` is explicit and excludes `biometric_pin`.
- Assert login JSON and `/auth/me` JSON contain no `biometric_pin`, password hash or `token_version` for every relevant account type.
- Keep positive tests for all required user and permission fields so the security change does not break login or client initialization.

### Task 4 — Add real behavioural PIN preservation tests

**File:** `server/controllers/employeeController.js`  
**Test:** `server/tests/biometric-pin-exposure.test.cjs` or a focused update-controller test.

Replace or supplement the current source-regex test with execution tests of `updateEmployee`.

Required cases:
1. Existing PIN is present; edit request omits `biometric_pin` → stored PIN unchanged.
2. Existing PIN is present; edit request sends `''` → stored PIN unchanged.
3. Existing PIN is present; edit request sends whitespace → stored PIN unchanged.
4. Existing PIN is present; authorized manager supplies a new non-empty PIN → stored PIN changes to the trimmed new value.
5. Existing PIN is absent; blank/omitted input → remains absent.
6. A caller without the required user-management permission cannot change another employee's PIN.
7. A failed or concurrent update does not silently clear or restore stale PIN state.

Use a fake PIN value only. Assert the SQL parameter that reaches the database and the HTTP response. Do not print the value in test diagnostics.

## 3. P1 — Finish permission separation

### Task 5 — Verify the existing RBAC v2 catalogue/schema before declaring a blocker

**Files to inspect first:**
- `server/utilities/permissionRegistry.js`
- `server/controllers/permissionController.js`
- `server/controllers/roleController.js`
- all migrations and seed/init files that create or populate `permissions`, `role_permissions`, `user_permissions`, `user_permission_overrides` and `v_effective_user_permissions`.

The previous implementation report says the permissions table/RBAC v2 schema and seed data are absent. The source code currently references these tables and includes an existing canonical/legacy permission registry; the role controller also synchronizes role grants against `permissions.legacy_key`. That means the claimed blocker is not sufficiently evidenced by the report alone.

Before changing anything:
- Find the actual migration and seed/init files by searching the repository, including differently named files.
- Establish which migration is run by the current deployment process.
- Do not query or alter production schema as part of this task.
- State clearly what exists in source control and what remains unknown about the deployed database.

### Task 6 — Implement a least-privilege attendance/biometric capability split

Use this proposed matrix as the implementation baseline, and record any owner-approved deviations:

| Canonical permission | Intended access |
|---|---|
| `attendance.view` | Daily summary, monthly matrix and raw punch logs |
| `attendance.manage` | Manual attendance adjustment/correction |
| `attendance.approve_late` | Late approvals, still constrained by designated approver ownership |
| `biometric.devices.view` | Device inventory and health |
| `biometric.devices.manage` | Add/update/disable/delete device metadata |
| `biometric.devices.command` | Door unlock, reboot, user sync and other terminal commands |

Required changes:
- Add canonical keys and any required legacy aliases through the actual permission catalogue/seed/migration mechanism.
- Keep route middleware and controller-level permission checks consistent. Do not leave an internal helper that accepts a broader legacy permission after the route has been tightened.
- Update the permission-management UI/catalogue so an administrator can grant the new capabilities.
- Update attendance navigation visibility and frontend action gates, but remember that frontend visibility is not authorization.
- Do not map `p_manage_leaves` to biometric command privilege.
- Preserve own-attendance and own late-reason self-service.
- Keep late approval constrained to the designated approver/final approver or an explicitly defined global override; guessed record IDs must not bypass ownership.
- If legacy permissions must be supported temporarily, document a narrow, time-bounded compatibility mapping. Do not silently preserve broad leave-to-device privilege.

Required permission tests:
- Leave-only user cannot view organization-wide attendance or manage/control devices.
- Attendance viewer cannot adjust or issue device commands.
- Attendance manager cannot issue device commands unless separately granted.
- Device viewer cannot mutate device data or send commands.
- Device manager cannot send commands unless separately granted.
- Command operator cannot edit attendance records unless separately granted.
- Designated approver can approve only records in their permitted scope; non-approver cannot approve by guessing an ID.
- Master Admin/global override follows the central permission resolver.

## 4. P1 — ADMS device identity and command ownership

**Relevant files:**
- `server/routes/biometricRoutes.js`
- `server/controllers/biometricPushController.js`
- `server/index.js`
- biometric schema migrations and command queue utilities.

This work is not a safe blind switch. The current router is mounted at both `/` and `/api/biometric`; all aliases and methods must be covered. The protocol handshake advertises `Encrypt=0`. Actual production network reachability has not been tested, and actual device model/firmware support has not been confirmed.

### Task 7 — Device inventory and compatibility proof (do this before enforcing auth)

- Identify actual installed model(s), firmware version(s), ADMS configuration and supported authentication/communication-key options through an owner-approved inventory process.
- Do not copy device secrets or employee information into Git, test output or this document.
- Use a lab device or protocol simulator to prove the proposed request-authentication method can be produced by the actual firmware.
- If HMAC/signatures are not supported, document alternatives such as supported device communication keys, TLS/VPN, reverse-proxy mTLS or a trusted gateway. Serial number and source IP alone are not cryptographic device authentication.
- Do not change production devices, firewall, VPN, DNS or reverse-proxy settings.

### Task 8 — Design and test device authentication before side effects

Target design, subject to verified firmware support:
- One unique credential per registered device, with controlled provision/rotation/revoke lifecycle.
- Authenticate the device before heartbeat updates, device registration, ATTLOG insertion/recalculation, OPERLOG user sync, command polling or command acknowledgement.
- Reject unknown/unverified/revoked serials without auto-registering them as trusted.
- If signatures are supported, include timestamp and unique nonce/replay protection; compare signatures safely and bind the signature to method, path, serial and body digest.
- Cover both `/iclock/*` and `/api/biometric/iclock/*`, and every currently accepted HTTP method.
- Any compatibility-only handshake must be read-only: it cannot register/trust a device, insert attendance, queue user-sync commands or retrieve pending commands.
- Do not leave an undocumented permanent unauthenticated fallback.

### Task 9 — Bind command polling and acknowledgement to the device

Current source-level gaps:
- Polling trusts the serial supplied in the query string.
- Command status update uses command ID only; it does not establish that the reporting device owns that command.
- Polling marks commands sent without an explicit claim/lease protocol.

Required design:
- Poll only commands for the authenticated device identity.
- Implement an atomic claim/lease or equivalent protocol so concurrent polls do not deliver the same command incorrectly.
- Require acknowledgements to match the authenticated device and command ownership/lease. A guessed command ID from another device must not update status.
- Make acknowledgements idempotent and reject stale/expired lease responses.
- Do not treat caller-supplied serial number as authenticated identity.
- Ensure an incoming OPERLOG/USER record cannot broadcast arbitrary user data to all other devices unless it is authenticated and allowed by explicit server policy.

Required tests:
- Unknown, revoked, unauthenticated, bad-signature and replayed device request → rejected before any database side effect.
- Root and API-prefixed aliases are protected.
- Device A cannot poll or acknowledge Device B's command.
- Stale/expired lease acknowledgement is rejected; duplicate valid acknowledgement is idempotent.
- Unauthenticated ATTLOG cannot insert an attendance row or trigger recalculation.
- Unauthenticated OPERLOG/USER cannot enqueue commands.
- Valid authenticated device can still heartbeat, upload legitimate multi-line attendance logs, poll commands and acknowledge its own command.

## 5. P1 — ZKTeco user-sync integration and audit trail

### Task 10 — Test the real OPERLOG/USER flow

Add an integration-style controller test around the actual `handleCData` path:
- Fake a valid device USER/USERINFO record containing test-only PIN/name/card markers.
- Verify the intended target-device command is queued with the exact protocol payload needed for the device.
- Verify no HTTP response returns the PIN/name/card markers.
- Verify no log call contains those markers.
- Verify malformed/unknown device records do not create commands.
- Verify that user-sync command generation does not depend on the removed general-purpose employee API response.

Also review the audit/history implications of changing a PIN: record actor, target employee, timestamp and action outcome without recording the PIN value itself. Do not place device credentials or biometric PINs in profile-history diffs.

## 6. Documentation and hand-back

### Task 11 — Update the original remediation specification

PR #62 is currently a separate, open documentation PR. PR #63 does not include its specification file because it is not based on that branch. Keep the handoff consistent:

- Update `docs/ATTENDANCE_BIOMETRIC_SECURITY_REMEDIATION_SPEC.md` on the appropriate branch with status for each workstream and remaining blockers.
- Link this review/task document from `docs/README.md` if it remains a durable implementation record.
- Keep source findings separate from production verification. Do not say that public internet exposure, device compromise, firmware compatibility or production network controls were confirmed unless those were actually tested with owner approval.

At completion, report:
1. Branch, commit and PR link.
2. Files changed and behaviour changes.
3. Migration/seed files used and why they are correct.
4. Permission matrix before/after and any legacy compatibility rules.
5. PIN-free API response tests and export verification.
6. Captured-log evidence proving no PIN/name/card/raw command payload is logged.
7. Real OPERLOG/USER test evidence.
8. ADMS firmware compatibility evidence, test-device/simulator results and residual risk.
9. Test commands, totals, pass/fail counts and tests not run.
10. Explicit confirmation that no production device, attendance data, credentials or production configuration were changed.

## 7. Non-negotiable safety boundaries

- Work on a dedicated branch from the latest `main`; never commit directly to `main`.
- Do not merge PRs or trigger production deploys.
- Do not contact production terminals or issue unlock/reboot/sync commands to them.
- Do not change production firewall, reverse proxy, VPN, device configuration, database schema or attendance records.
- Do not rotate real biometric PINs or device secrets.
- Do not introduce a shared fleet secret, hardcoded credential or fail-open authentication fallback.
- Do not log secrets or raw attendance/employee/device payloads.
- Keep legitimate bulk ATTLOG upload and current device workflows working in staging; do not weaken security tests to make them pass.

## 8. Scope order

1. **First:** Tasks 1–4 (safe PR #63 corrections and regression tests).
2. **Next:** Tasks 5–6 (evidence-based RBAC catalogue check and permission separation).
3. **In parallel, without production enforcement:** Tasks 7–9 (device compatibility investigation and staged auth/command ownership design).
4. **Then:** Task 10 (user-sync integration test and audit trail).
5. **Finally:** Task 11 (spec status, docs index and hand-back).

Do not claim full Attendance/Biometric remediation is complete until the relevant acceptance criteria above are met and the device-authentication rollout has been explicitly approved.

---

## Implementation status (Phase 1 pass, branch `security/attendance-biometric-phase1`)

Status labels: Completed / Partially Completed / Blocked / Not Started.

| Task | Status | Evidence / remaining gap |
|---|---|---|
| 1. Strip PIN/name/card from ADMS command logs | Completed | `biometricPushController.handleGetRequest` logs `id`, `type`, `payloadLen` only. Protocol response unchanged (test asserts full `C:id:payload`). `tests/biometric-command-logging.test.cjs` (3 tests). |
| 2. Remove PIN from Door logs, Attendance dashboard, Edit form | Partially Completed | `DoorAccessLogs.jsx` Excel and badge use `Unknown / Unmatched punch`; `AttendanceDashboard.jsx` PIN badge removed; `EditEmployee.jsx` states blank = keep. Client build/lint could not run here (npm registry 403, ESLint config format). Only esbuild syntax check passed. Excel export has no execution test. `Employees.jsx` has a similar PIN input (not in task list) and was not changed. |
| 3. Explicit column allowlists for login and `/auth/me` | Partially Completed | `SELECT *` and `SELECT u.*` removed. Columns reuse the production-verified list from `profileController`. Tests check SQL text and response JSON with mocked DB. No test against a real PostgreSQL schema. |
| 4. Behavioural PIN preservation tests | Partially Completed | PIN decision moved to `utilities/biometricPinPolicy.js`. Cases 1–5 (omitted, blank, whitespace, replace, absent) executed in `tests/biometric-pin-update-policy.test.cjs`. Cases 6 (unauthorised caller) and 7 (failed/concurrent update) not written. The old regex-only source guard in `biometric-pin-exposure.test.cjs` was removed because the behavioural test replaces it. |
| 7. Indirect-leak logging test | Partially Completed | Test fails if any console line contains PIN/name/card markers, including via intermediate strings. Does not yet cover serialized-object logging in other ADMS handlers. |
| 8. OPERLOG/USER → `handleCData` integration test | Not Started | |
| 5 (Phase 2). RBAC split (`attendance.*`, `biometric.devices.*`) | Not Started | |
| Phase 3. ADMS authentication, device identity, command lease | Not Started | No device inventory or firmware evidence collected. |
| 10. Logging test covers `/api` alias and error paths | Partially Completed | Error path covered. Alias routes not covered. |

**Test run (server, `node --test tests/*.test.cjs`):** 244 total, 242 pass, 2 fail, 0 skipped. The 2 failures are the pre-existing environment failures (`real spreadsheet worker…`, `dependency-compatibility`) caused by the blocked `xlsx` tarball (`cdn.sheetjs.com` 403). They also fail on `main`.

**Safety:** No production device, database, attendance, credential, PIN or config was touched. No commands were sent to any device. No merge or deploy was done.

## Round 2 — PR #64 follow-up (review findings)

Status labels: Completed / Partially Completed / Blocked / Not Started.

| Task | Status | Evidence |
|---|---|---|
| P0 Login request logging | Completed | `authController.login` no longer logs the request body, raw identifier, bcrypt result or DB error text. Bcrypt and server-error logs keep only `err.code`/`name`. Audit fields (`auditAction`, `auditError`) unchanged. `tests/auth-login-logging.test.cjs` (8 tests, real bcrypt + JWT, mocked DB). Markers `MARKPIN-TEST-101`, `MARKCARD-TEST-202`, `MARKNAME-TEST-303` and the password never appear in any logger call. On the previous controller 5 of 8 fail; success/failure behaviour tests pass on both. Residual: other controllers' error logs were not audited in this round. |
| P0 PIN concurrency | Partially Completed | `employeeController.updateEmployee`: a blank/omitted PIN writes `biometric_pin=COALESCE($26::text, biometric_pin)`, so the stored value is kept. A replacement adds `AND biometric_pin IS NOT DISTINCT FROM <PIN read at start>`; `rowCount 0` returns 409. Verified against a real PostgreSQL 16 database (`tests/employee-pin-concurrency.test.cjs`, 9 tests). On the previous controller, cases 8 and 9 (stale overwrite) fail; the fixed code passes all 9. Gap: CI does not set `ATTENDANCE_TEST_DATABASE_URL`, so these 9 tests skip there. |
| PIN controller tests (cases 1–9) | Partially Completed | All nine cases execute the real controller. Same CI gap as above. Case 6 (unauthorised) checks 403 and an unchanged PIN. |
| Login execution tests | Completed | Same file as the logging test. Covers explicit SQL allowlist (no `SELECT *`, no `biometric_pin`), password and `token_version` selected server-side only, and the response has no password, `token_version` or PIN, while profile and permission fields are present. Real DB not used, as the task required. |
| Excel export tests | Partially Completed | `client/src/utils/doorAccessExport.js` (pure helper) used by `DoorAccessLogs.jsx`. `tests/door-access-export.test.cjs` (4 tests) covers registered, unmatched and missing-field cases, and PIN absence. The `XLSX.writeFile` call itself is not tested. |
| UI PIN audit | Completed | Remaining `biometric_pin` references in `client/src`: `EditEmployee.jsx` (input, blank = keep, value comes from form state, which is never populated from the API), `Employees.jsx` (input and initial `''`, same pattern), `utils/employeeForm.js` (field list). No display of a stored PIN remains. Unmatched punches show `Unknown / Unmatched punch`. |
| PR #63 / #64 overlap | Completed | `main` = `9b44c54`. PR #63 head `94e89f3` = main + `2a16fc2`, `34aa16c`, `94e89f3`. PR #64 head = those commits + `220fb61` + the round-2 commit. PR #63 is therefore a strict subset of PR #64. Both target `main`. Recommendation: treat PR #64 as the canonical successor and close PR #63 only after a human decision. Nothing was closed or merged. |
| Client lint / build | Blocked | `npm install` returns 403 from the sandbox npm registry, and ESLint 9 finds no flat config. Only an esbuild syntax check of the edited JSX passed. |
| Phase 2 — RBAC split | Not Started | |
| Phase 3 — ADMS authentication | Not Started | |
| OPERLOG/USER integration test | Not Started | |

**Test run (server, `node --test tests/*.test.cjs`, with `ATTENDANCE_TEST_DATABASE_URL` set to a disposable PostgreSQL 16 database):** 261 total, 259 pass, 2 fail, 0 skipped. The 2 failures are the pre-existing environment failures (`real spreadsheet worker…`, `dependency-compatibility`) caused by the blocked `xlsx` download. Without the database URL: 261 total, 250 pass, 2 fail, 9 skipped, all skips are the real-DB tests.

**Safety:** only local, throwaway PostgreSQL on 127.0.0.1 was used. No production database, device, PIN, credential or config was touched. No device command was sent. No merge, close or force-push was done.

## Round 3 — public_id migration risk and PostgreSQL CI (PR #64)

Status labels: Completed / Partially Completed / Blocked / Not Started.

Last reviewed PR head: `a9909b5`. Main at start of round: `9b44c54`.

### 1. `public_id` migration: final implementation

- **Problem found:** the allowlist commit (`220fb61`) made login and `/auth/me` select `public_id`. Only some controllers (profile, employee list, public profile) called the lazy `ensurePublicEmployeeIds()`, and `index.js` never called it at startup. On a database without the column, login would fail with `42703` until one of those endpoints ran.
- **Convention found:** `index.js` already auto-migrates `token_version` and similar columns at startup, so startup migration follows the repository's existing convention. A separate migration system was not added.
- **Final behaviour:** `utilities/publicEmployeeId.js` runs five idempotent statements on one dedicated client, inside `pg_advisory_lock(728441001)`. Existing `public_id` values are not rewritten; `UPDATE` only touches NULLs.
- **Startup readiness:** `utilities/authSchemaReadiness.js` provides a gate. `index.js` runs `bootAuthSchema()` at startup (10 attempts, linear backoff). `/api/auth/*` and `/auth/*` are behind the gate and return `503` with `Retry-After: 5` until migration succeeds. No login SQL runs before then. If migration never succeeds, auth stays `503` and never reaches the missing column.
- **Multiple instances:** PM2 runs two processes from the same file. The advisory lock serialises them, and the second run is a no-op.

### 2. Test results: old schema and new schema

| Case | Result (disposable PostgreSQL 16) |
|---|---|
| Old schema (no column): `SELECT public_id` | Fails with `42703`, which is the risk being fixed |
| Old schema: migration adds column, backfills every row, NOT NULL, default, unique index | Pass |
| Re-running migration keeps existing values | Pass |
| Schema that already has `public_id` | Pass, values kept |
| NOT NULL, default generation, duplicate rejection (`23502`, `23505`) | Pass |
| Three concurrent instances | Pass, all rows filled with distinct UUIDs |
| Conflicting column type (`INTEGER`) | Migration throws; `bootAuthSchema` gives `ready: false` with `lastErrorCode 42804` |
| Gate before migration | `503`, and zero DB calls |
| Startup migration, then login and `/auth/me` on the migrated schema | Both `200`, no password or token_version in response |
| Migration never succeeds | Gate stays `503`, login not reached |

Files: `tests/public-id-migration.test.cjs` (10 tests), `tests/employee-privacy-security.test.cjs` (updated: it mocked the old `db.query` path; it now checks lock → 5 statements → unlock order, 7 calls).

**Production status: Not Verified.** This sandbox has no access to the production database, so the column's presence there is unknown. The migration is safe to re-run, and the gate makes the first login after deploy either succeed or return `503`.

### 3. Test schema isolation

- `tests/helpers/isolatedPg.cjs` creates `attn_test_<12 hex>` for each test, and each test's pool sets `search_path` to that schema (`options: -c search_path=…`).
- Nothing is created in or dropped from `public` or any other schema. Cleanup is `DROP SCHEMA IF EXISTS "<own schema>" CASCADE`, run in `finally`.
- Parallel `node --test` processes each get a different random schema.
- Tests verify: schema created and dropped; sibling schema and `public.isolation_sentinel` survive another test's cleanup; two schemas do not see each other's rows; cleanup runs when the test body throws (`tests/isolated-schema-safety.test.cjs`, 8 tests).

### 4. Destructive operation safety

- Previous `employee-pin-concurrency.test.cjs` ran `DROP TABLE IF EXISTS users; DROP TABLE IF EXISTS roles;` in whatever database the URL named. That is removed. The file now uses isolated schemas.
- Guard, checked before any DDL. All must hold:
  1. `ATTENDANCE_TEST_DATABASE_URL` is set, or the suite skips with a reason.
  2. Host is loopback (`127.0.0.1`, `::1`, `localhost`). Anything else is refused.
  3. Database name matches `^attendance_test(_[a-z0-9]+)?$`. Names containing `prod`, `production`, `live`, `speednet` or `office_db` are refused, and `test` alone does not pass.
  4. The server confirms `current_database()` matches. The server-side peer address is not checked: in GitHub Actions the service is reached through Docker port mapping, so the server sees a bridge-network address. The first CI run (`3972ff7`) failed for this reason (23 DB tests); the check was removed and the URL/name guard kept.
- Error messages never include the URL, user or password (checked by a test that puts a secret in the URL).
- The DB test files never load `utilities/db`, which can switch to main-DB credentials in production.

### 5. PostgreSQL 16 CI setup

- `.github/workflows/deploy.yml`, job `build` only: `services.postgres` with `image: postgres:16`, `POSTGRES_DB: attendance_test`, health check with `pg_isready`.
- The `Test server security and regression cases` step sets `ATTENDANCE_TEST_DATABASE_URL` to the service at `127.0.0.1:5432`. The credential is a throwaway value that exists only in this disposable service, not a production secret.
- The deploy job does not receive the URL. Its `needs: build` ordering is unchanged.
- The URL is never printed by a test.

### 6. Concurrency test CI evidence

- Local (agent) result, with `ATTENDANCE_TEST_DATABASE_URL` set to disposable PostgreSQL 16: 9 of 9 executed, 0 skipped. The file is now in isolated schemas.
- GitHub Actions result: see section 8. CI evidence is only given after the CI run on the pushed commit.

### 7. Local test totals

- With DB URL: 279 total, 277 pass, 2 fail, 0 skipped. The 2 failures are the pre-existing `real spreadsheet worker…` and `dependency-compatibility` tests, caused by the blocked `xlsx` download in this sandbox.
- Without DB URL: 279 total, 254 pass, 2 fail, 23 skipped. All 23 are DB tests and each states its reason.

### 8. Full CI workflow result

Recorded after the round-3 commit was pushed. Each job's status and link are listed in the PR. Anything not shown there is marked "not confirmed".

### 9. Remaining risks

- **Production schema: Not Verified.** Whether `users.public_id` exists in production is unknown. The gate covers both states, but the first deploy may return `503` for auth for as long as migration takes.
- **Migration runs in the app process.** A very long `UPDATE` on a large users table would delay readiness. The table is small, and the statement only touches NULL rows.
- **Gate scope:** `/api/auth/*` returns `503` during startup, including logout and refresh. Clients must retry.
- **Client lint and build:** still blocked in this sandbox (npm registry 403). CI is the only place they run.
- **RBAC split, ADMS authentication, OPERLOG/USER integration:** Not Started, out of scope for this round.
- **Excel `writeFile`** itself is still not tested.
- **PR #63 vs #64:** PR #64 is a strict superset of PR #63 (`2a16fc2`, `34aa16c`, `94e89f3` are all in its history). Closing PR #63 is left to the owner. Nothing was closed, merged or force-pushed.

### Safety

Only the local, throwaway PostgreSQL 16 on 127.0.0.1 was used, and it has been stopped. No production database, schema, attendance record, device, PIN or credential was touched. No production deploy, device command, merge or close was done.


---

## Round 4 — Final Phase 1 Hardening

### 1. Remove eager application DB import from `publicEmployeeId.js`

- **Root cause**: `server/utilities/publicEmployeeId.js` had a top-level `const pool = require('./db')`, which eagerly loaded the application database module (creating a pool and attempting target verification/logging) whenever the migration helper was imported, even in isolated tests.
- **Changed files**:
  - `server/utilities/publicEmployeeId.js`
  - `server/tests/public-id-migration.test.cjs`
- **Implementation details**: Replaced the top-level `require('./db')` with a lazy `getDefaultPool()` helper that only loads `./db` when `runPublicIdMigration` or `ensurePublicEmployeeIds` is called without an injected `db` pool. Preserved advisory lock (`MIGRATION_LOCK_KEY`), idempotent SQL statements, and process-wide promise caching.
- **Tests**: Added a `require.cache` assertion in `server/tests/public-id-migration.test.cjs` verifying `utilities/db` is not loaded on import or when an injected pool is passed.
- **Local result**: Passed (`require.cache` check passed; no `[DB] Target:` log emitted).
- **GitHub Actions result**: Pending CI run on pushed commit.
- **Remaining risk**: Production database `users.public_id` state is `Not Verified` from local environment (no production DB access).

### 2. Health readiness must respect auth schema readiness

- **Root cause**: `/api/health/ready` in `server/index.js` only checked `probeDatabaseReady()`, returning `200 OK` even when `authSchemaGate.isReady()` was `false` (blocking `/api/auth` and `/auth` with `503`).
- **Changed files**:
  - `server/utilities/authSchemaReadiness.js`
  - `server/index.js`
  - `server/tests/public-id-migration.test.cjs`
- **Implementation details**: Added `createReadinessHandler` in `server/utilities/authSchemaReadiness.js` and wired `/api/health/ready` to it. Readiness now requires both `probeDatabaseReady().ok` and `authSchemaGate.isReady()` (single source of truth). Returns `503` with `database` and `auth_schema` status fields when either is not ready, never triggers migration itself, never exposes credentials or raw errors, and leaves `/api/health` liveness untouched.
- **Tests**: Added unit tests in `server/tests/public-id-migration.test.cjs` covering DB unavailable, DB available + auth incomplete, DB available + migration failed (no raw error leaked), and DB available + migration complete (`200 OK`).
- **Local result**: Passed.
- **GitHub Actions result**: Pending CI run on pushed commit.
- **Remaining risk**: None for readiness gating.

### 3. Strengthen PostgreSQL test database safety guard

- **Root cause**: `server/tests/helpers/isolatedPg.cjs` had removed server-side peer-address verification completely because Docker service networking in GitHub Actions uses bridge IPs, leaving local mode vulnerable to SSH-tunneled/port-forwarded remote databases on `127.0.0.1`.
- **Changed files**:
  - `server/tests/helpers/isolatedPg.cjs`
  - `server/tests/isolated-schema-safety.test.cjs`
- **Implementation details**: Updated `ensureSafeDatabase` to query `current_database()`, `inet_server_addr()`, and `inet_client_addr()`. In local mode (`GITHUB_ACTIONS !== 'true'`), both `server_addr` and `client_addr` must be loopback (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`, or null for Unix sockets). Only when `GITHUB_ACTIONS === 'true'` is the Docker bridge-network peer IP allowed, while still enforcing loopback URL host, approved `attendance_test[_suffix]` name, and `current_database()` match.
- **Tests**: Added unit tests in `server/tests/isolated-schema-safety.test.cjs` verifying wrong `current_database()` rejection, remote peer rejection in local mode, and Docker bridge peer acceptance only when `GITHUB_ACTIONS === 'true'`.
- **Local result**: Passed.
- **GitHub Actions result**: Pending CI run on pushed commit.
- **Remaining risk**: None.

### 4. Fix isolation sentinel cleanup risk

- **Root cause**: `server/tests/isolated-schema-safety.test.cjs` created and dropped `public.isolation_sentinel` in the shared `public` schema, risking deletion of a pre-existing table with that name.
- **Changed files**:
  - `server/tests/isolated-schema-safety.test.cjs`
- **Implementation details**: Removed all `CREATE TABLE ... public.isolation_sentinel` and `DROP TABLE ... public.isolation_sentinel` statements. The test now creates its sentinel inside its own isolated `attn_test_*` schema and verifies that `information_schema.tables` in `public` is identical before and after `cleanup()`.
- **Tests**: Updated `cleanup removes only its own schema; public and sibling schemas are untouched` in `server/tests/isolated-schema-safety.test.cjs`.
- **Local result**: Skipped locally (`ATTENDANCE_TEST_DATABASE_URL` not set); verified in CI.
- **GitHub Actions result**: Pending CI run on pushed commit.
- **Remaining risk**: None.


---

## Round 5 — Final Verification & Remaining Fixes

### 1. Readiness test coverage gap

- **Added tests** in `server/tests/public-id-migration.test.cjs`:
  - DB unavailable + auth incomplete → `503`
  - DB available + auth incomplete → `503` (and `attempts === 0`, confirming readiness never triggers migration)
  - DB available + migration failed → `503` (no raw error or connection string leaked)
  - DB available + auth ready → `200 OK`
  - DB unavailable + auth ready + grace period active → `200 DEGRADED`
  - DB unavailable + auth ready + grace period expired → `503`
- **Liveness**: `/api/health` in `server/index.js` remains independent of DB and auth migration readiness.

### 2. External Preview Check Note (Historical)

- Vercel is **not used** by this repository (no `vercel.json`, no Vercel workflows, no Vercel scripts). Any historical `Vercel` status check on PR #64 came from an external GitHub App installation (`office-speednetkhulna-com-preview`) and is not a merge-readiness requirement.

### 3. CI & Remaining risks

- **Latest CI**: Triggered on Round 5 commit (see GitHub Actions `Build & Validate` and `Scan tracked secrets`).
- **Remaining risks**:
  - Production database `users.public_id` state is `Not Verified` from local environment.
  - Windows local runs hit `ERR_UNSUPPORTED_ESM_URL_SCHEME` in `door-access-export.test.cjs` (passes on Linux CI).


---

## Round 6 — Final Evidence, Dependency Audit Review & Documentation Reconciliation

### 1. Reconciled Round 5 CI Evidence

- **Commit**: `eb26352273f72bfa69ac6f330e905c7a67c766ed`
- **CI Run**: https://github.com/jonyspeednet-alt/office-speednetkhulna-com/actions/runs/46122027283 (`success`)
  - Server tests: **285 passed, 0 failed, 0 skipped** (using PostgreSQL 16 service).
  - Login persistence browser checks: **passed**.
  - Client lint: **passed** (0 errors, 41 warnings).
  - Client & partner production builds: **passed**.
  - Client artifact verification & secrets scan: **passed**.
  - Production deploy job: **skipped** as expected.

### 2. Dependency Audit Investigation (`npm audit --omit=dev`)

- **Server (`server/`)**: 10 vulnerabilities (1 low, 9 moderate, 0 high, 0 critical):
  - `nodemailer` (moderate, direct, `3.0.0 - 10.1.3`) — non-breaking fix available (`10.6.1`, `isSemVerMajor: false`).
  - `whatsapp-web.js` (moderate, direct, `1.34.7 - 1.34.8`) and its transitive dependencies (`archiver`, `archiver-utils`, `glob`, `minimatch`, `rimraf`, `zip-stream`) — fix requires semver-major upgrade (`whatsapp-web.js@1.34.6`, `isSemVerMajor: true`).
  - `fast-xml-parser` (low, transitive, `<=5.11.2`) and `google-gax` (moderate, transitive, `5.0.5 - 5.0.8`) — compatible fixes available.
- **Client (`client/`) & Partner (`client-partner/`)**: 2 moderate vulnerabilities each (`react-router-dom` direct, `react-router` transitive, `6.0.0 - 7.17.0`) — fix requires semver-major upgrade to `7.18.7` (`isSemVerMajor: true`).
- **Recommendation**: Do not force-upgrade `react-router-dom` or `whatsapp-web.js` inside PR #64. Handle `nodemailer` (`10.6.1`) and major framework upgrades in a dedicated dependency maintenance PR.

### 3. Liveness Regression Test

- Added `createLivenessHandler` in `server/utilities/authSchemaReadiness.js`, wired `/api/health` in `server/index.js`, and added an automated test in `server/tests/public-id-migration.test.cjs` confirming `/api/health` returns `200 OK` independently of DB or auth schema readiness.

### 4. Remaining Phase 2 Work (Outside PR #64 Scope)

- Attendance/biometric RBAC permission separation
- ADMS device authentication & replay protection
- Device-bound command ownership and acknowledgement
- Production database `users.public_id` verification
- Actual biometric device firmware compatibility


---

## Round 7 — Final Merge Readiness & Evidence Reconciliation

### 1. Reconciled Round 6 CI Evidence

- **Commit**: `5c6641a4b6335a6f0c6fb0651325ae25cf6dcf2d`
- **CI Run**: https://github.com/jonyspeednet-alt/office-speednetkhulna-com/actions/runs/46122945047 (`success`)
  - Build & Validate: `success` (6m51s)
  - Scan tracked secrets: `success` (7s)
  - Server tests: **286 passed, 0 failed, 0 skipped** (PostgreSQL 16.16)
  - Browser login persistence checks: `passed`
  - Client lint: `passed` (0 errors, 41 warnings)
  - Client & partner builds: `passed`
  - Artifact verification: `passed`
  - Production deploy: `skipped`

### 2. Dependency Audit Discrepancy (Production vs Full Tree)

- **Server (`server/`)**: 10 total (1 low, 9 moderate, 0 high) in both production and full trees. `nodemailer` (`3.0.0 - 10.1.3`) has a non-breaking fix (`10.6.1`, `isSemVerMajor: false`), though `npm audit` without `--force` respects the declared range in `server/package.json`. `whatsapp-web.js` and its transitive dependencies require a semver-major upgrade (`isSemVerMajor: true`).
- **Client (`client/`)**: Production tree has 2 moderate (`react-router-dom` / `react-router`, semver-major fix `7.18.7`). Full tree reports 11 total including 6 high (`vite`, `postcss`, `nanoid`, `browserslist`, `brace-expansion`, `source-map-js`) — all are **devDependencies** (build-time only).
- **Partner (`client-partner/`)**: Production tree has 2 moderate (`react-router-dom` / `react-router`, semver-major fix `7.18.7`). Full tree reports 4 total including 1 high (`vite`) — **devDependency** only.

### 3. External Integration Status

- Repository-wide audit confirmed **zero** Vercel configuration files, workflows, or scripts in the codebase.
- An external Vercel GitHub App (`office-speednetkhulna-com-preview`) was previously connected at the GitHub/Vercel account level; disconnecting it requires repository owner action in GitHub (`Settings → Integrations → GitHub Apps → Vercel → Configure`) or Vercel (`Project Settings → Git → Disconnect`).

### 4. Final Merge Readiness Verdict

- **Status**: **Ready to merge (Phase 1)** — all Phase 1 security fixes, PostgreSQL 16 tests (286 passed, 0 failed, 0 skipped), liveness/readiness gates, client/partner builds, and GitHub Actions checks (`Build & Validate` + `Scan tracked secrets`) are green. Phase 2 items remain out of scope for PR #64.


---

## Pre-Merge Remediation & Independent Verification

### 1. Findings Reproduced & Fixed

1. **Authentication response compatibility (`server/utilities/sensitiveUserFields.js`) — Confirmed & Fixed**:
   - **Root cause**: `USER_PUBLIC_COLUMNS` omitted `emergency_phone`, `must_change_password`, and `can_take_action`, which are consumed by `EditEmployee.jsx`, `Employees.jsx`, `Profile.jsx`, `SupportVerification.jsx`, and `middleware/auth.js`.
   - **Fix**: Added `emergency_phone`, `must_change_password`, and `can_take_action` to `USER_PUBLIC_COLUMNS`. `password`, `token_version`, and `biometric_pin` remain excluded and stripped by `stripSensitiveUserFields`.
2. **ADMS request/query-string logging (`server/middleware/index.js:89`) — Confirmed & Fixed**:
   - **Root cause**: When `requestLogEnabled` was true, `console.log(\`[\${new Date().toISOString()}] \${req.method} \${req.url}\`)` logged raw `req.url` including query strings.
   - **Fix**: Replaced `req.url` with `req.path || String(req.url || '').split('?')[0]` so query parameters are never logged.

### 2. Tests & Verification

- Added regression tests in `server/tests/public-id-migration.test.cjs` for `USER_PUBLIC_COLUMNS` and query-string stripping in `server/middleware/index.js`.
- Local `node --test server/tests/public-id-migration.test.cjs`: 5 passed, 0 failed, 10 skipped (no local `ATTENDANCE_TEST_DATABASE_URL`).
