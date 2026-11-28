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
