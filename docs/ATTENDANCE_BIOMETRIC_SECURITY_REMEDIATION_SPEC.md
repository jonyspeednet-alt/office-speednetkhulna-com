# Attendance & Biometric Security Remediation — Agent Implementation Specification

**Status:** Ready for implementation review  
**Target base:** `main` (verify current HEAD before coding)  
**Scope:** Attendance API authorization, biometric PIN data minimization, ZKTeco ADMS device authentication and command ownership.  
**Important:** This is an implementation specification based on repository source review. It is not evidence of production exploitation. No production device, attendance record, credential or network control was tested during the audit.

## 1. Purpose and working rules

An implementation agent should use this document as the single task checklist for the remaining Attendance/Biometric security work. Inspect current code first; the repository may have changed since this document was written.

- Work on a dedicated branch from the latest `main`; do not commit directly to `main`.
- Do not change production data, device configuration, secrets or firewall/VPN settings.
- Do not silently break existing ZKTeco device compatibility. Identify exact models/firmware and protocol behavior before enabling enforcement.
- Do not add a generic fallback that accepts unauthenticated devices when authentication fails.
- Keep changes narrowly scoped. Do not refactor unrelated attendance calculation or UI code.
- Add automated tests and run the relevant existing test/build/lint commands. Report exact commands and results; never claim tests passed if not run.
- Update this document with implementation status, migrations, deployment/rollout steps, compatibility notes and unresolved risks.
- Never include real device secrets, biometric PINs, employee personal data or production payloads in tests, logs, commits or documentation.

## 2. Current source-review baseline

The following observations were confirmed in the inspected `main` source at the time of this specification:

1. `server/routes/attendanceRoutes.js` now protects daily summary, monthly matrix, raw logs, remote unlock, device CRUD/configuration, device commands and manual adjustment with `requireAnyPermission(['p_manage_leaves'])`. Own-attendance and late-reason endpoints remain self-service; late approval has controller-level approver/global checks.
2. The same `p_manage_leaves` capability therefore covers unrelated operations including leave management, attendance changes and biometric device/door commands. This is over-broad privilege coupling.
3. Employee directory and profile code now masks another employee's `biometric_pin` for non-managers, but this is not complete data minimization.
4. `attendanceController.js` still selects biometric PIN in daily summary/raw-log query paths.
5. `authController.js` login and `getMe` still use broad user projections (`SELECT *` / `SELECT u.*`) and remove password/token_version but do not explicitly exclude biometric PIN and other sensitive fields.
6. `server/routes/biometricRoutes.js` exposes ADMS `/iclock/cdata`, `/iclock/getrequest`, and `/iclock/devicecmd` handlers without application-level device authentication middleware.
7. `biometricPushController.js` accepts caller-supplied serial numbers, updates/registers devices on push, serves pending commands by serial and updates command status by command ID. No per-device proof, replay protection or acknowledgement ownership proof was identified in the reviewed path.
8. The ADMS handshake response currently advertises `Encrypt=0`; protocol compatibility and transport protection must be evaluated before choosing an authentication design.
9. The handler writes request query and up to 300 characters of raw request body to `/tmp/zkteco_debug.log`. This must be reviewed and redacted/removed as part of the device endpoint hardening.

These are source-level observations only. Verify them again against the current branch before implementation.

## 3. Workstream A — Separate Attendance and Biometric permissions

### A1. Define a canonical capability matrix

Do not keep using `p_manage_leaves` as the single permission for all device and attendance operations. Add or map canonical permissions through the existing permission registry and role UI in a backwards-compatible, explicit way.

