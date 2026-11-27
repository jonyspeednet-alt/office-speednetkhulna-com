# Support Ticket Module — Red-Team Security Test Specification

> Review date: 2026-11-27
> Repository snapshot: main at 747c9c8ce3c6dbc865664e8f8a241532a76f1295
> Status: specification only. Tests have not been run. No production data or endpoints were accessed.

## 1. Safety rules

- Run only against an isolated test deployment with synthetic users, customers, tickets, SMS rows and files.
- Do not enumerate production upload URLs, guess production IDs, or probe another real user's files.
- Use actors: unauthenticated visitor, Head Office support admin, Branch A support user, Branch B support user, primary technician, additional technician and unrelated technician.
- Assert response status, response body, headers and side effects. A denied response is not sufficient if a database write, file write, event or notification still occurred.
- Capture current behavior first. Do not weaken expected-security assertions to match existing behavior.
- Separate technical findings from policy decisions. Company-wide visibility must be explicitly approved.

## 2. Evidence-backed tests

### RT-01 — Public static attachment access

Evidence: ticket uploads are stored under server/uploads/ticket_attachments. The upload and work-report controllers persist /uploads/ticket_attachments/<filename>. The upload API rewrites its response path to the authenticated API route. The /uploads middleware authenticates nid- files specifically, while other files continue to express.static. The authenticated attachment controller checks ticket association and sets private cache headers.

Test steps:
1. Upload a synthetic image to a synthetic ticket using the authenticated API.
2. Obtain the generated filename from the response or test fixture; never guess filenames.
3. Request /uploads/ticket_attachments/<filename> without a session.
4. Repeat as an unrelated authenticated user.
5. Request /api/support/tickets/:id/attachments/:file as unauthenticated, unauthorized and authorized actors.
6. Inspect cache headers and any reverse-proxy/CDN behavior in the isolated environment.

Expected: direct static path must not disclose the file. Authenticated API denies unauthenticated and unauthorized actors and serves only authorized actors. Private files must not enter a shared cache.

Severity: potentially Critical/High depending on discoverability and file sensitivity. Runtime exploitability is not yet established.

### RT-02 — Additional technician membership

Evidence: ticket creation stores the first technician in assigned_to and remaining IDs in additional_technician_ids. requireOwnTicket, field-technician list filtering and getMySummary use assigned_to only.

Test steps:
1. Create Ticket A with technician P as primary and S as an additional technician.
2. As S, call technician list, detail, status, comment, attachment and work-report endpoints.
3. Check S's mine list and my-summary.
4. Repeat as unrelated technician U.
5. Remove S from the team and retry all requests using S's still-active session.

Expected: S receives only the explicitly approved team capabilities; U is denied; removed S loses access immediately; P retains primary-assignee access.

Policy decision: decide whether additional technicians have the same write privileges as the primary technician, read-only access, or narrower capabilities. Do not silently assume equivalence.

### RT-03 — Branch scope on customer search

Evidence: customer search applies an assigned-ticket predicate for field technicians. For non-technician users, the inspected query does not append support-office scope. The inspected route declaration has no requireSupportOffice middleware.

Test steps:
1. Seed synthetic customers and tickets in Branch A and Branch B.
2. As a Branch A non-technician support user, search a unique identifier belonging only to Branch B.
3. Repeat as Branch B and Head Office users.

Expected: if branch isolation is policy, Branch A receives no Branch B customer record, phone, address or PPPoE data. Head Office behavior follows the approved policy.

Policy decision: confirm whether branch staff may search company-wide customers. Document the decision and regression test either way.

### RT-04 — Branch scope on SMS logs

Evidence: GET /sms-logs requires support.ticket.view but the inspected route does not apply requireSupportOffice. listSmsLogs queries sms_logs without joining tickets or filtering by office.

Test steps:
1. Seed synthetic SMS rows with reliable Branch A and Branch B linkage, if the schema supports it.
2. As Branch A user, request the list and search for a Branch B synthetic phone number.
3. Repeat as Head Office user.

Expected: if logs are branch-scoped, Branch A cannot view Branch B message content or phone numbers. If logs are intentionally global, only explicitly approved roles should have global visibility.

Policy/schema decision: establish whether SMS logs are global or branch-owned. If the schema has no trustworthy office linkage, record a data-model gap rather than inventing a filter.

## 3. Authorization regression matrix

| Actor | Own primary ticket | Additional-team ticket | Unrelated technician ticket | Other branch ticket |
|---|---|---|---|---|
| Unauthenticated | Deny | Deny | Deny | Deny |
| Primary technician | Allow by technician policy | N/A | Deny | Deny |
| Additional technician | N/A | Per approved capability | Deny | Deny |
| Unrelated technician | Deny | Deny | Deny | Deny |
| Branch A support user | Branch A policy | Branch A policy | Branch A policy | Deny if isolation applies |
| Head Office support user | Per permission | Per permission | Per permission | Per permission |

For every denied request, assert no database writes, file creation, event insertion, notification dispatch or sensitive data in the response.

## 4. Additional high-value negative tests

### RT-05 — Team removal and stale sessions
Remove a technician while their app session remains active. Retry detail, comments, status, report and attachment calls. Expected: authorization is re-evaluated on every request and removed users lose access.

### RT-06 — Cross-ticket attachment mismatch
Request a filename belonging to Ticket A through Ticket B's authenticated attachment route. Expected: not found or denied; no cross-ticket file read.

### RT-07 — Filename/path traversal
Submit encoded separators, dot segments, unexpected extensions and malformed filenames. Expected: safe rejection and no filesystem escape.

### RT-08 — Internal comment confidentiality
Create an internal comment and inspect technician app, customer history, exports and role-specific views. Expected: internal notes never appear in customer-facing or unauthorized surfaces.

### RT-09 — Work-report ownership and review
Try to submit a report to another technician's ticket, approve/reject without review permission, and use a report ID belonging to another ticket. Expected: deny and prevent cross-ticket mutation.

### RT-10 — Upload content validation
Upload a file with an allowed extension but mismatched MIME/signature. Expected: reject or safely re-encode under an explicit file policy; never trust client MIME alone.

## 5. Suggested automated suites

- support-attachments.security.test: RT-01, RT-06, RT-07, RT-10.
- support-team-authorization.test: RT-02, RT-05, RT-09.
- support-branch-isolation.test: RT-03, RT-04.
- support-comment-privacy.test: RT-08.

Use the repository's existing test runner and conventions. Inspect the current test setup before introducing a framework. Each test should arrange synthetic fixtures, authenticate as the actor, perform one request, assert status/body/headers and side effects, then clean up in teardown.

## 6. Execution order

1. RT-01 attachment path isolation.
2. RT-02 team membership authorization.
3. RT-03 and RT-04 after policy decisions.
4. RT-05, RT-06 and RT-07.
5. RT-08, RT-09 and RT-10.

## 7. Completion gate and audit limits

Do not close a finding until its policy is approved, a regression test exists, the test passes in an isolated environment, side effects and logs are checked, and implementation and documentation agree.

This is a test specification, not evidence that tests passed. No production traffic, customer records, live credentials, external messaging providers, routers or production files were accessed. No application code, schema or deployment configuration was changed.

### RT-02A — Additional-team privilege escalation through shared guard

Evidence: `requireOwnTicket` is shared by both read and write routes. It protects ticket detail, ticket update, comments, attachments and report submission. A naive change that treats additional technicians as owners would grant broader write access than the proposed Read + Report policy.

Test steps:
1. Authenticate as an additional technician on a synthetic ticket.
2. Verify permitted ticket read and work-report submission.
3. Attempt ticket PATCH/status transition, comment POST, general attachment POST, revert and delete.
4. Verify each denied action creates no DB mutation, event, notification or file.

Expected: only explicitly allowed read/report capabilities succeed; all other mutations are denied.

### RT-02B — Sensitive fields in ticket detail response

Evidence: `GET /tickets/:id` currently returns all comments (including `is_internal`), attachments, verification records/revisions, events and work reports in one response. Live status is a separate endpoint exposing PPPoE/router status.

Test steps:
1. Seed a synthetic ticket with one internal comment, one ordinary comment, one general attachment, one verification record/revision and reports by two different technicians.
2. Request ticket detail as primary technician, additional technician, unrelated technician and ordinary support user according to the approved policy.
3. Inspect the complete response recursively, including nested report photos.
4. Request live status as an additional technician.

Expected under the proposed least-privilege default: additional technician receives only permitted operational details, non-internal comments and approved report history. Internal comments, verification details, general attachments, other technicians' report photos and live router status are excluded/denied unless a separate explicit permission grants them. Unrelated technicians receive no ticket data.

### RT-02C — Team-aware list, summary and customer history

Evidence: inspected list, summary, customer search and customer-comment history predicates use `assigned_to` without consistently checking `additional_technician_ids`.

Test steps:
1. Seed a ticket with distinct primary and additional technicians and a customer with synthetic history.
2. Request ticket list, my-summary, customer search and customer comments as each technician.
3. Remove the additional technician and repeat requests using the same still-valid session.

Expected: additional technician sees only permitted team ticket/customer scope while membership is active; after removal, all such access is denied or omitted immediately.



### RT-04A — SMS log schema cannot support trustworthy branch filtering

Additional schema evidence: `sms_logs` stores recipient phone, message body, status, sender user ID and timestamp only. It has no ticket, customer or office ownership key. SMS sender inserts do not supply a ticket/office reference. The current log list is global. Sender's current office is not a safe historical ownership key because staff can transfer branches.

Expected: do not implement a guessed office filter. Either (a) explicitly approve global log access and restrict it to named high-trust permissions, or (b) add a reliable ownership field for future records and define a conservative policy for legacy rows that cannot be safely attributed. Tests must verify legacy unowned logs are not exposed to branch users under a branch-isolation policy.

Retention note: inspected cleanup cron deletes SMS logs older than 90 days. Do not describe SMS logs as append-only or indefinite-retention.


### RT-03A — Branch user customer search must not return other-office customers

Fixture: one customer has a ticket in Branch A; another has a ticket only in Branch B; a third has no ticket; include a customer with tickets in both a branch and Corporate Office zone according to the existing office-scope rule.

Expected:
- Branch A user sees only customers with a ticket matching Branch A's established office/zone predicate.
- Branch A user does not see Branch B-only or unassigned customers.
- Head-office user retains the explicitly intended global search behavior.
- Field technician receives the intersection of branch scope and authorized ticket assignment/team scope, not assignment-only global scope.
- Missing/unrecognized work location is rejected before customer data is queried.
- Search response does not include unnecessary sensitive fields beyond the approved customer-search projection.

Assert both response rows and SQL parameters/predicates; do not accept frontend-only filtering.


### RT-05A — Internal and verification data must not leak through generic reads

Fixture: ticket with one public comment, one internal comment, verification record + revision, general attachment, report photo and events with metadata.

Expected for ordinary field technician ticket-view capability:
- Generic detail and comments/timeline responses omit internal comment text and internal comment identifiers.
- Verification record and revision history are absent unless a distinct verification permission is present.
- Only explicitly authorized attachment metadata is returned; report photos are not implicitly treated as general attachments.
- Event metadata is projected/filtered rather than returned wholesale.
- No sensitive fields are merely hidden by frontend code; assert raw API JSON.

### RT-06A — Report submission must be atomic with ticket state

- Race report submission against a concurrent transition to resolved/closed/cancelled. Exactly one serialized outcome is allowed: either report commits while ticket is non-terminal before closure, or closure wins and report is rejected. Never commit a report after terminal state.
- Upload a photo then force validation, DB insert, event insert and commit failures. No orphaned permanent file may remain; no partial report/attachment/event rows may remain.
- Terminal-ticket photo submission must not leave a file behind.

### RT-06B — Work-report review must be single-winner

- Two reviewers concurrently approve/reject the same submitted report. Exactly one transition succeeds; the other receives conflict and creates no review event.
- Already approved/rejected report cannot be reviewed again.
- Review update must be conditional/locked and exactly one row must be updated before event insert.
- Verify transaction rollback leaves status and event history unchanged on failure.

### RT-06C — Attachment categories are separately authorized

- A ticket-view user cannot retrieve report photos or general attachments unless the relevant capability permits it.
- Filename guessing across ticket IDs and report IDs returns not found/denied.
- Removing team membership immediately revokes report-photo retrieval.


### RT-07A — Assignment eligibility and office boundary

- Assign inactive user as primary or additional technician: request rejects with explicit validation error.
- Assign active office employee without technician eligibility: request rejects.
- Submit a list containing one valid and one invalid/ineligible additional ID: reject atomically; do not silently drop a member.
- Test numeric and string IDs, duplicates, primary also repeated in additional list, empty list (clear team), and maximum team size.
- Branch A user cannot read or mutate Branch B ticket even if a client submits a different office value.
- Head Office organization-wide access is tested as a separate privileged policy; it must not be accidentally granted to branch users.
- If cross-branch technician assignment is allowed, verify that assignment does not bypass the ticket's office visibility rules.

### RT-08A — Verify concurrency controls are correctly scoped

- Two concurrent `updateTicket` status transitions serialize through the existing ticket row lock; invalid second transition returns conflict and does not create a duplicate transition event.
- Two concurrent report reviews have exactly one winner (see RT-06B).
- Concurrent report submission vs ticket closure has a serialized result and cannot commit a report after closure (see RT-06A).
- Confirm transaction rollback leaves ticket status, report status, events and attachments mutually consistent.


### RT-09A — SMS volume controls must preserve legitimate repeated ticket assignment

Operational requirement confirmed by the owner: one employee commonly assigns many tickets individually, and each assignment can trigger an SMS. This is a legitimate workflow; it is not a bulk-assignment feature. The absence of a low per-user SMS rate limit is therefore an intentional operational choice, not by itself a defect. Do not add a generic low per-user throttle that blocks normal assignment work.

Test steps:
1. As an authorized employee, assign a realistic batch of distinct synthetic tickets one by one; verify each intended notification is accepted without an arbitrary low per-user limit blocking the workflow.
2. Repeat the same assignment request/event after a simulated retry; verify the same logical event does not create duplicate paid SMS.
3. Generate concurrent assignment events and verify queue/provider throughput is controlled without losing or duplicating valid notifications.
4. Simulate an unusual aggregate volume or low provider balance; verify alerting and operator visibility. Any hard stop must follow an explicitly approved organization-level policy and must not silently discard queued notifications.
5. Verify manual portal SMS and automatic ticket notifications have distinct origin/audit labels and appropriate permissions.

Expected:
- Legitimate sequential ticket assignments continue to work at normal operational volume.
- Duplicate delivery is prevented through event-level idempotency, not by blocking repeated legitimate messages to a technician.
- Throughput management uses a durable queue and provider-aware concurrency/backoff.
- Spend/volume alerts are observable. A hard cap, if later approved, is queue-aware and has a documented exception/approval path.
- No arbitrary low per-user rate limit is introduced as the default fix.

Open implementation question: confirm typical and peak number of individual assignments per employee/time window and the SMS provider's throughput/balance constraints before choosing queue concurrency or alert thresholds.

### RT-09B — SMS side-effect and audit consistency

- Simulate gateway success followed by DB failure: endpoint must not return a misleading retry-safe failure; durable intent/provider result remains recoverable.
- Simulate gateway timeout after provider acceptance: retry with the same idempotency key must not send a second message.
- Simulate DB outage during auto-SMS logging: alert/reconciliation queue records the missing audit state; ticket event remains correlated.
- Ticket-triggered SMS includes immutable ticket reference and provider message ID in its audit record.
- Distinguish submitted/accepted/delivered/failed/unknown states; never infer delivered from HTTP success alone.
- Verify message logs are readable only by the explicit SMS audit permission and appropriate office scope (coordinate with RT-04).

### RT-10A — Permission revocation must survive restart

Fixture: existing Technician role with at least one linked user; role initially has `p_support_view` and `p_support_update`.

Test steps:
1. Use the role editor/controller to remove `p_support_update` from the Technician role.
2. Assert `role_permissions` contains no Technician grant for that permission and the role update increments `token_version` for all current holders.
3. Run `initSupportTables()` / `ensureTechnicianRole()` a second time in an isolated test database.
4. Assert the removed permission remains absent if Technician is defined as customizable; assert effective permission resolution returns false.
5. Verify no existing token can retain a stale privilege after role permission changes or restart.
6. Repeat the same analysis for `ensureCoreRoles()` and the Staff, HR, Manager and Admin seed baselines; document which seeded roles are immutable vs customizable.

Expected: startup initialization must not silently restore a permission that an administrator intentionally revoked from a customizable role. If a role is immutable/system-managed, its locked baseline must be explicit in UI and documentation.

### RT-10B — Explicit deny overrides are visible to administrators

Fixtures: user with a role grant plus explicit user deny; user with role deny plus explicit allow; user with no override; legacy user with a hardcoded default plus explicit deny.

Expected:
- Manage Permissions API returns allow/deny override state separately from role-derived grants.
- UI distinguishes effective access, inherited role grant and explicit user override.
- A deny is not rendered as an indistinguishable empty checkbox/no override.
- Admin can intentionally remove a deny or create an allow, with clear confirmation and resulting effective state.
- Backend `resolvePermission()` remains authoritative; localStorage/UI changes never grant API access.

### RT-10C — Frontend/backend truthiness parity

Test `pageAccess.canManagePermissions()` with `true`, `false`, `1`, `0`, `'1'`, `'0'`, `'true'` and `'false'` in both top-level and nested permission maps.

Expected: only values accepted by backend `isTruthyPermission()` display the privileged page; server-side `requirePermission('permissions.manage')` independently rejects all other values.

### RT-10D — Technician permission boundary and session revocation