Recommended capability set (final names should follow the repository's canonical naming conventions):

| Capability | Intended operations |
|---|---|
| `attendance.view` | Organization/authorized-scope daily summary, monthly matrix and raw punch logs |
| `attendance.manage` | Manual attendance adjustment and other attendance record corrections |
| `attendance.approve_late` | Approve late-arrival requests within assigned approver scope; global override separately controlled |
| `biometric.devices.view` | View registered device inventory and health |
| `biometric.devices.manage` | Add/update/disable/delete device metadata and configuration |
| `biometric.devices.command` | Unlock, reboot, user sync, check and other remote commands |

Requirements:
- Keep `my-attendance` and own late-reason submission available to authenticated users, with strict own-user row scope.
- Keep late approval tied to the employee's designated approver/final approver or an explicit global approval permission. Do not let a route-level permission bypass the controller's per-record check.
- Device commands must require `biometric.devices.command`; device CRUD must require `biometric.devices.manage`; read-only inventory must require `biometric.devices.view`.
- Attendance viewing must not imply attendance mutation or door unlock.
- Leave management must not automatically imply biometric device control.
- Decide whether legacy `p_manage_leaves` maps temporarily to attendance capabilities. If a compatibility bridge is needed, make it explicit, time-bounded and documented; do not silently map it to biometric command privileges.
- Update permission registry aliases, role editor/catalogue, frontend page gates and backend routes/controllers consistently.
- Ensure Master Admin / global override behavior follows the existing central permission semantics, not ad hoc role-name string checks.

### A2. Enforce at both route and object level

- Route middleware is necessary but not sufficient: confirm controller-level checks and record-level approver ownership remain effective.
- Validate target device IDs and command target serials against registered, active devices.
- If office/branch device scope exists or is introduced, derive allowed office scope from authenticated identity on the server; do not trust a client-supplied office ID.
- For remote unlock and other high-impact commands, log actor, capability, device, command type, target, timestamp, outcome and correlation ID.
- Do not log PINs, device secrets, full raw payloads or authentication headers.

### A3. Permission regression tests

Test every role/capability combination, including:
- ordinary employee;
- leave manager with no attendance/device permissions;
- attendance viewer;
- attendance manager;
- biometric device viewer;
- biometric device manager;
- biometric command operator;
- designated late approver;
- global administrator / Master Admin;
- deactivated user and stale session.

Acceptance criteria:
- Leave-only permission cannot view/modify attendance beyond own self-service and cannot list/manage/control biometric devices.
- Attendance view cannot adjust records or send commands.
- Attendance manage cannot send device commands unless separately granted.
- Device view cannot mutate or command.
- Device manage cannot issue high-impact commands unless separately granted.
- Command operator cannot alter attendance records unless separately granted.
- Non-approver cannot approve another employee's late record by guessing its ID.
- Denials are 403 (or the repository's standard authorization response) and do not disclose protected object details.

## 4. Workstream B — Remove biometric PIN from general API responses

### B1. Use explicit response projections

Remove `biometric_pin` from all general-purpose responses, regardless of whether the viewer is a manager or the record belongs to the current user.

At minimum inspect and fix:
- `server/controllers/employeeController.js`: employee list, paginated list, profile/detail and any alternate serializers.
- `server/controllers/profileController.js`: `GET /profile/:id` and any self-profile response.
- `server/controllers/attendanceController.js`: daily summary and raw punch logs, plus any exports/report endpoints returning the PIN.
- `server/controllers/authController.js`: login and `GET /auth/me`; replace broad `SELECT *` projections with explicit allowlists.
- Any frontend service, export, report, device sync or other endpoint that returns a user row containing `biometric_pin`.

Do not rely on a final mask applied to only one route. Prefer explicit SQL column allowlists and a shared safe serializer where appropriate. Avoid `SELECT *` for user-facing API payloads.

### B2. Keep device enrollment functional without exposing PINs

If device provisioning needs an employee's biometric enrollment identifier:
- Trace the actual device user-sync flow and determine whether it uses `biometric_pin`, `employee_id`, or another identifier.
- Prefer a dedicated server-to-device provisioning operation that retrieves only the required identifier internally and never returns it to general browser/mobile clients.
- If an authorized operator must view or reset an enrollment identifier, use a separate purpose-limited capability and endpoint, with audit logging and no bulk directory exposure.
- Do not break current device enrollment/sync workflows; add integration tests for the actual sync payload and ensure the secret/identifier is not returned in ordinary API JSON.
- Do not assume `biometric_pin` is a reusable authentication secret until the device protocol and enrollment semantics are verified. If it is a credential, plan rotation/reset and access-log review with the system owner.

### B3. Data minimization tests

- Search API response objects and SQL projections for `biometric_pin` across server controllers/routes.
- Test login, `/auth/me`, employee list, employee detail, profile, daily attendance, raw logs, reports and exports.
- Assert the property is absent, not merely set to null, for ordinary responses.
- Include manager, non-manager, self and other-employee cases.
- Verify device provisioning still works through the server-side flow without exposing PIN values to clients.
- Add a static guard/test where practical to prevent new broad user projections from reintroducing sensitive fields.

## 5. Workstream C — Authenticate ZKTeco ADMS devices

This is the highest-risk remaining application-level issue. Design must be compatible with the actual installed ZKTeco models/firmware and the ADMS protocol.

### C1. Device identity and credential lifecycle

Implement per-device identity and authentication:
- Each device must be pre-registered or enrolled through an authenticated administrative workflow.
- Generate a cryptographically strong, unique secret per device (not a shared fleet-wide key).
- Store only a suitable keyed hash/verifier where feasible; never store or log plaintext secrets.
- Provide controlled credential provisioning, rotation, revocation and device decommissioning.
- Unknown serial numbers must not auto-register as trusted devices merely because a request supplies that serial.
- Device IP address or serial number alone is not authentication.
- Treat `X-Forwarded-For` as untrusted unless the Express proxy trust configuration is explicitly verified. Do not use caller-controlled forwarding headers as device identity or authorization.
- Do not embed a universal secret in frontend code or public configuration.

### C2. Request authentication and replay resistance

Choose a protocol that the deployed ZKTeco firmware can actually produce. Preferred design, if supported:
- HMAC-SHA256 over a canonical request representation (HTTP method, path, serial, timestamp, nonce, body digest).
- Timestamp window with carefully chosen clock-skew tolerance.
- One-time nonce/replay store with expiry and atomic uniqueness.
- Constant-time signature comparison.
- Strict request-body size limits and canonicalization rules.
- Separate authentication result from business validation; reject before any DB mutation or command retrieval.

If the devices cannot generate HMAC/signatures:
- Do not pretend that a static serial or source IP is equivalent to cryptographic authentication.
- Evaluate supported device password/communication-key features, TLS/VPN or private-network controls, reverse-proxy mTLS where technically possible, and a trusted gateway/adapter.
- Document the residual risk and obtain an explicit system-owner decision before rollout.
- Do not ship a fake or optional authentication mechanism that leaves the public endpoint accepting unauthenticated requests.

### C3. Apply authentication to every ADMS operation

Protect all mounted aliases and methods, including:
- `/iclock/cdata`
- `/iclock/getrequest`
- `/iclock/devicecmd`
- `/api/biometric/iclock/cdata`
- `/api/biometric/iclock/getrequest`
- `/api/biometric/iclock/devicecmd`

Check `server/index.js` and every router mount so no alternate path or method bypasses the guard. Authentication must occur before:
- heartbeat/last-seen/IP updates;
- device auto-registration or metadata changes;
- attendance log insertion and recalculation;
- OPERLOG/USER-triggered cross-device command enqueue;
- command polling;
- command acknowledgement/status mutation.

Do not allow an unauthenticated `options=all` handshake to register or mark a device trusted. If a protocol handshake must remain unauthenticated for compatibility, it must be strictly read-only and must not reveal secrets, drain commands, mutate trusted device state or accept attendance/user data. Document why it is safe.

### C4. Command polling and acknowledgement ownership

- Poll only commands assigned to the authenticated device serial.
- Bind a claim/lease token to each command delivery; use an unguessable token or authenticated acknowledgement proof.
- Acknowledge/fail only the command claimed by that same device and valid lease.
- Reject a command ID submitted by a different device, even if the ID is guessed.
- Make acknowledgements idempotent; duplicate acknowledgements must not corrupt final state.
- Define lease expiry/retry semantics and prevent stale acknowledgements from overwriting a newer attempt.
- Do not let a device push an OPERLOG/USER record that queues commands to every other device unless that operation is explicitly authenticated and separately authorized by trusted server policy.
- Preserve audit evidence for command actor/source, device, command, claim, attempts and final status.

### C5. Logging and abuse controls

- Remove raw body logging to `/tmp/zkteco_debug.log`, or replace it with structured, allowlisted metadata.
- Never log PINs, biometric templates, card identifiers, device secrets, signatures, authorization headers or raw attendance/user payloads.
- Add per-device request size, concurrency and abuse controls that do not break legitimate batch ATTLOG uploads.
- Apply bounded parsing and strict input validation to serial, PIN, timestamps, verify state/type, table names and command identifiers.
- Add metrics for authenticated/rejected requests, unknown device, replay, signature failure, parse failure, duplicate attendance row, command poll/ack and device heartbeat.
- Ensure logs have access controls and retention policy.

## 6. Workstream D — Database, migration and operational rollout

Before migration:
- Inspect current `biometric_devices` and `biometric_device_commands` schema, indexes, constraints and existing device records.
- Inspect actual device models, firmware, communication settings, ADMS URL, network path and whether TLS/VPN is used. Do not copy secrets into the repo or report.
- Identify existing device serials and owner-approved enrollment plan without exposing personal data.

Migration requirements:
- Add only required credential verifier/version/status/rotation metadata and command lease/ownership fields.
- Add unique constraints/indexes for serial, nonce/replay keys and command lease identifiers as appropriate.
- Make migrations idempotent and reversible where possible.
- Do not invent default credentials for existing devices.
- Existing devices must remain explicitly `pending_enrollment` / `unverified` until securely provisioned; do not silently mark them authenticated.
- Provide a secure administrative enrollment/rotation procedure and emergency revoke procedure.
- Back up relevant database state before production migration and rehearse restore in a non-production environment.

Rollout:
1. Inventory actual devices and confirm protocol support.
2. Implement and test authentication in isolated staging with a test device or protocol simulator.
3. Enroll one pilot device; verify heartbeat, attendance push, command poll and acknowledgement.
4. Confirm rejected/unknown/replayed requests cause no state mutation.
5. Roll out device-by-device with monitoring and rollback plan.
6. Disable legacy unauthenticated mutation paths only after compatibility and owner sign-off; never leave a permanent silent bypass.
7. Verify reverse proxy/firewall/VPN and Express proxy trust configuration in production separately.

## 7. Required automated test matrix

### Attendance and permission tests
- Route-level allow/deny matrix for every capability above.
- Object-level late approval and self-approval rejection.
- Own-attendance ID tampering.
- Device CRUD vs command permission separation.
- Permission revoked while session remains active; verify effective revocation behavior.

### PIN data exposure tests
- Login and `/auth/me` JSON must not contain `biometric_pin`.
- Employee list/detail/profile: self/other × manager/non-manager.
- Attendance daily summary/raw logs/reports/export must not contain PIN.
- Device sync integration test confirms required enrollment data remains server-side and functional.

### ADMS authentication tests
- Valid device request succeeds.
- Unknown serial rejected without device row creation.
- Missing/invalid signature rejected.
- Wrong device secret rejected.
- Expired timestamp rejected.
- Replayed nonce rejected.
- Tampered method/path/query/body rejected.
- Oversized and malformed payload rejected safely.
- Both root and `/api/biometric` aliases are protected.
- `GET`, `POST`, `PUT` or other accepted methods cannot bypass authentication.
- Handshake cannot mutate trust state or drain commands.
- ATTLOG from unverified device cannot insert logs or trigger recalculation.
- OPERLOG/USER from unverified device cannot enqueue commands.
- Authenticated device A cannot poll device B's commands.
- Device B cannot acknowledge/fail device A's command.
- Expired/stale lease acknowledgement rejected.
- Duplicate valid acknowledgement is idempotent.
- No PIN, secret, signature or raw payload appears in logs.

### Reliability and compatibility tests
- Legitimate multi-line/bulk ATTLOG upload remains supported.
- Duplicate delivery does not create duplicate attendance rows where existing idempotency rules require dedupe.
- Device clock drift within documented tolerance behaves predictably.
- Device reconnect, credential rotation and revoked-device behavior tested.
- Worker/server restart and command lease recovery tested.
- Migration tested against a copy of representative schema/data, not production.

## 8. Definition of done

Do not mark this work complete until all conditions hold:

- [ ] Canonical permission matrix approved and implemented; leave-only permission no longer grants biometric control.
- [ ] Backend route and object-level checks cover all attendance and device operations.
- [ ] PIN is absent from all general-purpose API responses, including login, `/auth/me`, profile, attendance and exports.
- [ ] Device provisioning remains functional without returning PIN/credential data to general clients.
- [ ] Every ADMS alias and mutating operation authenticates a registered device before side effects.
- [ ] Unknown, revoked, invalid and replayed device requests fail closed.
- [ ] Command polling and acknowledgements are bound to the authenticated device and valid command lease.
- [ ] Raw sensitive debug logging is removed/redacted.
- [ ] Automated tests are added and relevant tests/build/lint have actually been run.
- [ ] Migration, device enrollment, rotation, revoke, rollout and rollback procedures are documented.
- [ ] Staging pilot validates actual device firmware compatibility.
- [ ] No production rollout is claimed until system owner approves and deployed configuration/network controls are verified.

## 9. Explicit out-of-scope items

Unless separately approved, do not:
- rewrite attendance calculation, timezone, night-shift, leave overlay or monthly matrix behavior;
- change payroll/leave policy or attendance business rules;
- reset or rotate real employee biometric PINs;
- contact production devices or send unlock/reboot commands;
- change production firewall, DNS, VPN, reverse proxy or device configuration;
- alter production attendance records or device command history;
- remove existing device functionality merely to make security tests pass.

## 10. Implementation agent hand-back format

At completion, report:
1. Branch and commit/PR links.
2. Files changed and concise explanation.
3. Permission matrix before/after.
4. Every API response checked for biometric PIN, with test evidence.
5. ADMS authentication protocol selected and proof it is supported by actual device firmware.
6. Migration details and rollback procedure.
7. Test commands, pass/fail counts and any tests not run.
8. Remaining compatibility/security risks and production rollout prerequisites.
9. Confirmation that no production devices/data/configuration were touched.

**Audit conclusion:** Attendance route RBAC and limited PIN masking have already been added in the repository, but they are incomplete. The key remaining work is permission separation, comprehensive PIN data minimization and real device authentication/command ownership for ZKTeco ADMS.