- Technician with `support.ticket.update` but without `support.ticket.assign` can access only tickets allowed by the field-technician ownership policy.
- Granting `support.ticket.assign` triggers token-version invalidation and changes the field-technician classification; verify that the resulting broader office visibility is intentional and displayed as a privilege-boundary warning.
- Revoke `support.ticket.assign`; verify the next request cannot use stale assignment capability and the user returns to the field-technician scope.
- User-level permission grant/revoke, role permission edit, role assignment, employee role/status change, password change and logout each invalidate the intended sessions.
- Run tests with two simulated API workers: a cache eviction on worker A must not allow worker B to accept an old token after shared `token_version` changes.
- Simulate transient DB outage on both hot and fresh-auth paths; authentication must return 503 rather than trust stale cached permissions.
- For read requests, verify the documented hot-cache window; for writes, verify current effective permissions are resolved before controller execution.


### RT-10E — Core role seed must not silently undo administrator revocation

Fixtures: linked users for Staff, HR, Manager and Admin roles; each role starts with its seeded baseline. Treat each role as customizable unless the product explicitly defines it as immutable.

Test steps:
1. Through the role editor, remove one seeded permission from Staff, HR and Manager, and remove `all_access` from a role_id-linked Admin role.
2. Verify the role editor update commits the intended JSON and normalized `role_permissions` rows.
3. Restart the application or invoke the isolated `ensureCoreRoles()` initialization path.
4. Re-read role JSON, `role_permissions`, and `getEffectivePermissions()` for each holder.
5. Verify role holders' sessions are invalidated if any effective permission changes as part of the chosen policy.

Expected: for customizable roles, removed grants remain removed after restart. For immutable roles, the UI must prevent the apparent removal and clearly communicate the locked baseline; initialization must not silently restore hidden grants. Specifically, a removed Admin `all_access` must not reappear unless the role is explicitly immutable and the UI/audit trail makes that policy unmistakable.

### RT-10F — Frontend Manage Permissions visibility must match backend truthiness

Run `canManagePermissions()` with each value in top-level and nested `permissions`: `true`, `false`, `1`, `0`, `'1'`, `'0'`, `'true'`, `'false'`. Also test `system.all_access` and malformed/stale localStorage payloads.

Expected: only backend-accepted grants (`true`, `1`, `'1'`) make the page visible. UI visibility never substitutes for server-side `requirePermission('permissions.manage')`; API requests remain denied when the backend resolves false.


### RT-10G — Logout must not claim revocation when token-version update fails

1. Authenticate and retain a copy of the original JWT (synthetic test user only).
2. Force the logout token-version UPDATE to fail while allowing the route to continue.
3. Inspect the HTTP response, cookie clearing and audit result.
4. Restore DB connectivity and replay the original token against a protected API.

Expected: if logout returns success, the old token is rejected after DB recovery. If revocation could not be persisted, the response/audit must explicitly report server-side revocation failure rather than claiming full logout success. Cookie clearing alone does not satisfy server-side JWT revocation.

### RT-11A — Support upload content validation

- Upload valid JPEG, PNG, WebP and GIF samples with matching MIME: accept and verify stored/served content.
- Upload HTML, SVG, executable or arbitrary binary bytes while declaring an allowed image MIME: reject before permanent persistence.
- Upload JPEG bytes declared as PNG and vice versa: reject or safely decode/re-encode to the canonical validated format.
- Test truncated, malformed, polyglot and decompression-bomb/pixel-limit samples; reject safely without excessive CPU/memory.
- Confirm response Content-Type and extension derive from validated output, not the original client header.

### RT-11B — No orphan files after failed upload workflows

- Upload a photo to a terminal ticket: request is rejected and no permanent/staged file remains after cleanup.
- Force attachment metadata insert, event insert and transaction commit failures for general attachments and work reports: DB rows roll back and staged files are removed/reconciled.
- Simulate process termination between file staging, DB commit and file promotion; recovery job must reconcile the incomplete state without deleting valid referenced files.
- Simulate temporary DB outage during cleanup/reconciliation; do not delete files based on an unavailable/incomplete reference query.

### RT-11C — Private storage and authenticated retrieval

- Confirm /uploads/ticket_attachments/<filename> cannot serve files from server/uploads/ticket_attachments through the Express static mount.
- Authorized user with correct ticket/office scope can retrieve a referenced attachment through /api/support/tickets/:id/attachments/:file.
- Unauthenticated, wrong-office, unauthorized, unrelated-ticket and guessed-filename requests cannot retrieve it.
- Verify reverse-proxy/static aliases in deployment tests; Express source alone cannot prove external proxy behavior.

### RT-11D — Filename uniqueness and capacity

- Generate concurrent uploads and assert unique immutable filenames; force a collision and verify no existing file is overwritten.
- Fill a test filesystem/quota and verify a clear failure with no dangling DB metadata or orphaned partial file.
- Test per-user limiter plus aggregate multi-user storage pressure; confirm global monitoring/alerting and cleanup behavior.
- Verify retention policy never deletes files still referenced by live ticket/report records.


### RT-11E — Support attachment files must be included in backup and restore

1. Create synthetic Support Ticket attachment records and corresponding files under server/uploads/ticket_attachments.
2. Run the checked-in office_files_backup.sh in an isolated test APP_ROOT with test credentials/remote stub; do not contact production storage.
3. Inspect the resulting tar archive and assert that every expected ticket attachment path is present.
4. Restore the archive into a clean isolated directory and verify the expected file bytes/checksum.
5. Restore the matching database fixture and verify authenticated attachment retrieval succeeds.
6. Remove or rename the expected attachment directory in a controlled fixture and verify the backup job fails or emits a clear high-severity warning; it must not silently claim a complete backup.

Expected: support attachment bytes and metadata are recoverable together. The backup manifest or validation step must detect missing attachment files; PostgreSQL metadata alone is insufficient.


## RT-12 — Lifecycle and history regression tests

### RT-12A — Resolution note must not leak across reopen cycles

1. Create a synthetic ticket and transition it to resolved with resolution note “Cycle 1 fix”.
2. Reopen it through the ordinary PATCH endpoint without supplying a resolution note.
3. Assert `resolved_at` and `closed_at` are NULL and verify the active `resolution_note` follows the approved policy (recommended: NULL).
4. Resolve it again without a note; assert the previous cycle's note is not presented as the new resolution.
5. Verify the prior resolution remains available in the immutable event/history record if retention policy requires it.
6. Repeat for closed → reopened, resolved → reopened, and admin revert. Assert all reopen paths use consistent semantics.

Expected: no previous-cycle resolution text is silently represented as the current resolution. Timestamp and resolution-note lifecycle semantics remain consistent.

### RT-12B — Reopen counter definition

Test transitions:
- resolved → reopened;
- closed → reopened;
- cancelled → reopened;
- reopened → reopened (no-op);
- cancelled → reopened after a competing active ticket is created for the same customer.

Expected: `reopen_count` follows the explicitly documented definition. If it counts every transition into reopened, cancellation reversal increments exactly once; a rejected duplicate-active-ticket reopen does not increment it. Repeated same-status requests do not increment it.

### RT-12C — Cancellation preserves ticket history

1. Seed a ticket with event history, public/internal comments, verification data, work reports and attachment metadata.
2. Call DELETE /tickets/:id with a valid cancellation reason.
3. Assert the ticket row remains and status becomes cancelled.
4. Assert cancellation reason is recorded in the status event metadata and all prior related rows remain.
5. Assert repeated cancellation returns conflict and does not create another cancellation event.
6. Assert resolved/closed tickets cannot be cancelled without first following the approved reopen policy.

Expected: API DELETE remains a soft cancellation; no relational history or file metadata is removed.

### RT-12D — Hard-delete/purge safeguards and filesystem reconciliation

1. In an isolated database, inspect all support-ticket child foreign keys and confirm the expected ON DELETE behavior.
2. Verify ordinary application/operator DB roles cannot hard-delete support_tickets (or document the approved privileged exception).
3. If a purge workflow exists, require explicit authorization, reason, audit record and a dry-run count of tickets, child rows and physical files.
4. Simulate relational cascade in an isolated fixture and verify attachment bytes are not assumed to be deleted automatically.
5. Verify the approved purge process removes or securely retains physical files according to policy and leaves a tamper-evident audit record.
6. Test backup/restore before and after a purge.

Expected: no routine path can silently destroy support history; any approved purge coordinates DB rows, filesystem bytes, backups and audit evidence.


## RT-13 — Customer identity and snapshot consistency tests

### RT-13A — Historical snapshot versus current customer projection

1. Create a synthetic customer with known PPPoE username, package, phone, address, router and VLAN fields.
2. Create a ticket and record the exact `customer_snapshot`.
3. Update the customer master through a simulated MikroTik sync and separately test a manual phone/address override.
4. Fetch ticket detail, ticket list, customer history and notification payload inputs.
5. Assert every field follows the declared contract: immutable ticket evidence remains creation-time data; current operational values appear only under explicitly named current-customer fields.
6. Verify current online/IP/session state can refresh without rewriting historical customer identity/contact evidence.
7. Verify no API response silently substitutes a current phone/address for a field documented as historical.

Expected: consumers can distinguish customer-at-creation data from current customer state. Notifications use the explicitly chosen source and do not silently diverge from the documented policy.

### RT-13B — Customer update racing with ticket creation

1. Use two DB sessions and a synthetic customer row.
2. Arrange ticket creation to pause before acquiring the customer row lock.
3. In the second session, update the customer contact/package/network fields and commit.
4. Allow ticket creation to acquire the lock and continue.
5. Assert the ticket snapshot, generated subject and contact/notification inputs all come from the row version read after lock acquisition.
6. Repeat with sync upsert and manual contact update; assert duplicate-active-ticket protection still serializes concurrent ticket creation.

Expected: no ticket is committed using a stale pre-lock customer object. Snapshot and duplicate-ticket guard are consistent within one transaction.

### RT-13C — Customer deletion and referential integrity

1. Create a customer referenced by one or more support tickets.
2. Attempt a direct customer-row delete in an isolated database using the normal application DB role.
3. Assert PostgreSQL rejects deletion while ticket references exist.
4. Verify no ticket customer_id is silently nulled and no ticket history is cascaded.
5. If an approved archival/merge workflow exists, test it separately with explicit audit and preserved historical identity.

Expected: customer master deletion cannot silently sever existing ticket references. Any future merge/archive workflow preserves historical evidence and records the operation.


## RT-14 — Employee lifecycle and 3CX cross-module regression tests

### RT-14A — Employee transfer with open ticket workload

1. Create a synthetic active technician in Branch A with one open primary assignment and one open additional-team assignment.
2. Transfer the technician to Branch B through the employee update flow.
3. Assert the system produces an impact preview and requires a disposition according to policy.
4. Verify the technician cannot silently lose access to the old-branch tickets while the old branch still believes the technician owns them.
5. Test each supported disposition: authorized cross-branch continuation, reassignment to another active eligible technician, and unassignment to office queue.
6. Verify ticket office snapshot remains unchanged and assignment history records the transfer disposition.
7. Repeat with a technician assigned to multiple branches and with a Head Office actor.

Expected: transfer cannot leave open work silently stranded or misrepresented in the old branch.

### RT-14B — Employee deactivation with open ticket workload

1. Create an active technician with open primary and additional assignments.
2. Attempt deactivation.
3. Assert the workflow surfaces affected tickets and applies the approved disposition before/with the status change.
4. Assert token_version increments and the old session is rejected.
5. Assert inactive users cannot be selected for new assignments.
6. Verify all affected tickets remain visible to the responsible office and retain historical assignment events.

Expected: session revocation and ticket workload disposition both succeed; neither is silently skipped.

### RT-14C — 3CX CDR candidate ambiguity

1. Create two handoff events for the same normalized phone and extension with timestamps inside the ±2-minute window.
2. Ingest a CDR record whose start time is plausible for both events.
3. Assert the system marks the association ambiguous/unmatched (or uses a verified unique correlation token) rather than choosing an arbitrary event.
4. Ingest the same CDR twice and assert one CDR row exists for the unique call_id/history_id pair.
5. Ingest a second distinct call and assert it cannot overwrite the first event's CDR identity.
6. Test delayed/out-of-order records, missing extension, phone normalization variants and Asia/Dhaka timezone parsing.

Expected: raw CDR ingestion remains idempotent, and uncertain ticket association is never silently presented as verified.

### RT-14D — Actor identity retention after employee lifecycle changes

1. Create ticket events, work reports, verification attempts and 3CX linkage with a synthetic employee actor.
2. Deactivate and transfer the employee; assert historical actor snapshots remain stable.
3. In an isolated database only, simulate an approved hard deletion of the user row and inspect every actor FK's ON DELETE behavior.
4. Verify business records remain, actor IDs become NULL only where the FK policy specifies, and snapshot-backed caller attribution remains available.
5. Ensure reports never fabricate a current employee name for an event whose actor FK is NULL.

Expected: employee lifecycle changes do not rewrite historical actor identity; hard-delete behavior is explicit and testable.


## RT-15 — Performance and scalability regression / benchmark plan

These are benchmark and plan-verification tasks, not claims that a production performance incident has occurred.

### RT-15A — Ticket list/search plans

1. Seed anonymized synthetic datasets at 10k, 100k and 1M tickets plus realistic customer/user/category cardinalities.
2. Capture `EXPLAIN (ANALYZE, BUFFERS)` for default queue, office queue, assigned technician queue, status filter, phone search, PPPoE search, ticket-number search and broad multi-field search.
3. Compare count-query time separately from page-query time.
4. Verify sort and filter selectivity, rows removed by filter, shared/local buffer hits/reads, heap fetches and sort spills.
5. Evaluate trigram/expression indexes in an isolated branch/database; compare write amplification, index size and query plans.
6. Verify search results and escaping semantics are unchanged after any optimization.

Expected: common exact/prefix lookups use selective plans; broad search has measured and documented cost; no index is added without evidence.

### RT-15B — Dashboard aggregation

1. Benchmark dashboard at 10k/100k/1M tickets across head office, small branch and field-technician scopes.
2. Capture plans for status counts, overdue, average response and old-solved counts.
3. Compare current date expression with any proposed generated-column/expression/partial-index design.
4. Measure concurrent dashboard requests and database connection-pool wait time.
5. Verify all counts match a direct reference query after each optimization.

Expected: dashboard latency and DB work stay within agreed SLO under expected concurrency, without incorrect office scoping or stale metrics beyond an explicit freshness window.

### RT-15C — Technician register and verification analytics

1. Seed tickets with 0, 1 and 10 additional technicians, plus realistic verification attempts and revisions per ticket.
2. Benchmark each technician-register query (count, summary, group, rows) separately and as one concurrent request.
3. Benchmark verification queue and report with first-page, deep-page, broad-date and narrow-office filters.
4. Measure LATERAL loop counts, buffer reads, temporary files/sort spills and connection pool pressure.
5. If normalized assignment or denormalized verification counters are introduced, compare result parity against the existing query over randomized data and after transaction rollback.

Expected: report/queue costs are bounded and understood; denormalized data, if used, has a tested reconciliation path.

### RT-15D — Live-status cache memory lifecycle

1. Request live status for many distinct synthetic customer IDs, then advance/expire TTL under a controllable clock.
2. Assert expired entries are removed without requiring the same customer to be requested again.
3. Generate many one-time user IDs and assert throttle-map cardinality returns to a bounded level.
4. Verify cache hit, in-flight coalescing, per-user throttle and error fallback semantics remain unchanged.
5. Run a long-lived process soak test and record heap usage, cache entries, evictions and event-loop delay.

Expected: cache and throttle maps remain bounded under high-cardinality traffic.

### RT-15E — MikroTik sync concurrency and transaction duration

1. Simulate multiple routers with controllable response latency and record maximum simultaneous router syncs.
2. Trigger two all-router syncs and an all-router plus per-router sync targeting the same router.
3. Assert a router cannot run overlapping syncs; other routers continue within the configured concurrency cap.
4. Simulate large router datasets and DB failures in early/middle/final batches; verify rollback, run status and retry behavior.
5. Measure transaction duration, lock waits, WAL volume, DB pool occupancy, rows/sec and remote API request count.
6. Confirm a rejected overlapping run is visible to the operator and does not falsely mark the router as completed.

Expected: sync concurrency is bounded, duplicate same-router work is prevented, and partial/failure state remains truthful.

### RT-15F — Pagination benchmark

1. Benchmark page 1, page 100 and a deep page on a large chronological ticket dataset.
2. Compare current offset pagination with a keyset cursor using `(created_at, id)`.
3. Insert new tickets between page requests and verify stable no-duplicate/no-missing traversal under documented consistency semantics.
4. Test filters and office scopes with the cursor predicate.

Expected: deep history navigation does not require discarding a large prefix of rows; API clients retain deterministic ordering.


## RT-16 — Failure, restart and recovery regression plan

These tests must run against isolated test services/accounts and synthetic data. Never inject failures into the production SMS gateway, WhatsApp session, PostgreSQL database or live MikroTik routers.

### RT-16A — PostgreSQL outage, timeout and ambiguous commit

1. Run ticket create/update with PostgreSQL unavailable before connection acquisition; verify bounded failure and no partial ticket/event rows.
2. Drop DB connectivity after BEGIN but before COMMIT; verify transaction rollback and connection release.
3. Simulate successful COMMIT followed by a dropped HTTP response; retry the same idempotency key and assert the original ticket/result is returned exactly once.
4. Simulate pool saturation and a 30-second DB outage; record pool wait, connection timeout, query timeout, request duration, 5xx response and recovery behaviour.
5. Verify liveness and readiness are distinct: liveness may remain healthy while readiness reports DB/required queue-schema unavailable.
6. Fail WhatsApp queue table initialization, then attempt ticket creation with WhatsApp notification requested; assert the ticket result is preserved and notification failure is visible/recoverable rather than silently disappearing.

Expected: core transactions remain atomic; ambiguous committed requests are safely replayable; unavailable durable notification infrastructure is observable.

### RT-16B — SMS provider ambiguity and outbox recovery

1. Simulate provider rejection before acceptance; verify a definite failed delivery record.
2. Simulate provider acceptance followed by dropped response/15-second timeout; verify delivery becomes unknown, not automatically failed.
3. Retry an unknown delivery and assert the same stable event/idempotency identity is reused; no fresh random provider identity is silently substituted.
4. Simulate provider acceptance followed by DB log-write failure; verify the durable outbox still contains the event and reconciliation can discover/update its provider state.
5. Restart the API process after ticket commit but before notification dispatch; verify the pending outbox event is delivered after restart.
6. Restart after provider acceptance but before local acknowledgement; verify the dispatcher reconciles rather than blindly sending again.
7. Test a sequence of many legitimate individual ticket assignments by one employee; assert all notifications remain processable without a low per-user limiter.
8. Verify global spend/balance alerts, throughput/backoff and any approved cap do not silently discard queued valid assignments.

Expected: every committed notification event is durable, duplicate risk is explicit and auditable, and legitimate sequential assignment remains supported.

### RT-16C — WhatsApp worker crash/reclaim boundary

1. Enqueue a support send_text job and restart the worker before it is claimed; assert the pending DB row is processed after restart.
2. Kill the worker before WhatsApp send; assert the stale job is reclaimed and delivered once.
3. Simulate WhatsApp accepting the message, then kill the worker before /complete; assert the system records an ambiguous/at-least-once outcome and exposes duplicate risk.
4. Make the completion endpoint unavailable after a successful send; verify the same recovery behaviour.
5. Force an ordinary transient send exception; verify failure status, operator retry and retry policy are consistent.
6. Crash/reclaim the same job repeatedly; assert the maximum attempt policy applies to stale reclaim and the job eventually reaches a dead-letter state.
7. Run support and leave jobs concurrently with a deliberately slow leave send; assert the support lane remains responsive.
8. Expire an old worker lease, claim the job with a new worker and then send a late completion from the old worker; assert the stale owner cannot complete the new lease.

Expected: durable jobs survive restart; delivery guarantee is documented; stale workers and repeated crashes cannot bypass retry limits.

### RT-16D — MikroTik sync upstream partial failure and crash consistency

1. For REST protocol, return valid PPP secrets plus a non-OK active-session response; assert the sync does not set every customer offline.
2. Repeat with timeout, malformed JSON and empty-but-valid active-session list; distinguish unknown from confirmed offline.
3. Verify API and REST protocol failure semantics are equivalent for required online-state data.
4. Kill sync before opening the customer transaction; assert no customer changes and run status is reconciled as interrupted.
5. Kill during early, middle and final 50-row batch; assert the router's customer transaction rolls back completely.
6. Kill immediately after customer transaction COMMIT but before run completion update; assert run status is reconciled without falsely claiming no data was applied.
7. Simulate a successful sync of one router and failure of another; assert per-router status/counts and API partial-success response are truthful.
8. Test implausible all-offline transitions and require degraded/second-read handling.

Expected: upstream uncertainty never becomes false offline data; each router's customer writes are atomic; sync-run status accurately reflects uncertain crash outcomes.

### RT-16E — Ticket-create idempotency and side-effect replay

1. Submit two concurrent create requests with the same idempotency key and payload; assert one ticket and the same result returned to both.
2. Reuse the same key with a different payload; assert conflict and no second write.
3. Commit a ticket, drop the response, then retry; assert the original ticket is returned rather than an unresolved-ticket conflict.
4. Submit different keys concurrently for the same customer; preserve the existing customer-row lock and one-unresolved-ticket rule.
5. Restart after ticket commit and verify SMS/WhatsApp outbox events remain pending and deliverable.
6. Verify notification replay does not create a second logical event or duplicate audit record.

Expected: request retries are safe without weakening the existing duplicate-open-ticket protection.


## RT-17 — Security boundary and privilege-escalation regression plan

All tests must use isolated test accounts, synthetic roles, disposable worker keys and a non-production WhatsApp queue. Never test privilege escalation against live staff accounts or real notification sessions.

### RT-17A — Role administration cannot self-grant global bypass

1. Create a synthetic actor with `permissions.manage` but without `system.all_access`; attempt to create a role containing `all_access` and `system.all_access`. Expect 403 and no role/permission rows.
2. As the same actor, attempt to update an existing all-access role to add/remove grants or rename it. Expect 403 and no mutation.
3. Attempt to assign an all-access role to a synthetic target user. Expect 403 and no role/token-version change.
4. Attempt to assign an ordinary role to a target whose current role grants all-access. Expect 403 unless actor has all-access.
5. Attempt direct `POST /permissions/update` with global-bypass keys for another user. Expect 403 and no override/grant row.
6. Repeat all operations as an all-access actor; verify the intended operation succeeds, increments affected token versions and writes an audit event.
7. Re-login / refresh the synthetic target and verify the effective permission set reflects committed state only.
8. Verify unknown permission keys and legacy/canonical aliases cannot silently create a global bypass or leave JSONB and normalized `role_permissions` inconsistent.

Expected: only an existing all-access principal can create, modify, assign or grant global bypass; UI and API enforce identical rules.

### RT-17B — Worker credential and queue isolation

1. Call each worker endpoint with no key and a wrong key; expect 401 (or 503 only when server key is intentionally unset) and no DB state change.
2. Configure a support-scoped key and request `queue=leave`; expect denial. Repeat in reverse.
3. Verify each key can only claim its authorized queue and only permitted job types.
4. Claim a job as worker A, reclaim/reissue its lease to worker B, then attempt complete/fail with worker A's old lease. Expect conflict and no state change.
5. Attempt complete/fail with a valid key but a job ID never claimed by that worker. Expect denial.
6. Replay a completion/failure request after the job is terminal; verify idempotent safe response without mutating a newer lease.
7. Rotate the key; old key must stop working after the documented overlap window, new key must work.
8. Verify network restrictions and rate limits at the deployed reverse proxy/host layer, not only in unit tests.

Expected: possession of one worker credential does not grant cross-queue or cross-worker control; stale claims cannot mutate current jobs.

### RT-17C — Session and permission revocation parity

1. Change a role grant and verify old JWT is rejected on both API instances.
2. Revoke a direct permission override and verify old JWT is rejected.
3. Demote/deactivate a user and verify all API instances reject the prior token.
4. Simulate DB unavailability during auth; verify read/write requests fail closed rather than trusting worker-local permission cache.
5. Verify custom role named `Super Admin` with `role_id` does not receive name-based bypass.
6. Verify only the existing `SN-01` identity receives Master Admin bypass and no create/update API can assign that employee ID to a second user.

Expected: revocation is consistent across instances and legacy compatibility does not reintroduce privilege escalation.


## RT-18 — Whole-application API authorization regression tests (in progress)

### RT-18A — Attendance reporting and raw-log authorization
1. Create test users: ordinary employee, branch attendance viewer, attendance manager, designated leave approver, biometric administrator, and all-access administrator.
2. Call `GET /api/attendance/daily-summary`, `GET /api/attendance/monthly-matrix`, and `GET /api/attendance/raw-logs` as ordinary employee; expect 403 and no sensitive payload.
3. Verify permitted attendance viewer can read only the allowed office/branch scope; test omitted, valid, and foreign `workLocation` filters to ensure a query parameter cannot widen scope.
4. Verify raw logs mask biometric PIN and omit fields not required by the caller's capability.
5. Verify the designated approver does not implicitly gain raw-log or device-administration access.

Expected: authentication alone never grants organization-wide attendance or biometric log access.

### RT-18B — Attendance mutation and biometric device command authorization
1. Call `POST /api/attendance/adjust` as ordinary employee with another employee's `userId`; expect 403 and unchanged attendance.
2. Verify attendance adjuster can update only authorized employees/offices and that reason, actor, before/after values, and audit event are persisted.
3. Call `POST /api/attendance/remote-unlock` and `POST /api/attendance/device-command` as ordinary employee; expect 403 and no queued command.
4. Verify only dedicated biometric operators can issue allowed commands to allowlisted devices; test unknown serials, malformed command types, and cross-office device targets.
5. Verify device create/update/delete endpoints reject ordinary attendance viewers and branch users without device-management capability.
6. Verify command requests are audited and replay/duplicate requests cannot unintentionally queue repeated physical commands.

Expected: no ordinary authenticated account can alter attendance or operate biometric access hardware.

### RT-18C — False-positive guard for unused billing router
1. Verify `server/routes/index.js` mounts `channelPartnerRoutes.js` and does not mount `channelPartnerBillingRoutes.js`.
2. Verify active channel-partner routes use imported `checkPermission` middleware.
3. Add a static route-registration test so future mounting of the legacy no-op router fails CI or requires replacing its local middleware.

Expected: the no-op middleware is tracked as dead-code risk, not reported as a current API bypass.

### RT-18D — Remaining route-family authorization matrix
For employee, leave, asset, procurement, partner portal, finance, and approval routes:
1. Enumerate each method/path and its auth middleware.
2. Trace controller/service checks for role capability, record ownership, approver relationship, and office/partner scope.
3. Test ordinary user, same-office user, foreign-office user, designated approver, partner A, partner B, and all-access actor against read and mutation operations.
4. For every object ID in path/body/query, attempt cross-user/cross-office/cross-partner substitution.
5. Verify denied requests perform no DB mutation, file write, notification, financial ledger change, or external side effect.

Expected: every endpoint has explicit server-side authorization and object-level scope; frontend-only hiding is never accepted as enforcement.


### RT-18E — Sampled employee, leave, asset, procurement and partner scope
1. Employee: verify self-read works; reading another employee without `users.edit.any` is 403; non-manager profile reads cannot retrieve NID/address; history requires the documented capability.
2. Employee update: attempt self role/status/employee_id changes, other-user work-location changes without `users.manage`, and all-access role assignment without `system.all_access`; expect denial and no file/DB side effect.
3. Leave: test designated primary vs final approver, unrelated approver, self-approval, own end-date shortening, another employee's unapproved leave, and grouped leave rows; verify no cross-user mutation.
4. Assets: verify `assets.view` cannot mutate and `assets.manage` is required for writes. Once business policy is decided, test branch user against foreign-office list/detail/history/update/move/delete and stock operations.
5. Procurement: test missing `procurement.manage`, invalid status, forbidden state transition, terminal status mutation, and concurrent status updates.
6. Partner portal: partner A must not read partner B invoice/payment/commission/request IDs; test token_version invalidation and inactive partner rejection.
7. Channel partner office-side routes: test a user with financial permission against a reseller ID outside their assigned scope if reseller-scoped policy applies; verify permission checks occur before any external import/sync or financial mutation.

Expected: object-level scope follows an explicit business policy and cannot be widened by replacing IDs in path/query/body.


### RT-18F — Channel Partner reseller ownership and authorization-order tests

1. As an authenticated user without financial permissions, request existing, missing, foreign-reseller and locked `advanceId` values through apply/dispute/reverse routes. Expect permission denial before any object-existence/lock response; no record details or state changes.
2. Repeat for legacy reconciliation status/approval routes and new reconciliation approve/reject routes. Permission must run before existence/status checks; authorized actors must still receive correct scoped 404/409/403 behavior.
3. Repeat for commission-month lock middleware with valid, missing and foreign `commission_log_id`; unauthorized callers must not learn whether a commission log exists or its reconciliation state.
4. Verify all financial mutations retain in-transaction reseller ownership checks after middleware order is changed. A route-level permission pass must not allow a foreign reseller's child ID to be mutated.
5. For `writeChannelPayments`, test one foreign user ID in a single payment and mixed valid/foreign IDs in a bulk batch; expect complete rollback and zero inserts. Test same user ID with payment row belonging to another reseller; expect rejection.
6. For product usage, test foreign `userId` on get/save/import, foreign product IDs, mixed valid/foreign import rows and concurrent reassignment/deactivation. Expect no cross-reseller usage exposure or mutation.
7. For commission payment, test a commission log ID belonging to another reseller; expect denial and no payment row. Test duplicate/replayed identical commission-payment request separately for idempotency (accounting integrity, not IDOR).
8. Test reconciliation detail, approval, rejection and report download with a reconciliation ID from another reseller; expect no data disclosure or state change.
9. Resolve the business policy for reseller access: global finance operator, branch-scoped operator, or assigned-reseller operator. Build a matrix and test every read, export, import and mutation route against in-scope and out-of-scope reseller IDs.
10. Confirm whether global `channel_products` catalogue writes should be restricted to a dedicated catalogue-management capability; test that a user who can manage one reseller cannot unintentionally alter shared prices if policy disallows it.

Expected: unauthorized callers are rejected before metadata probes; all object ownership checks remain enforced at the transaction boundary; global-vs-scoped finance access is explicit and consistently tested.


### RT-18G — Finance log and invoice distribution authorization tests

1. Create a user with only `reseller.list` (canonical and legacy `p_reseller_list`) and no `billing.logs.view`, `audit.system_logs.view`, or invoice permissions. Call `GET /billing-logs` with no reseller filter, with a valid reseller filter, and with a foreign reseller filter. Expect 403 and zero financial rows in every case.
2. Repeat for `GET /financial-audit-logs`; verify reseller-list permission alone cannot retrieve actor names, request payloads, IP addresses, financial amounts or route metadata.
3. Verify `billing.logs.view` grants only the intended billing-log view. Verify `audit.system_logs.view` grants financial audit log access only if policy explicitly allows it. Add separate permission tests for both endpoints.
4. Test a user with `billing.invoice.view` only against `GET /invoice/by-bill/:billId` and `POST /invoice/by-bill/:billId/send-email`. Reading may be allowed by policy; sending must be denied unless the user also has the dedicated invoice-email permission.
5. Test `billing.invoice.static_view` only: static invoice read may be allowed; email distribution must be denied absent the separate email capability.
6. Test invoice email with own/approved billing contact, arbitrary external email, malformed address, multiple recipients, and snapshot attachment. Enforce the approved-recipient policy; all denied attempts must produce no SMTP send.
7. Verify invoice email audit records capture actor, bill ID, reseller ID, recipient and attachment presence without logging full sensitive invoice content or credentials.
8. Review and test `sendInvoiceEmailByReseller()` with the same permission/recipient rules; route parity is required.
9. If invoice/report permissions are intended to be branch- or portfolio-scoped, test a user with permission against own and foreign reseller IDs for invoice-by-bill, invoice-by-reseller, partner detail/lifetime reports, and all export/email routes.

Expected: directory-only permission reveals no financial transaction/audit rows; invoice-view capability cannot distribute invoices externally; every export/email path applies an explicit data-scope and recipient policy before side effects.


### RT-18H — Partner trend filter and static invoice projection tests

1. Seed two partner types with distinct monthly bills, adjustments, payments, discounts, product charges and bill counts. Call `GET /partner-report/trends?partner_type=<type-A>`; assert headline projected/paid/discount/due/prev_due/product_charges/bill_count equal only type-A rows, or assert the API explicitly labels headline values organization-wide if that is the chosen policy.
2. Repeat for type-B and `partner_type=all`; verify each category's results do not silently contain the other category's totals.
3. Verify `bandwidth_by_type`, `partner_type_breakdown`, and headline totals use a documented consistent inclusion policy, including inactive resellers and historical bills.
4. Verify SQL parameterization for partner type and normalized legacy/null partner types; invalid types must not broaden results unexpectedly.
5. Test `GET /invoice/by-bill/:billId` with a user holding only `billing.invoice.static_view`; assert the response contains only the approved static invoice projection. Payment logs, internal correction metadata and audit actor details must be absent unless policy explicitly authorizes them.
6. Test the same endpoint with `billing.invoice.view`; assert the richer projection is available only if intended by policy. Verify foreign reseller bill IDs against any branch/portfolio scope model.

Expected: category-filtered trend figures reconcile with category-filtered source records, and static invoice access reveals no fields outside the approved invoice projection.


### RT-18I — Employee directory and HR letter authorization tests

1. Authenticate as a normal employee with no `users.manage`, `users.edit.any` or `employees.create_edit` permission. Call both legacy `GET /api/employees` and paginated `GET /api/employees?page=1&limit=50`; verify no row includes `biometric_pin`, password/hash, NID scan filename or any other field outside the approved directory projection.
2. Verify normal directory access follows an explicit directory-view policy; if employee directory is intended for all authenticated staff, verify only approved fields (e.g. display name/designation/department/profile photo) are returned. If not, assert 403 without a directory permission.
3. Verify manager/HR endpoints that genuinely require biometric device enrollment data use a dedicated permission, return only the necessary record, and audit access. Confirm biometric_pin semantics with the device integration before deciding whether it must be treated as a secret.
4. Test `GET /api/employees/:id`: ordinary user can read self only; another employee returns 403; `users.edit.any` and `users.manage` positive cases follow documented field projections. Verify biometric_pin is excluded unless a dedicated authorized flow explicitly requires it.
5. Test NID static file path: unauthenticated denied; authenticated non-owner denied; owner allowed; `users.manage` allowed; revoked token denied across workers; DB outage fails closed; no-store header preserved. Verify malformed/encoded paths cannot bypass the `nid-` gate.
6. For `/api/salary-increments`, test a user with only `appointment_letters.generate`: determine expected list/get/update/delete scope from policy. If permission is generation-only, assert list/get/mutation denied or scoped to own records; if HR-wide management is intended, require a separate documented HR role and verify access is limited to that role.
7. Test salary increment IDOR: creator A and creator B records; user A must not read/update/delete B's record unless holding explicit HR-wide manage permission. Verify list endpoint does not return all creators' `form_data` to a generation-only user.

Expected: no general employee-directory response contains biometric PINs, NID scans remain owner/manager protected, and HR letter permissions match the intended generate/view/manage separation.


### RT-18J — HR document family authorization matrix tests

1. Build a route matrix for appointment, experience, no-dues, NOC, promotion, punishment, salary increment and termination documents. For each, test unauthenticated, authenticated without generation permission, creator, another HR generator, and explicit HR-wide manager.
2. For each family, test list, full get-by-ID, update and delete separately; do not infer read/update/delete rights from create permission.
3. For families intended HR-wide, assert only approved HR-wide roles can read or mutate other creators' records and every mutation records actor + before/after diff.
4. For families intended creator/employee/branch scoped, create records by two users and assert cross-owner/cross-branch get/update/delete are denied in SQL, not only hidden in frontend.
5. Verify termination-letter created_by scope remains enforced for list/get/update/delete; verify a separate authorized HR override if business policy requires one.
6. Verify appointment-letter getMyLetters naming and UI labels match actual all-HR listing behavior; avoid exposing full form_data in list responses.
7. Leave approval positive controls: owner can retrieve own approved letter; other employee denied without leave.approvals.view; authorized approver/admin can view; public token must match exact approval ID/purpose and expire.

Expected: every HR document family has an explicit, tested create/read/update/delete and ownership policy; no accidental cross-record access is inherited from a create-only permission.


### RT-18K — Biometric device authentication and command integrity tests

1. Send each ADMS route with no credential, unknown SN, malformed credential, expired timestamp, duplicate nonce and invalid signature; all must be rejected before DB/device side effects.
2. Enroll device A and device B with different secrets. Verify A cannot spoof B's serial, heartbeat, upload punches, poll B's commands, or acknowledge B's commands.
3. Verify a valid registered device can heartbeat and poll only its own pending commands; unknown/deactivated devices cannot create rows or poll queues.
4. Attempt forged ATTLOG for an employee using biometric_pin and employee_id; without valid device authentication no attendance_logs row or attendance recalculation may occur. With valid device auth, validate PIN mapping, timestamp bounds, replay/duplicate handling and allowed verify modes.
5. Attempt unauthenticated OPERLOG/USER payload with arbitrary PIN, name and card; assert no SET_USER commands are queued. Valid device payload must be validated against authorized device sync policy before broadcast.
6. Submit command ID belonging to another device with wrong SN or token; assert status cannot change. Test replayed acknowledgements and command IDs from stale sessions.
7. Test network perimeter separately: only approved VPN/private IP ranges can reach listener; forwarded-IP headers cannot be trusted from arbitrary clients; proxy must strip/overwrite X-Forwarded-For.
8. Verify logs do not persist raw attendance/user payloads or sensitive PIN/card values; confirm log permissions, retention and access control.

Expected: no biometric data ingestion, device registration, command poll, command acknowledgement or cross-device user-sync action succeeds without cryptographically verified per-device identity and scope.


### RT-18L — Reports, audit logs and approval scope tests

1. Verify unauthenticated requests to leave-summary, audit-logs and system-logs return 401; authenticated users without their respective permissions return 403.
2. Verify reports.view users see only the intended organization/branch/employee scope. If organization-wide, document that as explicit policy; if branch-scoped, assert cross-branch employee records never appear even when employee_id/date filters are manipulated.
3. Verify audit.system_logs.view is granted only to approved audit/security roles. Confirm request_body, response_body, IP address, user agent and error details are redacted or role-gated according to policy.
4. Verify system logs require both the route permission and the intended Super Admin predicate; custom role labels alone must not grant access. Test all_access and legacy admin cases separately.
5. Verify app_errors stack traces are not returned to roles that should see only summarized operational errors.
6. Approval letter: owner can read own approved request; other employee gets 403 without leave.approvals.view; approved approver/admin gets access; pending/rejected request returns no public letter; public JWT must be unexpired and bound to exact request ID and purpose.

Expected: reporting/log visibility matches a documented global-vs-branch policy, raw audit payloads are tightly restricted, and approval letter access remains owner/permission/token scoped.


**RT-18.7 test addendum:** include GET /api/profile/:id for a normal employee with each of employees.view, p_employees, users.edit.any and users.manage separately. Assert biometric_pin is absent from all general profile responses, including own profile, unless a separate device-enrollment workflow explicitly requires it. Verify non-owner profile access still follows the intended permission matrix and NID/address masking remains intact.

### RT-18M — Asset office-scope and employee-history authorization tests

1. Create assets in Head Office, Branch A and Branch B. A branch-scoped assets.view user must only list their allowed office assets even when office_id is omitted, set to another branch, duplicated or malformed.
2. Verify summary/reports do not leak global counts, vendor spend, purchase totals, stock shortages, warranties or open issues to branch-scoped users. Central asset administrator may view all offices.
3. Verify movements, warranties, issues, repairs, replacements, components, stock items/movements and history are scoped by the asset/item's office, not merely filtered in the UI.
4. Attempt direct ID access/update/delete/component replace/issue status change on an asset in another office; expect 403/404 with no side effects.
5. Attempt to move a branch asset to an unauthorized destination office and to move an asset from an unauthorized source office; both must be denied. Validate source and destination inside the same transaction.
6. Verify assets.manage branch user cannot create/update an asset in an arbitrary office by posting another office_id. Central permission positive control may operate across offices.
7. Employee history: self can view own history; unrelated employee denied; users.manage/users.edit.any/employees.create_edit positive cases follow intended policy. Verify audit request_body fields are redacted if they can contain credentials or sensitive personal data.
8. Confirm no route relies on optional office_id or frontend filtering as the sole access control.

Expected: branch asset access is server-enforced across all read/report/mutation paths, central admin remains intentionally global, and employee history access remains controller-authorized.


### RT-18N — Free-ID inventory and partner onboarding scope tests

1. Call GET /api/internet-registration/free-ids as a normal authenticated employee with no provisioning permission; expect 403 or a count-only response with no raw user_id_ip values.
2. Verify authorized central provisioning staff can list all branches; branch provisioning staff see only their allowed branch IDs. Manipulating branch_code/query params must not broaden scope.
3. Verify GET /api/internet-registration and POST /api/internet-registration preserve intended own-registration behavior; support.router.manage may view all only if explicitly authorized.
4. Verify /branches and /packages expose only approved non-sensitive reference data.
5. Partner onboarding: create records from two submitters and multiple branches. For each permission alias in the route OR-list, verify its intended scope separately; a create/review/employee/letter permission must not silently grant view-all unless policy says so.
6. Verify list without filters returns only the caller's allowed set; optional reseller_id, partner_type, mine=false, status, offset and limit cannot bypass scope.
7. Verify GET /:id denies a foreign/unassigned onboarding record even if the caller can see their own or create a request. Reviewer/approver positive cases must be explicitly scoped.
8. Verify list response excludes full form_data, NID, bank/payment details, agreement-sensitive fields and approval metadata unless the caller has a dedicated capability. Detail response uses a documented role projection.

Expected: raw branch free-ID inventory is restricted to provisioning roles, and onboarding read access is based on server-derived ownership/reviewer/branch/global policy rather than broad permission aliases or client filters.


**RT-18J further test addendum:** include `/api/device-handovers` in the same create/list/get/update/delete permission and cross-creator test matrix. Verify whether `appointment_letters.generate` is intentionally HR-wide; if not, split view/manage scopes and enforce creator/branch/employee ownership on every ID query.

**RT-18J further test addendum — employee awards:** include employee-of-the-year full CRUD and employee-of-the-month list/save/delete in the HR permission matrix. Verify each permission alias independently; only approved HR/award administrators should list or mutate historical award records. Verify `/latest` exposes only the intended announcement fields and no hidden HR data.

### RT-18O — Procurement separation-of-duties and onboarding approval-state tests

1. Onboarding status transition matrix: create draft/submitted/verified/rejected/approved records and attempt every transition directly through PATCH /:id/status. Reject skipped mandatory stages, invalid regressions and direct approval from draft/submitted unless policy explicitly allows them.
2. Approval prerequisites: approval must fail until each required independent stage (onboarding officer, finance, technical/NOC, management) is approved by an eligible reviewer. Submitter must not approve own record or stage.
3. Verify approval rows are authoritative: caller-supplied approver names/dates cannot impersonate another reviewer; server records authenticated actor and server timestamp.
4. Atomicity: force approval-row insert failure and reseller-status update failure. The request must not leave onboarding approved while stage tracking/reseller status is inconsistent. Verify transaction rollback and reconciliation behavior.
5. Concurrency: two reviewers attempt approval/rejection simultaneously; only one valid state transition wins. Lock onboarding and approval rows in the same transaction.
6. Verify approving a record activates only its linked reseller, and rejection suspends only the intended linked reseller; duplicate/replayed requests are idempotent.
7. Custom role named “Super Admin” with role_id and reseller.profile/reseller.add: cannot globally delete another user's onboarding unless canonical isSuperAdmin/system.all_access policy grants it. Legacy super admin and true all-access positive controls.
8. Procurement: test list/detail/create/status separately. If permission split is adopted, procurement.view cannot create/approve; procurement.create cannot approve; procurement.approve cannot edit order lines. Test creator cannot approve own PO when maker-checker is required.
9. Procurement status transition matrix must reject invalid transitions and concurrent stale updates; verify old/new status, actor and reason are auditable.
10. If procurement is branch-scoped, omit office_id and spoof another office/PO ID; server must enforce caller's derived office scope. Central procurement admin positive control remains global.

Expected: mandatory onboarding stages are enforced server-side and transactionally, canonical super-admin semantics are consistent, and procurement access reflects an explicit view/create/approve/office policy.


### RT-18P — WhatsApp, route-visit reporting and HR record scope tests

1. A user with only reports.view cannot fetch WhatsApp QR, start/reconnect/stop the shared client, or send test messages. A user with only leave.manage is also denied. Dedicated WhatsApp status/admin capabilities work as intended.
2. Verify QR retrieval is restricted to designated integration admins; all QR/session operations produce actor/action/time audit entries. Confirm no QR/session secret appears in general logs or responses to non-admin users.
3. Route visits: ordinary staff can list only own visits/routes/targets and receive own-only daily/monthly reports if that is the policy. Manager/report-view permission can access the approved team/office scope.
4. GET /route-visits/targets without filters must not expose every employee's targets to ordinary staff. Spoofing staff_id, month, from/to or area must not broaden server-derived scope.
5. Daily/monthly reports: verify staff names, collections, sales, advance, bill submission and competitor data are restricted to intended audience. Test cross-branch staff and manager positive controls.
6. POST /targets must remain restricted to designated managers; test route_visit.verify and route_visit.manage semantics separately to avoid permission mismatch.
7. HR suggestions, meeting minutes and PIPs: create records for two employees/creators. A normal creator can list/get/update/delete only own records; assigned HR reviewer can access assigned scope; designated HR admin can access global scope.
8. Verify appointment_letters.generate alone does not grant global PIP, suggestion or meeting-minutes access unless explicitly approved by the HR capability matrix. Test direct ID access/update/delete, not only UI filtering.
9. Sensitive PIP/suggestion/minutes changes and deletions must be audited; consider soft-delete and restricted full-form projections.
10. Positive regression: office-work self CRUD cannot access another user's entry/session; performance and KPI routes enforce canViewOfficeWorkPerformance; calendar remains self-only without leave.manage.

Expected: WhatsApp integration controls are isolated from generic report/leave permissions, marketing report visibility is explicit and server-scoped, and HR records have per-family ownership/reviewer/admin authorization.


### RT-18Q — Leave entitlement permission compatibility tests

1. Custom role with only canonical `leave.entitlements.manage`: GET /api/entitlements must load successfully and POST/PUT/DELETE must work according to the same capability.
2. Legacy role with `p_manage_leaves`: preserve intended compatibility across GET and writes.
3. Role with only `leave.manage`: verify intended access to entitlement CRUD; if not intended, remove it from route OR-list.
4. Explicit deny of entitlement management must deny all four methods even if a legacy role default would otherwise grant access.
5. Ensure route middleware and controller use the same shared permission resolver; no raw role-name or legacy-boolean divergence.
6. Regression: non-approver cannot list or mutate another employee's leave; designated primary/final approvers can only act on assigned employees; global leave manager remains global.
7. Regression: self-approval and self end-date modification are denied; only approved leave can be shortened and end_date cannot exceed original end_date.

Expected: entitlement read/write authorization is consistent for canonical and legacy roles, and leave workflow ownership/approval controls remain intact.


### RT-18R — Leave submission concurrency and quota integrity tests

1. Submit two overlapping leave requests for the same employee concurrently using a synchronization barrier so both requests begin before either commits. Exactly one should succeed; the other should receive a conflict/validation response.
2. Submit two non-overlapping requests concurrently that together exceed annual holiday/festival quota. The final committed total must not exceed the applicable quota.
3. Submit two grouped multi-line requests concurrently; verify all-or-nothing behavior and no duplicate/overlapping rows.
4. Verify per-user serialization does not block submissions by different employees; independent employees should proceed concurrently.
5. If an exclusion constraint is introduced, test rejected rows, half-day leave semantics, same-day half-day combinations, group submissions and timezone/date boundaries.
6. Retry the same request after client timeout; ensure duplicate detection or idempotency prevents accidental duplicate leave applications.
7. Inspect actual production schema for exclusion/trigger/unique constraints before deciding whether the source-level gap is mitigated in production.

Expected: same-employee overlap and quota checks are serialized or database-enforced, while different employees can submit concurrently and each multi-line request remains atomic.


### RT-18S — Dashboard and phone-directory authorization regression tests

1. Admin dashboard: test users with only reports.view, only leave.manage, only users.manage, legacy Admin without role_id, role_id-linked custom Admin, canonical Super Admin and all_access. Route and controller must agree on intended audience.
2. Verify report-view/leave-manager users cannot receive recent leave records or staff-level details unless explicitly granted; split dashboard projections if these audiences differ.
3. User dashboard: ordinary authenticated employee receives own entitlements/quota only. Confirm whether organization-wide onLeaveList is approved; if not, remove it or restrict it to a designated capability and minimize returned fields (e.g. omit leave type/photo if unnecessary).
4. Phone directory: phone_directory.view can view permitted fields; test whether it should be allowed to export all records and see device IPs. If not, add separate phone_directory.export and/or network_inventory.view capabilities.
5. Export endpoint must apply the same server-derived scope as directory listing, enforce maximum rows, audit bulk export and prevent query parameters from expanding access.
6. Profile/directory biometric PIN: non-owner viewers must never receive biometric_pin regardless of users.manage, users.edit.any, p_employees or employees.view. Own profile behavior should also be reviewed; avoid exposing reusable device credentials through generic profile APIs.
7. Positive controls: non-manager cannot view another employee's leave history/NID/address; user.manage and explicitly approved HR roles retain intended profile access.

Expected: route and controller permissions agree, employee absence visibility follows HR policy, directory export/IP disclosure is separately governed where required, and biometric PIN is removed from generic profile/directory projections.


### RT-18T — Authentication lifecycle and response minimization tests

1. Login response and GET /auth/me must use an explicit allowlist. Assert biometric_pin, NID number/image, private addresses, password hash, token_version, reset/security fields and unrecognized future columns are absent.
2. Confirm login response contains only intended identity, role and effective permissions; /auth/me returns equivalent safe shape. Verify no user-table schema additions silently flow into JSON.
3. Assert logs redact password and do not contain raw phone, email or employee ID. Verify correlation IDs remain useful without exposing identifiers.
4. Logout with healthy DB increments token_version, clears cookie and rejects copied bearer token.
5. Simulate token_version update failure during logout: response must not claim global revocation succeeded; operational alert/retry path must be observable. After DB recovery, copied bearer token must remain rejected once revocation is reconciled.
6. Password change requires current password, rejects weak/same password, increments token_version and invalidates all existing sessions; new password authenticates.
7. Refresh must reject deactivated user, stale token_version, expired/over-30-day session and DB outage; it must not extend the absolute session start.
8. Login limiter: five failed attempts for same resolved account lock aliases (phone/email/employee ID) to the same account key; successful login decrements/skips failure count; unknown identifiers remain generic; IP guard handles distributed account spray.
9. Verify unlock-login requires the designated permission, audit event records actor, and supplied IP/identifier only clears the exact intended limiter key.
10. Browser login returns only HttpOnly cookie, not raw JWT in JSON; native-client token return follows the documented header/Fetch Metadata policy. Validate Secure/SameSite/Path/expiry in production-like configuration.

Expected: authentication lifecycle revocation is honest and reliable, responses contain only intended fields, and logs/rate-limit controls preserve privacy while retaining operational effectiveness.

### RT-18U — Frontend permission parity and localStorage minimization tests

1. Verify PrivateRoute does not render protected layout until /auth/me confirms an active server session; stale/forged localStorage user must not authenticate a session.
2. Test route permission values as boolean true/false, numeric 1/0, and string "1"/"0". Frontend display decision must match canonical server permission resolution; string "0" must never grant a visible page.
3. Verify route-gated pages may render/deny in UI, but direct API requests remain independently protected regardless of routeConfig omissions or localStorage edits.
4. After RT-18.18 response allowlist, assert localStorage user contains only safe display fields and permissions; no biometric_pin, NID number/image, private address, password/session secrets or other sensitive columns.
5. Verify logout/cross-tab events clear user cache and do not rely on localStorage as session proof.
6. Custom role named Super Admin with role_id must not gain frontend or backend bypass; legacy Super Admin and reserved Master Admin positive controls.

Expected: frontend route visibility mirrors canonical permission semantics without being relied upon for security, and localStorage contains only minimal non-sensitive UI state.
