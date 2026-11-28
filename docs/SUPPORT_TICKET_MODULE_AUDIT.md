# Support Ticket Module — Technical & Operational Audit

> Review date: 2026-11-27  
> Repository: `jonyspeednet-alt/office-speednetkhulna-com`  
> Reviewed application snapshot: `main` at `747c9c8ce3c6dbc865664e8f8a241532a76f1295`  
> Scope: static inspection of frontend, API routes, controllers, middleware, schema initialization/migrations, technician app and related support reports/integrations.

## 1. Executive assessment

The Support Ticket module is not a basic complaint form. It is a fairly mature internal support-operations workflow with:

- Ticket intake linked to MikroTik-synced customer records.
- Office/branch ticket scoping.
- Primary and additional technician assignment.
- A defined ticket status-transition graph.
- Priority-based due dates and overdue dashboard counts.
- Ticket event history, comments, attachments and technician work reports.
- Office-side customer verification and call-attempt tracking.
- SMS/WhatsApp notifications, technician push registration and 3CX call handoff/CDR correlation.
- Live PPPoE status lookup against configured MikroTik routers.
- Ticket history, technician register and verification analytics.

**Overall judgement:** retain and strengthen this module. Do not replace it or start a second ticket system. The highest-value next step is to close workflow and data-consistency gaps before adding AI or advanced automation.

This is a repository/code review only. It does not prove the live production database state, current role assignments, external SMS/WhatsApp/3CX configuration, or real-world staff usage.

## 2. Evidence reviewed

| Area | Main files inspected |
|---|---|
| Main UI and user guidance | `client/src/pages/SupportTickets.jsx`, `client/src/components/SupportTicketsManual.jsx` |
| History UI | `client/src/pages/SupportHistory.jsx` |
| API client | `client/src/services/supportService.js` |
| API routes | `server/routes/supportRoutes.js` |
| Ticket business rules | `server/controllers/supportController.js` |
| Office access control | `server/middleware/supportOfficeScope.js` |
| Technician access control | `server/middleware/technicianScope.js` |
| Data initialization | `server/utilities/supportInit.js`, `server/migrations/migrate_support_module.js` |
| Live network status | `server/controllers/supportLiveStatusController.js`, `server/services/mikrotikLiveStatusService.js`, `server/services/mikrotikSupportService.js` |
| Technician reporting | `server/controllers/supportReportController.js` |
| Verification | `server/controllers/supportVerificationController.js` |
| Mobile technician workflow | `technician-app/App.js`, `technician-app/src/api.js`, `technician-app/README.md` |
| Telephony | `docs/3cx-cdr-integration.md` |

Not every line of every related dependency was exhaustively audited. Findings below are grounded in the files listed above and should be validated with tests before production changes.

## 3. Current module map

### 3.1 Ticket lifecycle

The code supports these persisted states:

`new`, `assigned`, `in_progress`, `waiting_customer`, `waiting_vendor`, `verification_pending`, `resolved`, `closed`, `reopened`, `cancelled`.

The controller defines allowed transitions rather than accepting arbitrary status changes. Examples:

- New → assigned / in progress / waiting / resolved / closed / cancelled.
- Assigned or in progress → waiting / verification pending / resolved / closed / cancelled.
- Resolved → closed / reopened / verification pending.
- Closed → reopened.
- Cancelled → reopened.

A customer cannot have a second unresolved ticket created through the normal create path: the customer row is locked in a transaction before checking for an existing active ticket. This is a useful concurrency safeguard.

Resolved, closed and cancelled are treated as terminal for ordinary editing/report/comment/attachment operations. Reopening is the explicit path back into active work. Office staff close; field technicians may mark resolved but may not close.

### 3.2 Ticket intake and customer context

Ticket creation requires a selected `network_customers` record. The record is populated by MikroTik sync and includes PPPoE username, router, package/profile, online/disabled state, phone/address parsing, VLAN and sync timestamp. A JSONB customer snapshot is also saved on the ticket so historical customer context is not entirely dependent on the live customer row.

Supported intake sources include phone, email, walk-in, Facebook and other. Priority is critical/high/medium/low. Connection types include Fiber, CAT, Conseal, Wireless, Cat6 and Other; Conseal has subtype validation.

Ticket number is generated as `TKT-<id>`. A separate complaint number can be stored. The UI has customer search, duplicate-open-ticket warnings and a hard backend conflict check.

### 3.3 Assignment and team work

A ticket has one primary `assigned_to` user and a JSONB `additional_technician_ids` array. The UI supports a primary technician plus additional team members (up to ten total at creation). Team changes are written to the ticket event history.

The technician app uses a dedicated API client and a `myTickets` endpoint. It displays ticket details, status actions, comments and work reporting. Work reports can include work done, materials used, time spent and a photo. Office users with the assignment permission can approve/reject reports; rejection requires a note.

### 3.4 Office and technician access model

- Support routes require authentication.
- Most ticket routes require explicit support permissions.
- Branch users are restricted to their office; Head Office has broader visibility.
- Ticket-level routes additionally check the ticket's office.
- Field technician status is derived from having `support.ticket.update` but not `support.ticket.assign`.
- Field technicians are restricted to tickets assigned to their own user ID.
- Field technicians cannot reassign, edit ticket fields, close, delete, or perform office-side verification actions.

This is a good foundation, but the primary-assignee-only rule is inconsistent with the multi-technician team model (see Finding ST-01).

### 3.5 History, verification and reporting

The module includes:

- Ticket event history with actor, event type, old/new status, message and JSONB metadata.
- Ticket comments, including an `is_internal` flag.
- Ticket attachments, with authenticated retrieval by ticket and whitelisted generated filename.
- Work reports with submitted/approved/rejected states, reviewer and review note.
- Customer verification questions that vary by service category (e.g. shifting, new connection, QC, support and on-call).
- Verification call attempts with caller snapshots, outcomes, timestamps, notes and a single active attempt per ticket.
- Revision history for verification corrections.
- Technician support register with month, office, technician, customer, connection type, category and VLAN dimensions.
- Support history filters and a controlled admin revert path for accidental solve/close.

### 3.6 Network and communications integrations

- MikroTik sync creates/updates customer cache rows and records sync runs.
- Live ticket status prefers the current customer row, falls back to ticket snapshot, caches for 90 seconds, coalesces concurrent fetches and throttles live fetch attempts per user.
- Router credentials are stored encrypted and are not returned by router inventory API responses.
- SMS templates/logs and SMS balance are exposed through support APIs.
- WhatsApp notifications are queued asynchronously and fail-soft.
- Push tokens are registered for mobile technicians.
- 3CX call handoffs can be associated with ticket events; the CDR integration stores call metadata, not audio recordings.

## 4. Findings and risks

Severity definitions: **High** = can block real work or create material access/operational inconsistency; **Medium** = workflow, reporting, security-hardening or maintainability concern; **Low** = documentation/quality improvement.

### ST-01 — Additional technicians are not treated as assigned technicians by access/list APIs

**Severity: High — confirmed code-path inconsistency**

Evidence:

- Ticket creation/update stores the first selected technician in `assigned_to` and remaining team members in `additional_technician_ids`.
- `server/middleware/technicianScope.js` checks only `support_tickets.assigned_to = req.user.id` in `requireOwnTicket`.
- `listTickets` and `getMySummary` in `supportController.js` force field technicians to `assigned_to = self`.
- Technician app `myTickets` calls `GET /api/support/tickets?mine=true`; the backend's mine filter also checks only `assigned_to`.
- The technician register report, in contrast, expands and includes both primary and additional technician IDs.

**Impact:** an additional technician can appear as part of the assigned team in office UI/reporting but may not see or open that ticket in their mobile app, submit a report, or use ticket-scoped actions. This creates a mismatch between assignment records and actual work access.

**Recommended fix:** define one canonical assignment predicate:
`assigned_to = user_id OR user_id = ANY(additional_technician_ids)`.
Use it consistently in list, my-summary, ticket ownership middleware, customer history authorization, mobile APIs and any technician-specific reporting. Keep the primary assignee distinction for accountability, but treat team membership as authorization to perform explicitly allowed work. Add tests for primary, additional, removed and reassigned technicians.

### ST-02 — Assignment validation checks active users, not technician eligibility

**Severity: Medium — confirmed validation gap; policy decision required**

Ticket create/update validates that selected IDs exist and users are active, but the inspected validation does not verify that each selected user has a Technician role or the required support permissions. The UI may show a technician list, but backend validation is the security boundary.

**Impact:** a crafted API request or stale UI data may assign a ticket to an active non-technician account. That can create unusable assignments or expose ticket actions to an account whose role was not intended for field work.

**Recommended fix:** define the authoritative eligibility rule (role, permission, employment status and possibly office). Enforce it server-side for primary and additional assignees. Decide explicitly whether cross-office technicians can be assigned, and record the decision in tests.

### ST-03 — Branch isolation for customer search needs an explicit policy decision

**Severity: Medium — scope inconsistency to validate**

The customer-search route is permission-checked but does not use `requireSupportOffice`. The `searchCustomers` controller scopes field technicians to customers with their own assigned tickets, but the inspected code does not apply branch office scope for ordinary branch staff. The customer-history endpoint does apply office scope.

**Impact:** if branch staff are intended to see only their own office's customer records, the search endpoint may expose customer identifiers, phone/address, router and connection metadata from other branches. If customer search is intentionally company-wide, this is a policy/documentation gap rather than a defect.

**Recommended fix:** decide whether customer lookup is company-wide or branch-scoped. If branch-scoped, add a safe customer-to-office relationship or derive visibility through allowed ticket/customer ownership; do not infer office from arbitrary client input. Add cross-branch negative tests.

### ST-04 — SLA is currently a fixed resolution deadline, not a complete SLA engine

**Severity: Medium — confirmed current behaviour**

At creation, priority maps to a fixed `due_at`: critical 4h, high 8h, medium 24h, low 72h. Dashboard overdue count compares `due_at < NOW()` for non-terminal tickets.

The inspected update query changes priority but does not recalculate `due_at`. There is no confirmed pause/resume accounting for `waiting_customer` or `waiting_vendor`, no escalation policy, and no separate first-response target in the inspected ticket controller.

**Impact:** changing priority after creation can leave the original deadline in place. Tickets waiting on a customer/vendor may continue to age as overdue. The current metric should not be marketed as a complete SLA-compliance engine.

**Recommended fix:** define whether SLA means first response, resolution, or both. Add a policy table/configuration, priority-change recalculation rules, business hours/holidays if needed, pause/resume events, escalation ownership and an auditable SLA clock. Preserve historical due dates when policy changes.

### ST-05 — First-response metric may measure first internal status change rather than customer response

**Severity: Medium — metric semantics concern**

The update query sets `first_response_at` on the first status update where the new status is not `new`. A manager assigning a ticket can therefore establish the first-response timestamp even if no customer-facing response has happened.

**Impact:** dashboard `avgResponseSeconds` can understate actual customer response time if assignment is treated as first response.

**Recommended fix:** define the metric precisely. If it means first customer-facing response, set it only on an explicit outbound communication or a dedicated `first_response` event. Keep assignment time as a separate operational metric.

### ST-06 — Additional team members do not receive the same notification treatment as the primary assignee

**Severity: Medium — confirmed from inspected notification path**

The assignment notification and push path uses the primary `assigned_to` ID. The additional team array is saved and logged, but the inspected notification logic sends assignment SMS/push to the primary assignee only.

**Impact:** secondary technicians may be recorded as assigned without receiving a mobile push or assignment message.

**Recommended fix:** after team assignment changes, diff the old and new team membership and notify newly added members. Avoid notifying unchanged members on every edit. Make notification delivery state observable and retryable.

### ST-07 — Support UI manual has drifted from the current permission model

**Severity: Low — confirmed documentation mismatch**

`client/src/components/SupportTicketsManual.jsx` lists permission keys such as `support.ticket.edit`, `support.ticket.close`, `support.ticket.reopen` and `support.ticket.delete`. The inspected API routes use `support.ticket.update`, `support.ticket.assign`, `support.ticket.create` and `support.ticket.view`, with some extra controller-level restrictions. The manual also describes older table/actions and does not fully cover the technician work-report, verification and newer workflow.

**Impact:** office staff may misunderstand why an action is visible/blocked, and future developers may implement against stale permission names.

**Recommended fix:** update the in-app Bangla manual from the route/controller permission contract. Keep it concise and link to the technical workflow document.

### ST-08 — SMS sending has no route-level rate limiter by intentional operational choice

**Severity: Informational design trade-off; not a standalone defect**

The inspected POST /send-sms route has a permission check but no route-level limiter. The controller comment says the SMS guard was removed per owner request. The owner has clarified the operational reason: one employee assigns many tickets individually, and each assignment can trigger an SMS. This is a legitimate repeated workflow, not a bulk-assignment feature.

**Impact:** a compromised or misused authorized account could still generate unexpected paid volume. However, a low generic per-user rate limit would also block legitimate sequential assignments and is not an acceptable default correction.

**Recommended fix:** preserve the current ability to perform repeated individual assignments. Address risk through durable notification queuing, event-level idempotency/deduplication, provider-aware throughput and backoff, delivery/audit reconciliation, and high-volume/low-balance alerts. Any hard spend or volume cap must be explicitly approved, queue-aware, and provide an operational exception/approval path. Do not silently drop valid assignment notifications or reintroduce a low per-user throttle.

### ST-09 — Report retrieval silently degrades to an empty report list on query failure

**Severity: Low/Medium — confirmed fallback**

In `getTicket`, the `ticket_work_reports` query catches any error and substitutes an empty rows array.

**Impact:** a schema mismatch or database error can look like “no work reports” rather than a visible partial failure, making missing work evidence harder to detect.

**Recommended fix:** log the failure with request/ticket correlation and return an explicit partial-data warning or fail the detail request. Do not represent an infrastructure error as an empty business result.

### ST-10 — Upload validation relies on the declared MIME type

**Severity: Medium — hardening recommendation**

The upload middleware limits size and allowlists the client-provided MIME type. The stored filename extension is derived from that MIME type. The authenticated download route uses a strict filename pattern and sends `X-Content-Type-Options: nosniff`, which are positive controls, but the inspected upload path does not verify file signatures/content.

**Impact:** MIME metadata can be spoofed. This is not proof of an exploitable vulnerability, but content validation is weaker than byte-level verification.

**Recommended fix:** inspect file signatures server-side, reject mismatches, consider image re-encoding, and apply retention/cleanup policies. Keep downloads authenticated and avoid serving the upload directory publicly.

### ST-11 — Customer snapshot and ticket history retention policy is not evident in inspected support code

**Severity: Medium — governance gap to confirm**

The ticket stores a customer snapshot and comments/events/attachments/reports/verification/call metadata. The inspected module does not show a retention, archival or personal-data deletion policy for these records.

**Impact:** historical evidence is useful, but phone, address, PPPoE identity and support notes may remain indefinitely unless another system-level policy governs them.

**Recommended fix:** confirm the organisation's retention requirements, access logging, backup retention and deletion/legal-hold rules. Avoid deleting evidence ad hoc; define a controlled archive/anonymisation process.

## 4A. Red-team re-review — additional security findings

A second pass traced the attachment storage path, technician ownership middleware, customer search and SMS log query. These findings were not fully represented in the first-pass risk register.

### RT-01 — Attachment storage directory does not match the public static root

The upload middleware writes files to `server/uploads/ticket_attachments` (`server/routes/supportRoutes.js`). The static mount in `server/middleware/index.js` resolves `path.join(__dirname, '../../uploads')` to the repository-level `uploads` directory, not `server/uploads`. `server/index.js` explicitly notes that there is no second `/uploads` mount. Meanwhile, `getTicketAttachment` reads from `server/uploads/ticket_attachments` and serves through an authenticated ticket route.

**Correction to the first red-team hypothesis:** the inspected path configuration does not establish a public static bypass for ticket attachments. The path mismatch instead suggests the direct `/uploads/ticket_attachments/<filename>` URL will not map to the uploaded file through the current static mount, while the authenticated API route is designed to serve it. This is a likely functional/dead-link issue, not a confirmed confidentiality exposure. A deployment-specific alias or proxy mapping would need separate evidence before changing that conclusion.

**Required action:** in an isolated environment, upload a synthetic file; verify direct static URL does not expose it, and verify authenticated API retrieval succeeds only for authorized actors. Do not “fix” the mismatch by moving private attachments under a public static root. Keep private files outside public static serving and use the authenticated API route.

### RT-02 — Additional technician membership is not consistently recognized

Ticket creation stores the first technician in `assigned_to` and additional members in `additional_technician_ids`. However, `requireOwnTicket`, field-technician ticket list filters and `getMySummary` use only `assigned_to`. Customer search and customer-comment access also use primary-assignee checks.

**Assessment:** secondary team members may be recorded as assigned but be unable to see or act on the ticket through technician-scoped APIs. This is a confirmed code-level inconsistency; exact user impact depends on the current app workflow and route usage.

**Required action:** define primary-vs-additional permissions, then apply one shared team-membership policy consistently across list, detail, comments, status, attachments, reports, live status and customer history. Add removal/reassignment regression tests.

### RT-03 — Customer search lacks an office predicate for non-technician users

The inspected customer search query applies a ticket-assignment predicate for field technicians but does not append support-office scope for ordinary users. Its route declaration also lacks `requireSupportOffice`.

**Assessment:** cross-branch customer search is possible at the code-query level for users who pass the route permission check. Whether this is a vulnerability depends on the approved customer-visibility policy.

**Required action:** confirm whether branch users may search company-wide customers. If not, apply the canonical office scope in the query and test returned fields, not only ticket IDs.

### RT-04 — SMS log listing is global in the inspected implementation

The `/sms-logs` route checks `support.ticket.view` but does not apply `requireSupportOffice`. `listSmsLogs` queries `sms_logs` without an office predicate or ticket join.

**Assessment:** users with the view permission may receive global SMS log rows, including phone numbers and message content. This is a confirmed query shape; whether global access is intended remains a policy question. If the schema has no reliable office/ticket linkage, a safe branch filter cannot be fabricated.

**Required action:** decide whether SMS logs are global or branch-owned, define the authorized roles, and add a trustworthy office association if branch scoping is required.

The repeatable negative-test plan is documented in [Support Ticket Module — Red-Team Security Test Specification](SUPPORT_TICKET_REDACT_TEST_SPEC.md). No live probing or production data access was performed.

## 5. Positive design decisions worth preserving

1. **Transactional duplicate-ticket protection:** customer row lock + active-ticket check prevents concurrent duplicate open tickets through the create path.
2. **Explicit status transition map:** status changes are validated server-side, not trusted from UI controls.
3. **Office scope exists for core ticket access:** preserve the existing branch ticket guards, but do not assume every adjacent endpoint (customer search, SMS logs, attachments) currently follows the same boundary.
4. **Technician capabilities are deliberately narrower:** field staff can update progress and submit work reports, while office staff retain close/verification/reassignment authority.
5. **Event history captures operational changes:** assignment, status, notes, team changes and report actions can be audited.
6. **Customer snapshot preserves historical context:** ticket details are not wholly dependent on the latest MikroTik sync.
7. **Network lookups are guarded:** live status uses cache, request coalescing, a per-user throttle and safe error buckets.
8. **Sensitive router credentials are encrypted and excluded from normal API responses.**
9. **External notifications are fail-soft:** SMS/WhatsApp/push failures do not roll back the committed ticket transaction.
10. **Verification attempts and revisions are separately modelled:** useful for customer-care quality control.

## 6. Recommended implementation order

### P0 — Correct assignment semantics (before new features)

- Define team assignment as primary + additional members.
- Implement shared server-side `isTicketAssignedToUser` / SQL predicate.
- Apply it to mobile list, my-summary, ticket detail, comments, attachments, reports, live status and customer history.
- Notify added secondary assignees.
- Add integration tests for team membership lifecycle.

### P1 — Tighten assignment and branch data boundaries

- Validate assignee role/permissions and office policy on the server.
- Decide whether customer search is company-wide or branch-scoped.
- Add negative tests for cross-office ticket/customer access.
- Audit all support endpoints for the same office-scope contract, including reports, verification, comments, customer lookup and SMS/WhatsApp admin actions.

### P1 — Make SLA and KPI definitions trustworthy

- Decide first-response vs resolution SLA.
- Decide whether waiting states pause the resolution clock.
- Recalculate or preserve due dates intentionally on priority changes.
- Add breach/escalation events and reportable SLA history.
- Separate assignment-to-first-action from customer-facing first response.

### P2 — Improve field execution evidence

- Require consistent work report lifecycle for field visits.
- Decide whether office approval is mandatory before close for selected categories.
- Add material usage as structured item/quantity rows later, instead of relying only on free text.
- Link approved work reports to inventory/technician custody only after the store module has a stable ledger.
- Add attachment signature validation and retention rules.

### P2 — Operational visibility and reliability

- Make SMS/WhatsApp/push delivery state observable and retryable.
- Add gateway spend/volume guardrails.
- Surface partial report-load errors.
- Add support module health checks for schema readiness, MikroTik sync freshness, router reachability and notification worker status.

### P3 — Intelligence layer (after data quality is reliable)

- Ticket recurrence by customer, router, VLAN, PON/OLT/area and category.
- Repeat-complaint detection and reopen-rate analysis.
- Technician first-visit resolution, travel/work time and report approval rates.
- SLA breach prediction only after reliable timestamps and pause rules exist.
- Correlate ticket spikes with router/OLT/network incidents; do not infer outage solely from ticket volume.

## 7. Suggested test matrix

| Test | Expected result |
|---|---|
| Primary technician opens assigned ticket | Allowed |
| Additional technician opens team-assigned ticket | Allowed after ST-01 fix |
| Technician removed from team tries old ticket | Denied |
| Technician tries another office's ticket | Denied |
| Branch staff changes office field to another branch | Denied |
| Non-technician account is selected as assignee | Rejected unless explicitly eligible by policy |
| Customer already has active ticket; second create submitted concurrently | One succeeds, other receives conflict |
| Priority changed from low to critical | Due date follows documented SLA policy |
| Ticket enters waiting_customer | SLA clock follows documented pause policy |
| Technician marks resolved | Allowed |
| Technician attempts close/delete/reassign | Denied |
| Office user closes resolved ticket | Allowed with required close evidence |
| Rejected work report has no review note | Rejected |
| Invalid image signature with image MIME header | Rejected after hardening |
| SMS burst from permitted account | Controlled by approved spend/volume policy |
| Report table query fails | Explicit error/partial warning, not silent empty list |

## 8. Decisions required from the owner

Before implementation, confirm these operational policies:

1. Does an additional technician have the same ticket visibility and work-report permissions as the primary technician?
2. Can a technician be assigned to a ticket belonging to another branch?
3. Is customer search company-wide for all office users, or branch-scoped?
4. Does the SLA clock pause while waiting for customer/vendor?
5. What exactly counts as first response: assignment, staff note, call attempt, SMS/WhatsApp, or confirmed customer contact?
6. Is SMS sending intentionally unlimited per user? If yes, what global cost/volume guard is acceptable?
7. Must every field visit have an approved work report before office closure?
8. What is the retention period for customer snapshots, comments, attachments, call metadata and verification records?

## 9. Audit boundaries and next verification

- No production database rows were queried.
- No production router, RADIUS, OLT, SMS gateway, WhatsApp session or 3CX PBX was contacted.
- No role/permission assignments from the live database were inspected.
- No code, schema, runtime configuration or deployment was changed as part of this audit.
- No automated test suite was executed; the findings are static code observations.

Next verification should begin with the isolated negative tests RT-01 and RT-02, then resolve the customer-search and SMS-log visibility policies before implementing branch-scope changes. Follow with a read-only production configuration/schema check. Do not add AI automation until assignment, timestamps and SLA data are dependable.


## RT-02 follow-up — endpoint-level visibility and capability split

A deeper route/controller trace confirms that changing only the shared `requireOwnTicket` predicate would be unsafe. The same guard protects read and write routes, including ticket update, comments, attachment upload, report submission and attachment retrieval. The route permission contract also grants update/assign capability to several of these write endpoints.

Additional observations:
- `GET /tickets/:id` returns comments, attachments, verification records/revisions, events and work reports in one response. Comments are currently selected without filtering `is_internal`.
- `GET /tickets/:id/live-status` exposes customer PPPoE/router status and should be an explicit capability decision, not an accidental side effect of team membership.
- `GET /tickets/my-summary`, `GET /tickets`, customer search and customer-comment history contain primary-assignee-only predicates in the inspected paths.
- `POST /tickets/:id/reports` derives report author from authenticated `req.user.id`, which is the correct ownership source; the route currently relies on the primary-only guard and update/assign permission.
- Ticket attachment upload and comment creation are write operations and must not become available to additional technicians merely because they gain read/report access.

Proposed least-privilege default for the Option 2 policy:
- Additional technician: ticket operational summary/details, non-internal comments, and work-report history; submit own work reports only.
- Exclude internal comments, verification details/revisions, general ticket attachments, live router status, ticket mutation, comments write, attachment upload, assignment/revert/delete and report review unless separately authorized by an explicit permission.
- Work-report photos remain available only as part of the submitting technician's own report and only through a ticket/report-scoped authorized retrieval path.
- Re-evaluate current team membership on every request; removal/reassignment revokes access immediately.

Implementation must split read membership, report submission and primary/privileged mutation guards. Do not broaden the existing `requireOwnTicket` guard globally. Tests must assert both allowed data and absence of excluded fields/records, not merely HTTP status.

Audit boundary: these are static source observations and a proposed policy; no code or schema has been changed and no tests have been run.


## 10. RT-02 implementation and test strategy

### 10.1 Existing test constraints

- Backend tests use Node's built-in `node:test` runner through `node --test tests/*.test.cjs`.
- Existing security tests load CommonJS modules with `vm` and dependency mocks; keep the new tests consistent with this pattern unless a real isolated HTTP harness is already available.
- Do not connect to production PostgreSQL, routers, messaging gateways or live customer data from the test suite.
- Route tests should capture middleware order and assert that office scope and capability guards execute before controllers and before multipart disk writes.

### 10.2 Authorization primitives (proposed)

Implement distinct guards rather than broadening `requireOwnTicket`:

1. `requirePrimaryTechnician`: field technicians must be the current `assigned_to`; preserves existing mutation boundary.
2. `requireAssignedTeamRead`: allows current primary or current additional-team membership, only for explicitly approved read endpoints.
3. `requireWorkReportParticipant`: allows current primary or additional member to submit a report; report author always comes from authenticated user ID; validates ticket is non-terminal and membership is current.
4. Keep office-scope guard mandatory and independent. Team membership must never bypass branch boundaries.

Normalize database IDs before comparison. For JSONB team IDs, handle numeric and string forms, reject invalid values, and deduplicate primary/additional IDs. Re-read membership from the database on every request; do not authorize from JWT claims or client state.

### 10.3 Endpoint policy map (proposed default)

| Endpoint/capability | Primary field tech | Additional field tech |
|---|---|---|
| Ticket list and summary | Own primary tickets | Team tickets |
| Ticket detail | Existing permitted detail | Sanitized detail only |
| Ordinary comments/history | Read | Read |
| Internal comments | Existing policy | Deny by default |
| Work-report history | Read | Read, subject to report-photo policy |
| Submit own work report | Allow | Allow |
| Ticket status/field update | Existing policy | Deny |
| Add comment | Existing policy | Deny |
| Upload general attachment | Existing policy | Deny |
| Read general attachments | Existing policy | Deny by default |
| Verification data/revisions | Existing policy | Deny by default |
| Live MikroTik status | Existing permission | Deny by default |
| Assign/reassign/revert/delete/review report | Existing privileged policy | Deny |

The exact primary-tech policy is not to be broadened by this change. Non-field-tech office roles continue to be governed by their existing permissions and office scope.

### 10.4 Safe response design

Do not return the existing unfiltered `getTicket` payload to additional technicians. Build an explicit response projection for their role/capability. Exclude internal comments, verification data, general attachments, unrelated report photos and other sensitive fields unless separately authorized. Avoid relying on the frontend to hide fields; filtering must happen server-side.

If report photos are needed, expose them through an authenticated report-scoped retrieval endpoint that checks report ownership/visibility and ticket office scope. Do not make a report photo accessible merely because its parent ticket is visible.

### 10.5 Required test suites

- `support-team-authorization.test.cjs`: primary/additional/unrelated membership, string-vs-number IDs, duplicates, removal, reassignment, cross-office denial, and no writes on denied calls.
- `support-ticket-visibility.test.cjs`: response projection and exclusion of internal comments, verification details, general attachments, live status and other users' report photos.
- `support-report-authorization.test.cjs`: additional member can submit own report, cannot forge author, cannot submit after removal or to unrelated ticket, cannot review another report, terminal ticket rejects report.
- Route-order assertions: office scope + authorization run before controller; upload authorization runs before multer writes to disk.

### 10.6 Implementation sequence and acceptance gate

1. Add pure membership normalization/predicate helpers and unit tests.
2. Add separate middleware guards and mocked DB tests.
3. Apply read guard to list/detail/summary/customer history only after defining the response projection.
4. Apply report-participant guard to report submission; preserve server-derived author ID.
5. Keep primary-only guard on all mutation routes; explicitly deny additional-team writes.
6. Add negative tests for sensitive response fields, cross-office access, removal/reassignment and attachment retrieval.
7. Run focused suites, then full `npm test` from `server/`; record actual output and failures.
8. Update this audit with commit, tests, limitations and any residual policy decisions.

Acceptance requires passing tests for both allowed and denied behavior, including proof that denied writes create no database row, event, notification or uploaded file. Static tests alone do not prove production deployment behavior.

No application code or schema has been modified by this strategy update.


## RT-04 schema-level conclusion — SMS logs have no office ownership key

Further schema inspection narrows RT-04 from a generic missing WHERE clause to a data-model limitation:
- `sms_logs` contains `id`, `recipient_phone`, `message_body`, `status`, `sent_by` and `created_at`.
- It has no `ticket_id`, `office_id`, `office_name` or other immutable branch ownership field.
- The current `listSmsLogs` query reads the table globally and searches by recipient phone only.
- The SMS sender writes logs without a ticket or office reference. A join to the sender's current user record would not reliably establish the office that owned the message at send time, especially after staff transfer.
- A cleanup cron deletes SMS logs older than 90 days; therefore SMS log retention is not indefinite in the inspected implementation. This does not establish retention policy for other support records.

Conclusion: branch filtering cannot be implemented reliably from the current SMS log schema. First decide whether SMS logs are intentionally global. If branch isolation is required, add an explicit immutable ownership model (for example, nullable office snapshot plus optional ticket/customer linkage) and backfill only where trustworthy historical linkage exists. Do not infer historical branch ownership from phone number or mutable user office. Until that policy/schema change, restrict global SMS-log viewing to explicitly authorized roles and document the global visibility.


## RT-03 — Customer search bypasses branch office scope (confirmed)

### Evidence

- Route `GET /customers/search` checks `support.ticket.view` or `support.ticket.create`, but does not run `requireSupportOffice`.
- `searchCustomers` only adds an assignment predicate for field technicians. Ordinary branch staff with the view/create permission receive no office predicate.
- The query searches `network_customers` globally and returns PPPoE username, router ID, package/service, remote address, disabled/online state, comments, VLAN/session fields, phone numbers and address.
- The field-technician predicate itself uses only primary `assigned_to`, not additional team membership; this is the separate RT-02 consistency issue.
- The neighboring customer-history endpoint does resolve office scope and applies it to ticket queries, showing that branch filtering is an established policy elsewhere in this module.

### Impact

A non-head-office employee with the relevant support permission can search and receive customer/network identifiers outside their branch. This is a branch-isolation and customer-data confidentiality defect, not merely a frontend filtering issue. Exact exposure depends on the permission grants assigned in production; production role assignments were not inspected.

### Corrective design

1. Add `requireSupportOffice` to the route before the controller.
2. Apply `appendSupportOfficeScope` inside the customer search SQL using an `EXISTS` subquery on tickets for the customer; do not just filter the latest ticket or rely on client-provided office.
3. Preserve the head-office policy already encoded by `appendSupportOfficeScope`.
4. Decide how to treat customers with no ticket in the employee's branch: default deny/no result for branch staff; head office retains current global view.
5. Keep field-tech assignment scoping as an additional predicate, not a replacement for branch scope. RT-02 team membership rules must be applied separately.
6. Consider minimizing returned customer fields to only those needed to create or work a support ticket.

### Validation boundary

Confirmed by static route/controller/middleware inspection. No production user permissions or customer rows were queried, so actual number of exposed records is unknown. No code change or live access test was performed.


### RT-04 follow-up — SMS log route is global as well as schema-unscoped

The route `GET /sms-logs` requires only `support.ticket.view`; it does not apply `requireSupportOffice`. The controller selects from `sms_logs` globally, and the schema has no office/ticket/customer ownership key. Therefore, a branch employee granted this permission can retrieve SMS recipient phone numbers and message bodies across the organization. Whether this is exploitable in the live account depends on production permission assignments, which were not inspected.

Until ownership metadata and policy are implemented, do not treat `support.ticket.view` as sufficient authorization for global SMS content. Restrict the route to a separately defined organization-wide SMS-log permission (or equivalent explicit head-office policy), and test that branch users cannot access it. Do not infer branch from sender's current office.


## RT-05 — Ticket detail and timeline expose internal/sensitive fields

### Confirmed source behavior

- `GET /tickets/:id` returns `t.*` plus customer PPPoE, package, VLAN, session, phone and address fields.
- Its comments query selects `c.*` without filtering `is_internal`; therefore internal comments are included in the response.
- It also returns all verification rows and revision history, all ticket attachments, all events and all work reports with their photos.
- `GET /tickets/:id/comments` likewise selects all comments without an `is_internal=false` predicate and returns verification records in the same payload.
- Current `requireOwnTicket` only verifies primary assignee for field technicians; it does not provide field-level visibility filtering. Office scope and ticket scope do not remove internal fields.

### Impact / classification

Confirmed API-level overexposure of internal comments and verification/history data to users who pass the ticket-view/ownership guards. Exact business impact depends on which roles are considered authorized to see these fields; no production permission/user data was inspected. Treat as High-priority confidentiality defect until policy explicitly confirms all assigned technicians may see all returned fields.

### Corrective design

- Define response projections by capability/role server-side; never return `t.*` to a restricted technician.
- Exclude internal comments from all technician-facing read endpoints unless a distinct permission explicitly grants them.
- Keep verification records/revisions behind a separate verification capability; do not embed them in generic ticket detail or timeline responses.
- Split ordinary ticket attachments from report-linked photos; authorize retrieval per attachment category and report visibility.
- Make event payload projection explicit; events may contain operational notes or metadata and should not be blindly exposed.
- Add tests against both `getTicket` and `listTicketComments`; frontend hiding is not an acceptable control.

## RT-06 — Work-report transaction and upload lifecycle edge cases

### Confirmed source behavior

1. `POST /tickets/:id/reports` runs multipart upload middleware before `submitWorkReport`. The controller then reads ticket status before opening its transaction and rejects terminal tickets. If a terminal ticket is submitted with a photo, the file may already have been written to disk before the rejection; no cleanup is visible in the inspected handler. This can leave orphaned files.
2. Report submission reads ticket status outside the transaction and without `FOR UPDATE`, then begins a transaction and inserts the report. A concurrent request can resolve/close the ticket after the status check but before report insert, allowing a report to be committed against a terminal ticket.
3. `POST /tickets/:id/attachments` also uploads before the controller checks ticket status; terminal-ticket rejection can leave an orphaned upload.
4. `PATCH /tickets/:id/reports/:reportId` reads report status before `BEGIN`, then updates with `WHERE id=$4 AND ticket_id=$5` but no `status='submitted'` condition and does not check update row count. Two reviewers can both pass the initial read and both record review events; last update wins.
5. General attachment retrieval selects all attachments for the ticket and authorizes by filename, with no separate report-photo capability. This is inconsistent with a least-privilege additional-technician policy.

### Corrective design

- Validate ticket state and lock the ticket row inside the same transaction before report insertion; commit report, linked attachment row and event atomically.
- Ensure uploaded files are removed on every failed request/transaction, or stage uploads outside the permanent private directory and promote only after successful authorization/commit.
- For review, begin transaction first, lock the report row (`FOR UPDATE`) and/or use a conditional update `WHERE status='submitted'`; require exactly one updated row before inserting a review event.
- Ensure a failed or losing concurrent review cannot emit an event or leave a misleading response.
- Enforce report photo visibility separately from general ticket attachment visibility.

### Validation boundary

Findings are based on static source review; no concurrent integration tests, file-system tests or production requests were executed.


## RT-07 — Assignment eligibility and office-boundary policy

### Findings

- In `updateTicket`, both primary assignee resolution and additional-technician validation check that the user is active, but do not establish that the user has the required technician role/capability. This confirms the original ST-02 policy gap in the update path. The accepted team-membership policy needs a single authoritative eligibility predicate shared by create and update.
- Additional technician IDs are converted to numbers, invalid values are filtered, and only active matching users are retained. The request can therefore partially succeed while silently dropping invalid/ineligible IDs; the API should either reject the entire invalid team request with explicit validation errors or return a clearly documented normalized result.
- Existing ticket office guard checks the ticket against the caller's support office; branch users cannot access a ticket in another branch through guarded ticket routes. Head Office is intentionally exempt in `requireSupportOfficeTicket`. This is a deliberate policy bypass, not a confirmed vulnerability, but its breadth must be explicit and tested.
- Ticket update takes a row lock (`SELECT ... FOR UPDATE`) before evaluating status transition rules and updating the ticket. This is a positive control: do not report the core updateTicket transition path as an unprotected race without contrary evidence.

### Required decisions / controls

1. Define a canonical technician eligibility rule for both primary and additional assignees (active + technician role/permission + any required office constraints).
2. Decide whether cross-office technician assignment is permitted. If yes, define how branch ownership and ticket visibility interact; assignment must not silently override office scope.
3. Reject invalid, inactive, duplicate-after-normalization, or ineligible team IDs explicitly; do not silently discard submitted members.
4. Document Head Office's organization-wide access as a privileged capability and test it separately from branch-user behavior.

### Boundary

This is a code-level validation gap plus policy ambiguity. Production role assignments and intended cross-branch staffing policy were not inspected; do not claim unauthorized users are currently assigned in production.

## RT-08 — Concurrent work-report review and report submission lifecycle

The core `updateTicket` flow locks the ticket row before applying status transitions, which is a positive concurrency control. The report workflows do not consistently inherit that protection:

- Report submission checks ticket status before `BEGIN` and without a row lock, then inserts the report in a later transaction. Ticket closure can race between check and insert.
- Review reads report status before `BEGIN`; its update is not conditional on `status='submitted'` and its row count is not checked. Concurrent reviewers can both pass the initial check and append competing review events.
- Upload middleware runs before controller state validation, so rejected terminal-ticket uploads can leave disk files behind unless another cleanup mechanism exists; none is visible in the inspected route/controller path.

The required atomicity and single-winner controls are specified under RT-06. This section records that the issue is localized to report workflows, not a blanket claim that all ticket status transitions are race-prone.


## RT-09 — SMS delivery/audit consistency and safe volume management

### Confirmed source behavior

- POST /send-sms is guarded by support.ticket.create but has no route-level rate limiter.
- The owner clarified that one employee assigns many tickets individually and each assignment can trigger an SMS. This is a legitimate operational workflow; the absence of a low per-user SMS limit is intentional. It must not be classified as a defect by itself, and a generic low per-user throttle must not be reintroduced as the default fix.
- sendSmsPortal calls the external SMS gateway first, then inserts the sms_logs row. If the gateway accepted the message but the subsequent database insert fails, the request can return a server error even though the external side effect may have happened. A client retry can send a duplicate and incur another charge.
- updateTicket triggers automatic SMS on assignment and selected status transitions. These sends do not have a durable queue/outbox or event-level idempotency in the inspected flow.
- Automatic sends call logSms, but logSms catches and only logs database errors. The ticket update can succeed while the SMS audit record is missing.
- logSms accepts reference_id but does not persist it; current sms_logs schema has no ticket linkage. This weakens traceability and reconciliation between ticket events and SMS attempts.
- The inspected schema does not persist a provider csms_id or stable idempotency key.

### Impact / classification

The confirmed weaknesses are delivery/audit consistency, duplicate-send risk after ambiguous failures, and weak event-to-message traceability. High message volume alone is not evidence of abuse because repeated individual ticket assignments are a known legitimate workflow. Actual spend exposure depends on provider limits, permission grants and gateway configuration; those were not inspected.

### Corrective design

1. Preserve legitimate repeated individual ticket assignments; do not impose an arbitrary low per-user rate limit.
2. Persist an outbound-message intent before sending, with a unique idempotency key, origin (manual/ticket), ticket/event reference where applicable, recipient, content hash, requested_by and lifecycle state.
3. Send through a durable queue/outbox. Apply provider-aware concurrency, backoff and retry handling so bursts are processed reliably without losing valid messages.
4. Store provider message ID, gateway response, attempt count and final delivery state. Reconcile ambiguous timeouts instead of blindly resending.
5. Deduplicate by logical event (for example, ticket + event type + recipient + notification version), not simply by recipient or short time window; a technician may legitimately receive many different assignment notifications.
6. Add high-volume, repeated-failure, low-balance and audit-persistence alerts. Alerts should not silently block ordinary assignments.
7. If the business later approves a hard aggregate spend/volume cap, implement it as a queue-aware organization policy with visible queued state, authorized override/approval and documented behavior. Do not silently discard notifications.
8. Keep message content/phone access behind an explicit SMS permission and branch/organization visibility policy; RT-04 covers current global log visibility.

### Boundary

Static source inspection plus owner clarification of the repeated-assignment workflow. No SMS provider call, real customer message, provider account, spend data, delivery report or production permission grant was inspected.

## RT-10 — Permission registry, session revocation and UI/backend authorization consistency

### RT-10.1 — Seeded Technician permissions are restored on every startup

**Severity: High — confirmed source behavior; production role impact not inspected**

Evidence:
- `initSupportTables()` calls `ensureTechnicianRole()` during support initialization.
- `ensureTechnicianRole()` finds or creates the Technician role, then unconditionally inserts missing `p_support_view` and `p_support_update` grants into `role_permissions` using `WHERE NOT EXISTS`.
- `roleController.saveRole()` updates a role by deleting its current `role_permissions` rows and inserting only the permissions submitted in the role editor.
- Therefore, an administrator can remove one of those seeded Technician grants through the role editor, but the next application startup will add the missing grant back for that role.
- The seed does not increment `token_version` for role holders when it restores those grants. On a fresh process the auth cache is empty, so subsequent authentication resolves the restored DB grants.

Impact:
An intentional permission revocation from the seeded Technician role is not durable. After restart, every user linked to that role can regain the seeded support permission. This can restore ticket visibility or update capability without a new administrator grant. The source proves the reseeding behavior; whether production has customized the Technician role or relies on that customization is unknown.

Required corrective design:
1. Decide whether Technician is a locked system role with immutable baseline grants or an administrator-customizable role. Do not claim both behaviors.
2. If customizable, seed only when creating the role. For an existing role, do not re-add removed grants automatically.
3. If baseline permissions must be enforced, make that policy explicit in the role editor and prevent administrators from believing a removal will persist; preferably expose a protected system-role policy rather than silently restoring grants.
4. Add a startup regression test: create Technician role, remove `p_support_update`, run initialization again, and assert the permission remains removed (if customizable policy is chosen).
5. Test both role holders and effective permissions after restart; confirm no unexpected privilege returns.
6. Review `ensureCoreRoles()` for the same insert-missing-baseline pattern on Staff/HR/Manager/Admin roles before generalizing the fix.

### RT-10.2 — Manage Permissions UI does not expose explicit deny overrides

**Severity: Medium — confirmed UI/data projection mismatch**

`permissionController.getManagePermissionsData()` builds `activePermissions` from `user_permissions` only. It does not fetch `user_permission_overrides` rows with `effect = 'deny'`. However, `updatePermission()` writes an explicit deny to `user_permission_overrides` when an administrator turns a permission off, including when the permission is inherited from a role.

Impact:
The management screen cannot distinguish 'no direct grant' from 'explicitly denied despite a role grant'. The deny may be effective in the backend while absent from the UI's active-permission map. This makes the current effective access state difficult to inspect and can mislead administrators during audits or later edits. It is not itself an API authorization bypass.

Required corrective design:
- Return direct allow and explicit deny overrides separately, including source/inherited state where practical.
- Render effective permission, role grant and user override as distinct states; do not collapse all false values into one unchecked box.
- Add an admin-facing explanation when a user-level deny overrides a role grant, and a clear action to remove the deny or explicitly allow.
- Test role grant + user deny, role deny + user allow, no override, and legacy default + explicit deny.

### RT-10.3 — Frontend permission truthiness differs from backend

**Severity: Low — display-only parity issue**

`server/utilities/permissionRegistry.js` treats only `true`, `1` and `'1'` as granted. `client/src/utils/pageAccess.js` uses JavaScript `Boolean(...)` for `all_access` and permission values. If a legacy/stale localStorage payload contains `'0'` or `'false'`, the frontend can show Manage Permissions as accessible while the backend correctly denies the API. The page helper is explicitly display-only and server routes enforce `permissions.manage`, so this is not a backend privilege escalation.

Required corrective design:
- Mirror the server's exact truthy-value rule in the UI helper, or normalize permission payloads to booleans at the API boundary.
- Add tests for boolean, numeric and string forms including `'0'` and `'false'`.

### RT-10.4 — Technician role assignment changes the authorization scope class

**Severity: Medium — intentional but security-sensitive role semantics**

`isFieldTechnician()` defines a field technician as a non-super-admin user with `support.ticket.update` and without `support.ticket.assign`. `requireOwnTicket()` applies the assigned-to-only restriction only to users matching that predicate. Granting `support.ticket.assign` therefore makes the user stop being a field technician, and `requireOwnTicket()` passes through; access is then governed by the broader support permissions and office-scope guards.

Impact:
Granting assign permission is not merely adding one action. It changes the user's ticket visibility/ownership scope from assigned-ticket-only to the broader office-level policy. This may be intentional promotion to a dispatcher/supervisor role, but it is easy to misunderstand if an administrator grants the permission just to let a technician help with one assignment.

Required corrective design:
- Treat `support.ticket.assign` as a role-boundary capability, not a minor toggle.
- Show a warning in Manage Permissions explaining that this permission removes field-technician assigned-ticket scoping.
- Prefer distinct Dispatcher/Supervisor roles or explicit capabilities for assignment vs broad ticket visibility.
- Test that a technician without assign cannot access unrelated tickets, and document/test the intended scope after assign is granted.

### RT-10.5 — Positive authorization/session controls confirmed

- `requirePermission` and `requireAnyPermission` call the shared `resolvePermission()` registry; canonical and legacy aliases are resolved centrally.
- The authentication middleware reloads user/role/effective permissions on non-hot requests. Writes do not use the read hot-cache shortcut.
- The read hot-cache shortcut still checks shared DB `token_version` and account status on each request. Default permission snapshot reuse is bounded by `AUTH_HOT_CACHE_TTL_MS` (default 60 seconds); app-mediated permission and role changes bump `token_version`, invalidating that snapshot/session on the next request.
- User-level permission updates commit the override and token-version increment together, then evict the local cache after commit.
- Role permission edits increment `token_version` for all current role holders in the same transaction and evict local entries after commit.
- Role assignment, manager privilege changes, account status changes, password changes and logout also have token-version invalidation paths in the inspected controllers.
- Authentication fails closed with 503 when shared DB state cannot be verified; it does not continue using stale cache during a transient DB outage.

Boundary/caveats:
- Direct manual database edits that bypass the application mutation paths do not automatically increment `token_version`; a cached read permission snapshot may then persist up to the configured hot-cache window. Production operational procedures should require application-mediated changes or an explicit token-version bump/cache invalidation.
- Static source review only. Production role membership, permission override rows, active sessions and deployed environment values were not queried. No tests were executed in this audit pass.
- The frontend helper is a UI visibility aid only. Backend authorization remains the security boundary.


### RT-10.6 — Core role seeds also restore removed permissions after restart

**Severity: High for intentionally restricted Admin roles; Medium for other seeded roles — confirmed source behavior, production customization unknown**

Evidence:
- `ensureCoreRoles()` runs during `initSupportTables()` and defines baselines for Staff, HR, Manager and Admin.
- For every existing role it inserts any baseline permission missing from `role_permissions` using `WHERE NOT EXISTS`; it does not first check whether the administrator intentionally removed that key from the role's current `roles.permissions` JSON.
- `roleController.saveRole()` replaces a role's JSON and normalized `role_permissions` set with the submitted permission set. Therefore, removed baseline permissions are reinserted on the next startup.
- Admin's seed includes `all_access: true` plus every menu permission. If an administrator intentionally removes `all_access` from a role_id-linked Admin role, startup can restore it. Since `resolvePermission()` treats `all_access` as a global bypass, this can restore organization-wide access.
- Staff/HR/Manager baselines can also be restored, potentially undoing a least-privilege restriction.

Impact:
The role editor appears to accept a permission removal, and the role controller persists it, but startup initialization can silently reverse that decision. This is not limited to Technician. The highest-risk case is an Admin role whose global `all_access` grant was intentionally removed; restart can re-enable it for every holder. Whether production relies on such role customization is not known from source review.

Required corrective design:
1. Establish an explicit policy for each seeded role: immutable baseline or administrator-customizable.
2. For customizable roles, apply baseline grants only when creating the role; never reinsert removed grants for an existing role.
3. For immutable roles, enforce locked permissions in the role editor and clearly label them as system-managed; do not present removable toggles that are silently reversed.
4. Add isolated restart tests for Technician, Staff, HR, Manager and Admin. Include the critical case: remove `all_access` from a role_id-linked Admin role, restart initialization, and verify the chosen policy.
5. Ensure any permission restoration under an explicitly immutable policy is visible, audited and accompanied by token-version invalidation for all role holders.

This finding extends RT-10.1: the same seed-vs-customization conflict exists in both `ensureTechnicianRole()` and `ensureCoreRoles()`.


### RT-10.7 — Logout reports success even when server-side session revocation fails

**Severity: Medium — confirmed source behavior; exploitability depends on client/session handling**

Evidence: `authController.logout()` attempts to increment the user's `token_version`. If the database update throws, the controller catches and logs the error, then continues to clear the browser cookie and returns HTTP 200 with `Logged out successfully`. The server-side JWT revocation therefore is not guaranteed. The auth middleware correctly fails closed with 503 while shared DB state is unavailable, but after the database recovers, a previously issued token may still match the unchanged `token_version` and become usable again. This matters most for copied/stolen bearer tokens or sessions held by another client; clearing one browser cookie does not revoke those copies.

Required corrective design:
1. Do not report logout as fully successful unless the server-side version bump succeeds, or return a clearly distinguishable partial/failure response that tells clients server-side revocation could not be confirmed.
2. Keep local cookie clearing as best-effort client cleanup, but distinguish it from server-side revocation in response semantics and audit logs.
3. Consider a durable session-revocation record if logout must work independently of a transient user-row update failure.
4. Test DB failure during logout, then restore DB and replay the original token. The replay must remain invalid if logout returned success; otherwise logout must have returned an explicit failure/partial status and must not claim revocation.

Boundary: source inspection only; no production outage or token replay was performed.

## RT-11 — Support attachment storage integrity

### RT-11.1 — Support upload validates declared MIME, not file signature

**Severity: Medium — confirmed source behavior; practical impact depends on downstream consumers and deployment controls**

Evidence:
- server/routes/supportRoutes.js configures attachmentUpload with disk storage, 5 MiB per-file limit, one file per request, and a MIME allowlist for JPEG/PNG/WebP/GIF.
- The extension is selected from client-declared file.mimetype; the upload path does not inspect magic bytes or decode/re-encode the image.
- Shared server/middleware/uploadMiddleware.js implements imageSignatureMatches() and bounded Sharp decoding, but Support Ticket uploads do not use that middleware.
- Attachment retrieval derives response Content-Type from the stored filename extension and serves bytes inline with nosniff. This does not establish that the bytes are actually a valid image of that type.

Impact: a client can declare an allowed image MIME while sending different bytes. The server persists those bytes with an image extension and later serves them inline under the application's origin. nosniff reduces browser content-type guessing but does not replace server-side signature validation and safe image decoding. Do not claim a confirmed script-execution exploit from this source evidence alone.

Required corrective design:
1. Validate magic bytes against declared MIME before persistence; preferably decode and re-encode through a maintained image library with pixel and time limits.
2. Normalize output format and extension from validated/re-encoded result, not client MIME.
3. Reject malformed, polyglot or decoder-failing content; retain the 5 MiB bound and consider pixel/dimension limits.
4. Add tests using valid images, mismatched MIME/signature, truncated files, malformed images and oversized pixel dimensions.

### RT-11.2 — Upload-before-validation can leave orphaned files

**Severity: Medium — confirmed source behavior; orphan occurrence requires a failing request path**

Evidence:
- Both POST /tickets/:id/attachments and POST /tickets/:id/reports run handleAttachmentUpload before their controllers. Multer writes the file to disk before controller-level ticket status and database validation.
- addTicketAttachment() rejects terminal tickets after the file is already written. Its catch path returns a server error but does not remove req.file.path.
- submitWorkReport() starts a database transaction after checking ticket status and inserts report/attachment/event rows. Its catch path rolls back DB work but does not unlink the already-written upload.
- A failed DB insert, event insert or commit can therefore leave an unreferenced file in the upload directory. A terminal-ticket rejection can also leave a file without any attachment row.

Required corrective design:
1. Stage uploads outside the permanent attachment directory using generated names and restrictive permissions.
2. On every validation/authorization/DB/transaction failure, unlink the staged file in a finally-safe cleanup path.
3. Promote staged files only after the DB transaction succeeds, or use a durable two-phase/outbox design that can reconcile DB/file state after process crashes.
4. Add periodic orphan reconciliation based on DB references and a safe age threshold; never delete files solely because a DB query temporarily failed.
5. Preserve RT-06 atomicity requirements: lock ticket row, validate status inside transaction, and ensure attachment metadata and report/event state are consistent.

### RT-11.3 — Support attachment directory is not the public static upload directory

**Severity: Positive control / deployment caveat**

Evidence:
- Support files are written to server/uploads/ticket_attachments via path.join(__dirname, '..', 'uploads', 'ticket_attachments') from server/routes/supportRoutes.js.
- The /uploads static mount in server/middleware/index.js resolves to repository-root uploads via path.join(__dirname, '../../uploads').
- server/index.js documents that this is the only static upload mount and no second mount is present.
- Support attachment retrieval instead queries ticket_attachments, validates the generated filename pattern and sends the file through the authenticated API route.

Conclusion: the inspected Express static mount does not expose server/uploads/ticket_attachments; do not describe this as a confirmed public static bypass. The mismatch also means legacy direct /uploads/ticket_attachments/... paths are not served by this mount unless an external proxy/alias or separate deployment mapping exists (not inspected). The authenticated API route is the supported retrieval path in the inspected source.

Required controls:
- Keep the Support upload directory outside every public static root and verify reverse-proxy aliases in deployment configuration.
- Add a regression test that direct static URL access cannot retrieve a support attachment, while an authorized API request can.
- Ensure unauthorized, wrong-office and non-member requests cannot retrieve the file even with a guessed valid filename.

### RT-11.4 — Filename collision and storage exhaustion controls

**Severity: Low/Medium — hardening gap; no collision observed**

Evidence:
- Filename generation uses Date.now plus Math.random and a MIME-derived extension.
- This avoids trusting the client filename and makes guessing harder, but it is not a cryptographically strong identifier and does not use exclusive-create semantics. A collision is unlikely but not structurally impossible; verify Multer's overwrite behavior under collision before relying on uniqueness.
- The per-user attachment limiter is 20 requests per 15 minutes, and each request permits up to 5 MiB. This bounds one user's ordinary request burst but does not impose a global disk quota, total directory cap, retention/cleanup policy or cross-account aggregate storage limit.

Required corrective design:
1. Use cryptographically random identifiers and exclusive file creation; treat collision as a failed upload, never overwrite an existing file.
2. Add disk usage monitoring, capacity alerts, global storage quotas and operational cleanup/retention policy.
3. Track storage bytes by attachment category and detect files not referenced by DB rows.
4. Test concurrent uploads, forced filename collision, process crash, disk-full behavior and aggregate uploads across multiple users.

### RT-11 audit boundary

Static source review only. No upload payload was sent, no filesystem permissions or disk capacity were inspected, no reverse-proxy configuration was inspected, and no production file was accessed. The source review does not establish a live exploit or actual orphan-file count.


### RT-11.5 — Support attachment files are outside the documented files-backup include list

**Severity: High — confirmed source/configuration mismatch; actual production archive contents not inspected**

Evidence:
- Support uploads are written to APP_ROOT/server/uploads/ticket_attachments/ (from server/routes/supportRoutes.js, ATTACHMENTS_DIR resolves to server/uploads/ticket_attachments).
- server/scripts/office_files_backup.sh builds its include list with APP_ROOT/uploads, WhatsApp worker session/cache, server/reports, selected secrets, and encrypted MikroTik device config. It does not include APP_ROOT/server/uploads or server/uploads/ticket_attachments.
- docs/DB_BACKUP_RESTORE.md describes the files backup contents as uploads/, WhatsApp session, server/reports and secrets; it does not list server/uploads.
- PostgreSQL backup preserves ticket_attachments metadata rows, but does not contain the image bytes stored on the filesystem.

Impact: if production follows this checked-in backup script and no separate backup job covers server/uploads, a disaster restore can restore ticket and attachment metadata while the actual Support Ticket image files are absent. This can cause irreversible loss of work evidence and customer/technician photos after server or disk failure. Do not claim that production backups definitely omit the files until the generated archive and deployed cron are inspected.

Required corrective design:
1. Add server/uploads/ticket_attachments (or the complete server/uploads directory if that is the intended storage boundary) to the encrypted files backup include list.
2. Update docs/DB_BACKUP_RESTORE.md to list the exact included path and ensure backup verification checks that expected files are present.
3. Add a restore drill: create a synthetic ticket attachment, run the files backup, inspect archive members, restore to an isolated directory, and retrieve the image through the authenticated API in a test deployment.
4. Ensure file backup and DB backup consistency is addressed. At minimum, coordinate snapshots/backup windows or record a manifest; a DB row must not be treated as proof that its corresponding file was backed up.
5. Alert if expected attachment directory exists but is missing from the archive, and fail the backup job rather than silently producing a partial archive.

This is a separate finding from RT-11.3: the Support attachment directory being outside the public static root is a positive confidentiality control, but the same directory separation currently appears to exclude it from the checked-in files backup script.


## RT-12 — Lifecycle transitions, resolution state and destructive deletion semantics

### RT-12.1 — Reopening a ticket does not clear the active resolution note

**Severity: Medium — confirmed source-level stale-state defect**

Evidence:
- `updateTicket()` sets `resolved_at` and `closed_at` to NULL when the requested status is `reopened`.
- In the same UPDATE, `resolution_note=COALESCE(p.resolution_note,t.resolution_note)` retains the old note when the reopen request does not supply a new one.
- The terminal-state guard explicitly permits resolved/closed → reopened. The ordinary reopen path therefore clears solve timestamps but leaves the previous resolution text in the active ticket row.
- `revertSolvedTicket()` separately clears `resolution_note`, showing that the dedicated admin revert path and ordinary reopen path have different cleanup behavior.

Impact:
- A reopened ticket can display a prior resolution note as though it were the current resolution.
- If the ticket is resolved again without a new resolution note, the previous cycle's note remains attached to the new resolved state.
- This makes the ticket's current state internally inconsistent: timestamps describe a new lifecycle cycle while the resolution text may belong to an earlier cycle.

Required corrective design:
1. Define whether `resolution_note` represents only the current resolution or the latest historical resolution.
2. If it is current-state data, clear it atomically on every transition to `reopened`; preserve prior notes in immutable lifecycle events/history before clearing.
3. If it is intentionally a latest-resolution summary, label it as historical and store each resolution cycle separately rather than implying it belongs to the current cycle.
4. Apply the same semantics to normal reopen, admin revert and any future reopen endpoint.

### RT-12.2 — Reopening cancelled tickets is excluded from reopen_count

**Severity: Low — metric semantics require an explicit policy**

Evidence:
- `shouldIncrementReopen` is true when `newStatus === 'reopened'` and the previous status is neither `reopened` nor `cancelled`.
- Consequently, resolved/closed → reopened increments `reopen_count`, but cancelled → reopened does not.
- The cancelled-ticket reopen path has its own duplicate-active-ticket guard and then follows the shared status update.

Impact:
- The counter does not represent every transition into `reopened`; it represents a narrower subset that excludes cancellation reversals.
- Any dashboard, SLA or operational metric interpreting this field as total reopen count will undercount tickets reopened after cancellation.

Required decision:
1. Decide whether cancellation reversal is a reopen for reporting purposes.
2. Document the chosen definition beside the field and in reports.
3. If all transitions into `reopened` should count, increment for cancelled → reopened too; if not, use a more precise metric name or separate counter.
4. Add tests for resolved → reopened, closed → reopened, cancelled → reopened and repeated status submissions.

### RT-12.3 — Ticket hard deletion cascades relational history; the API DELETE is only soft cancellation

**Severity: Medium — destructive database behavior / operational policy gap**

Evidence:
- `DELETE /tickets/:id` routes to `deleteTicket()`, which does not execute SQL DELETE. It validates a cancellation reason, changes status to `cancelled`, writes a status event with the reason in JSON metadata and returns “history preserved”.
- `support_ticket_events`, `support_ticket_comments`, `ticket_attachments`, `ticket_work_reports` and verification call attempts have ticket foreign keys configured with `ON DELETE CASCADE`.
- `ticket_attachments` stores filesystem paths separately from the relational rows. A database-level hard delete would cascade attachment metadata but does not itself remove corresponding filesystem bytes.

Impact:
- The application route currently preserves ticket history through cancellation; do not describe that route as hard deletion.
- A direct SQL/admin hard delete, future maintenance script or alternate endpoint can permanently erase the relational audit trail and attachment metadata.
- The associated physical files can become orphaned because PostgreSQL cascade cannot unlink filesystem objects.

Required controls:
1. Explicitly prohibit routine hard deletion of support tickets; use cancellation/archival with a reason.
2. Restrict production DB credentials and maintenance scripts so ordinary application/operator roles cannot hard-delete ticket rows.
3. If legal/privacy deletion is required, implement a separately authorized, audited retention workflow that coordinates relational deletion and file cleanup.
4. Before any hard-delete workflow, create and verify a recoverable backup; record the actor, reason, scope and affected child-row/file counts.
5. Test that normal DELETE API requests preserve events, comments, reports, verification records and attachment metadata; separately test the approved purge workflow in an isolated database/filesystem.

### RT-12 audit boundary

Static source review only. No production ticket was changed, cancelled, reopened or deleted. No production database rows, permissions, DB grants, backup archives or physical attachment files were inspected. The findings establish source behavior and schema policy, not the frequency of stale notes or any production hard-delete event.


## RT-13 — Customer identity and ticket snapshot consistency

### RT-13.1 — Ticket detail mixes historical snapshot with mutable live customer fields

**Severity: Medium — confirmed response-shape/data-consistency risk**

Evidence:
- `createTicket()` reads customer identity/network/contact fields from `network_customers` and stores that row as JSONB in `support_tickets.customer_snapshot`.
- `getTicket()` returns `t.*` (including the stored snapshot) but separately joins the current `network_customers` row and projects live `pppoe_username`, `package_profile`, VLAN/session fields, phone and address.
- Ticket list/dashboard queries also join current customer fields. By contrast, parts of the notification path use `customer_snapshot` values, including the snapshot phone and network identifiers.
- MikroTik sync updates the existing `network_customers` row in place for a matching `(router_id, pppoe_username)`, including live service, package, IP, online/disabled, parsed comment, VLAN/session and non-manual contact fields. Manual phone/address overrides are preserved by the sync upsert.

Impact:
- A ticket's historical snapshot can differ from the live fields returned alongside it. A customer contact or service change after ticket creation can make the ticket UI show current values while notification or historical evidence still uses the creation-time snapshot.
- Different screens/actions may therefore represent different points in time without an explicit “snapshot at ticket creation” versus “current customer record” distinction.
- This is not automatically wrong for operational status fields (online state, current IP/session); the defect is the absence of a consistent field-level contract for historical identity/contact/service evidence.

Required corrective design:
1. Define fields as either immutable-at-ticket-creation evidence or intentionally live operational context.
2. Keep immutable ticket evidence sourced from `customer_snapshot` (or normalized snapshot columns); expose current values under an explicit `current_customer` object with a captured `last_synced_at`.
3. Avoid returning ambiguous top-level live fields that silently shadow snapshot values. Use explicit names such as `customer_at_creation` and `current_customer`.
4. Ensure SMS/WhatsApp templates deliberately select the intended time version: creation-time contact vs current contact. Log which source/version was used without unnecessarily copying sensitive data into logs.
5. For manual contact correction, define whether it updates only the customer master, the current ticket snapshot, or both; preserve historical evidence and record who changed it and when.

### RT-13.2 — Ticket creation reads customer data before acquiring its row lock

**Severity: Medium — confirmed concurrency window**

Evidence:
- `createTicket()` first selects the customer row (including contact, PPPoE, package, network and snapshot fields) before beginning the transaction.
- It then begins a transaction and executes `SELECT id FROM network_customers WHERE id=$1 FOR UPDATE`.
- After the lock is acquired, the code does not re-select the customer row. It builds `customer_snapshot`, generated subject and notification fallback values from the earlier `customer.rows[0]`.
- `syncDevice()` updates customer rows inside its own transaction using `INSERT ... ON CONFLICT (router_id,pppoe_username) DO UPDATE`. Manual customer contact updates can also change the row.

Impact:
- If a sync or contact update commits after the initial read but before the ticket creation lock is acquired, ticket creation can proceed after waiting for the lock while still using stale values captured before the update.
- The ticket's snapshot and generated subject/notification inputs can therefore lag the customer row that exists at the moment the ticket is committed.
- The existing row lock protects the duplicate-active-ticket check against competing ticket creation; it does not refresh the already-read customer object.

Required corrective design:
1. Begin the transaction before reading the customer.
2. Read the complete customer row with `SELECT ... FOR UPDATE` once inside the transaction; use that locked row for validation, snapshot, subject and notification inputs.
3. Keep the active-ticket check and ticket insert in the same transaction, preserving the current duplicate-ticket serialization.
4. Add a concurrency test where a customer update commits while ticket creation is waiting for the row lock; the committed ticket snapshot must reflect the row version read after lock acquisition.
5. If locking the customer during the full create transaction is too contentious, use an explicit version/updated_at check and retry rather than silently accepting stale data.

### RT-13.3 — Customer foreign key prevents silent master-row deletion while tickets reference it

**Severity: Positive control — source-level schema behavior**

Evidence:
- `support_tickets.customer_id` references `network_customers(id)` without an `ON DELETE CASCADE` or `ON DELETE SET NULL` clause in the table definition.
- PostgreSQL's default NO ACTION behavior prevents deleting a referenced customer row while ticket rows still reference it, unless constraints are explicitly altered or deferred.

Conclusion:
- This is a useful referential-integrity safeguard against silently orphaning ticket-to-customer links.
- It does not provide a customer merge workflow, historical snapshot policy or proof that production constraints have not been changed by later migrations.

### RT-13 audit boundary

Static source review only. No production customer record, ticket, MikroTik router or sync run was accessed or modified. No production sync was triggered. No production database constraints or data drift were inspected. The concurrency window and mixed-version response behavior are established from checked-in source paths, not observed production incidents.


## RT-14 — Employee lifecycle and cross-module ownership integrity

### RT-14.1 — Employee transfer/deactivation leaves existing ticket assignments unchanged

**Severity: Medium — confirmed cross-module workflow gap**

Evidence:
- `employeeController.updateEmployee()` can change an employee's `work_location`; the update path writes the `users` row and profile history but does not reconcile `support_tickets.assigned_to` or `additional_technician_ids`.
- `toggleEmployeeStatus()` changes Active ↔ Inactive and increments `token_version`, revoking the employee's existing session, but does not inspect or reassign open support tickets.
- Support office scope is derived from the employee's current `users.work_location`.
- Ticket office is stored independently in `support_tickets.office_name`; office-scope middleware compares the ticket's stored office to the caller's current office.
- Ticket assignment validation checks that the selected user is active, but no transfer/deactivation hook is present in the inspected employee update/status paths.

Impact:
- After a branch transfer, an assigned technician may retain open tickets whose stored office is the previous branch. The technician's current office scope can deny access to those tickets, while the old branch still sees the assignment pointing to that technician.
- After deactivation, the assigned technician loses access, but the ticket remains assigned. Dashboard counts and operational queues can continue treating it as assigned work.
- This can create invisible/stale workload, delayed service and inaccurate assignment reporting. It is not evidence that all such tickets are currently stranded in production.

Required corrective design:
1. Add an explicit employee transfer/deactivation impact preview: count open tickets where the employee is primary or additional assignee, grouped by office/status.
2. Require a disposition for each affected ticket: keep with an authorized cross-branch exception, reassign to another active eligible technician, or unassign and return to an office queue.
3. Perform employee status/location change and ticket disposition in one transaction or a durable, retryable workflow with a visible pending state; do not silently update only the employee row.
4. Preserve historical assignment events and record old/new employee, old/new office, actor, reason and timestamp.
5. Revalidate primary and additional team membership against the resulting office policy. Do not rewrite historical ticket office snapshots merely because an employee moved.
6. Provide an exception report for pre-existing assignments and legacy/inactive technicians; test both primary and additional technician assignments.

### RT-14.2 — 3CX CDR auto-linking can ambiguously attach a call to the wrong handoff event

**Severity: Low/Medium — conditional matching ambiguity**

Evidence:
- `log3cxCallHandoff()` records a `call_handoff` event with customer phone, source and the caller's office-phone extension.
- `threecxCdrReceiver.ingestRecord()` searches handoff events using normalized dialed phone, extension (when present), and a ±2-minute window around CDR `started_at`.
- The query selects only one candidate using nearest timestamp and descending event ID as tie-breaker. It does not require a unique candidate or a provider-side handoff correlation token.
- Once matched, the event metadata is stamped with the CDR call ID and the `support_3cx_calls` row is linked to that event/ticket.

Impact:
- If the same extension makes multiple calls to the same number within the matching window (for example, a retry or two parallel handoffs), multiple candidate events may exist. Nearest-time matching is a heuristic, not proof that the CDR belongs to that exact ticket handoff.
- A wrong match can place the call outcome/duration against the wrong ticket event and link the CDR row to the wrong ticket. No production mis-link was observed.

Required corrective design:
1. Prefer a unique correlation token passed from dialer/handoff to CDR when the 3CX integration supports it.
2. If no token exists, detect multiple plausible candidates and mark the CDR as unmatched/ambiguous for review rather than silently choosing one.
3. Persist match method, candidate count, time delta and confidence; preserve raw CDR independently from ticket linkage.
4. Do not overwrite a prior different CDR association on a handoff event.
5. Test two same-number calls from one extension within ±2 minutes, duplicate CDR delivery, out-of-order CDR arrival, missing extension and timezone boundaries.

### RT-14.3 — Positive controls in employee and call-history linkage

- Employee deactivation increments `token_version` and evicts auth cache, so the inactive employee's existing session is revoked; the gap is the unhandled ticket workload, not session revocation.
- Ticket/event/report/verification actor foreign keys generally use `ON DELETE SET NULL`, preserving the parent business record while allowing actor identity to disappear if the user row is hard-deleted.
- Verification call attempts additionally snapshot caller name, employee ID, caller office, ticket office and zone at call time. This is stronger historical attribution than relying only on the mutable `users` row.
- 3CX CDR rows are unique on `(call_id, history_id)` and upserted, supporting idempotent duplicate delivery at the CDR-row level.

### RT-14 audit boundary

Static source review only. No employee was transferred or deactivated; no ticket was reassigned; no 3CX call or CDR was generated or modified. Production employee records, active ticket assignments, office-phone mappings, 3CX configuration and actual CDR traffic were not inspected. RT-14.2 describes a source-level ambiguity under concurrent/closely spaced calls, not a confirmed production mis-link.


## RT-15 — Support module performance and scalability

Static source review of the ticket, dashboard, technician register, verification analytics, MikroTik sync and live-status cache paths. No production query plans, row counts, timings, database settings or memory profiles were available.

### RT-15.1 — Multi-field wildcard ticket search has no matching search indexes in the checked-in support schema

**Severity: Medium — likely degradation as ticket/customer history grows**

Evidence:
- `listTickets()` supports broad `q` search across ticket number, subject, description, resolution note, complaint number, live PPPoE username, phone, address, raw MikroTik comment, multiple JSONB snapshot keys, category names and employee names.
- Search uses leading-wildcard patterns (`%term%`) with `ILIKE` across these fields.
- The checked-in support schema explicitly creates B-tree indexes for customer PPPoE username, phone, ticket status/created_at, customer/created_at and office_name; it does not define a `pg_trgm` GIN/GiST search index for the broad substring predicates.
- A normal B-tree index generally cannot accelerate arbitrary leading-wildcard substring matching. Expression/JSONB predicates and COALESCE expressions also need deliberate index/query design.
- Each list request executes a separate COUNT query and page-data query. The COUNT query repeats joins and the complete filter predicate.

Impact:
- Broad text search can degrade toward scanning many candidate ticket/customer rows as history grows.
- The count query can remain expensive even when only 10–50 page rows are returned.
- This is a source-level index/query mismatch, not a measured production slowdown.

Recommended direction:
1. Capture representative `EXPLAIN (ANALYZE, BUFFERS)` plans for default queue, office queue, phone, PPPoE, ticket number and broad search using anonymized production-like data.
2. Consider `pg_trgm` indexes only for fields with demonstrated search demand; avoid indiscriminately indexing every long text/JSONB field.
3. Split exact/prefix identifiers (ticket number, complaint number, normalized phone, PPPoE) from broad fuzzy text search so common lookups can use selective indexes.
4. If snapshot search is required, promote frequently searched immutable identifiers to normalized columns or targeted generated/expression indexes.
5. Measure COUNT cost separately; consider a product-approved approximate/deferred count or cursor-based continuation if exact totals dominate latency.

### RT-15.2 — Dashboard aggregates repeatedly scan ticket rows and use a non-sargable solved-date expression

**Severity: Medium — repeated cost on a frequently opened endpoint**

Evidence:
- `getDashboard()` launches six queries in parallel: status counts, overdue count, average first-response seconds, old-solved count, active categories and active technicians.
- The old-solved predicate wraps `closed_at`/`resolved_at` in `DATE(... AT TIME ZONE 'Asia/Dhaka')` and `COALESCE`; the checked-in support indexes do not include a matching expression index.
- Overdue aggregation filters by `due_at < NOW()` plus non-terminal status, but the checked-in support schema does not create a `due_at` index.
- Ticket list and dashboard office filters are combined with office scope, while the visible ticket indexes are single-purpose status/created_at and office_name indexes rather than a measured composite index for actual query shapes.
- The active technician and category lists are fetched on every dashboard request even though these reference datasets change much less frequently than ticket counts.

Impact:
- Each dashboard load performs multiple aggregates over the scoped ticket set; concurrent office users multiply that work.
- Old-solved and overdue counts may scan many rows when data volume increases.
- Reference list queries add repeatable but avoidable DB work.

Recommended direction:
1. Capture query plans before adding indexes.
2. Evaluate a partial index for active overdue tickets and a Dhaka solved-date expression/generated date column only if plans show benefit.
3. Evaluate composite indexes aligned to measured office/status/created_at and assigned_to/office/status query shapes; do not guess index order.
4. Cache category/technician reference lists briefly or load them separately from rapidly changing counters.
5. If aggregate load becomes material, maintain a transactional/event-driven summary table or periodic rollup with reconciliation, rather than recomputing every metric on every page load.

### RT-15.3 — Technician register repeats an expensive JSONB/LATERAL aggregation across four independent queries

**Severity: Medium — report cost grows with monthly ticket volume**

Evidence:
- `buildReportQuery()` creates a `ticket_base` CTE with a per-ticket `LEFT JOIN LATERAL` that expands `additional_technician_ids` through `jsonb_array_elements_text`, unions the primary assignee, joins users, and aggregates names/IDs.
- The same CTE text is embedded independently into count, summary, grouping and page-row SQL.
- `getTechnicianSupportRegister()` executes all four queries concurrently with `Promise.all`.
- The grouping query expands technician arrays again with `LATERAL unnest` and uses `COUNT(DISTINCT ticket_id)`.
- The report is month-bounded, which is a useful guard, but a high-volume month can still make the four independent scans and per-ticket JSONB work expensive.

Impact:
- One user report request may perform four full monthly ticket-base computations concurrently.
- Concurrent report users can multiply CPU, memory and DB connection demand.
- CTE reuse inside one SQL statement does not mean these four separate SQL statements share a computed result.

Recommended direction:
1. Profile each of the four queries independently with realistic month volumes.
2. Consider a normalized ticket-technician assignment table with `(ticket_id, user_id, assignment_type, assigned_at)` and suitable indexes, retaining JSONB only as a compatibility projection during migration.
3. Alternatively build a bounded monthly report staging/summary dataset, refreshed with explicit freshness and reconciliation rules.
4. Consider one SQL statement with shared base rows if plans demonstrate that it reduces repeated work; avoid assuming a CTE is materialized or cached.
5. Cap report concurrency separately from interactive ticket operations.

### RT-15.4 — Verification queue/report computes several per-ticket LATERAL aggregates before paging

**Severity: Medium — potentially expensive as historical attempts/revisions accumulate**

Evidence:
- `buildBaseCte()` joins every eligible ticket to a latest-attempt LATERAL query, an attempt-count LATERAL aggregate and a revision-count LATERAL aggregate.
- Filtering, summary counts, category summaries and target counts are then derived from the eligible/classified rows.
- Only the detailed attempt-history JSON aggregation is deliberately performed after selecting page targets in report mode.
- Supporting indexes exist for attempt `(ticket_id, started_at DESC, id DESC)`, caller/time and revision `(ticket_id, archived_at DESC)`; these are positive controls.
- Queue mode also derives office options and category aggregates from classified eligible rows.

Impact:
- The indexes help each per-ticket lookup, but a large eligible ticket set still causes many index probes and repeated aggregation work before the final page is returned.
- High historical attempt/revision counts and broad date/office filters can increase CPU and random I/O.

Recommended direction:
1. Verify plans for queue mode and report mode separately; their CTE and aggregate costs differ.
2. Consider precomputed per-ticket verification counters/latest-attempt projection updated transactionally when an attempt/revision changes.
3. Preserve a reconciliation query so denormalized counters can be repaired.
4. Keep full attempt history page-scoped; never aggregate all attempt notes into the queue payload.
5. Benchmark first-page, deep-page, no-date and maximum-range filters independently.

### RT-15.5 — Live-status in-memory caches retain expired customer entries indefinitely

**Severity: Medium — process memory can grow with distinct customer lookups**

Evidence:
- `supportLiveStatusController.js` stores customer responses in module-level `liveCache` and per-user request timestamps in `userStamps`.
- Cache reads enforce a 90-second TTL, but expired entries are not periodically deleted or evicted; they remain until the same key is requested and overwritten.
- `userStamps` prunes timestamps only when that same user makes another request. User keys that are no longer active remain in the map.
- Cache/in-flight coalescing is process-local and has no maximum entry count or LRU policy.

Impact:
- A long-lived API process that sees many distinct customers can retain expired payloads indefinitely.
- The map is not bounded by TTL alone; TTL controls freshness, not memory reclamation.
- This is a source-level memory-retention risk, not an observed out-of-memory incident.

Recommended direction:
1. Add bounded LRU/TTL eviction or a periodic sweep that removes expired entries.
2. Bound per-user throttle-map cardinality and remove idle keys safely.
3. Expose cache size, eviction count, hit/miss rate and in-flight count as metrics.
4. If the app runs multiple processes/instances, document that this cache is per-process and decide whether shared caching is actually needed; do not introduce Redis solely without measured need.

### RT-15.6 — MikroTik full sync has unbounded router-level parallelism and no visible per-router overlap guard

**Severity: Medium — load amplification during manual/repeated syncs**

Evidence:
- `syncConfiguredDevices()` uses `Promise.allSettled(devices.map(...))`, starting every configured router sync concurrently.
- Each device fetches secrets and active sessions concurrently, with additional session/VLAN lookups in the service path.
- `syncDevice()` then opens one DB transaction for the full router result and writes records in batches of 50; the transaction is not committed per batch.
- The inspected sync service has no in-process or database-backed lock preventing two requests from syncing the same router simultaneously.
- The API exposes both all-router sync and per-router sync endpoints.

Impact:
- As router count grows, remote API calls and DB transactions scale with all configured routers at once.
- Repeated clicks or overlapping scheduled/manual requests can duplicate expensive router reads and concurrent upsert work for the same router.
- One large router sync holds a transaction open across all 50-row batches; longer runs can increase lock/WAL pressure.
- No production overlap, lock contention or connection exhaustion was measured.

Recommended direction:
1. Add a per-router single-flight/advisory lock with an explicit busy response and stale-lock recovery.
2. Bound router sync concurrency (small configurable worker pool) rather than launching every router at once.
3. Keep batch atomicity requirements explicit; if chunk commits are introduced, design checkpoint/resume and partial-sync visibility first.
4. Record rows/sec, fetch duration, transaction duration, lock waits, failures and overlapping-run rejections.
5. Preserve the user's legitimate bulk assignment workflow; these sync controls are unrelated to SMS throttling.

### RT-15.7 — Offset pagination becomes increasingly expensive for deep history pages

**Severity: Low/Medium — depends on history volume and access pattern**

Evidence:
- Ticket list, technician register, verification queue/report and router inventory use `LIMIT/OFFSET`.
- Ticket list allows page size up to 200; technician register and verification paths also cap page size, but page numbers can still reach large offsets.
- Ticket list sorts by `created_at DESC, id DESC`; report/verification sorts by date plus ID.
- No keyset/cursor pagination path was identified in the reviewed endpoints.

Impact:
- PostgreSQL may need to walk and discard many earlier matching rows for deep pages.
- Deep history browsing can become slower even when page size remains small.

Recommended direction:
1. Keep offset pagination for shallow pages if measured performance is acceptable.
2. Add keyset pagination for high-volume chronological history using a stable composite cursor (timestamp/date + ID).
3. Keep deterministic tie-breaking and preserve office/status filters in cursor predicates.
4. Avoid changing API pagination semantics without checking all web/mobile clients.

### RT-15 audit boundary

Static source/schema review only. No production database connection, query plan, EXPLAIN ANALYZE, table statistics, row counts, index usage, PostgreSQL version/configuration, request concurrency, application heap profile, router sync, or live-status request was run. Index recommendations are hypotheses to validate against representative plans. No app code, database schema or production state was changed.


## RT-16 — Production failure, restart and recovery audit

**Scope:** static review of PostgreSQL pool configuration, ticket create/update side effects, SMS gateway client, WhatsApp database queue/worker protocol and MikroTik sync transaction. This section distinguishes source-confirmed behaviour from failure scenarios that still require isolated fault-injection tests. No production outage, worker kill, gateway request or router sync was performed.

### RT-16.1 — Database outage is bounded by timeouts, but business requests have no general retry/replay contract

**Severity: Medium — recovery and ambiguous-outcome gap**

Evidence:
- server/utilities/db.js configures a default pool maximum of 20, 10-second connection timeout, 15-second query timeout, 20-second PostgreSQL statement timeout, 30-second idle timeout and TCP keepalive.
- Startup database verification retries a small number of times with short backoff. A production keepalive ping is also enabled by default at 30-second intervals.
- The inspected ticket create/update paths use PostgreSQL transactions for core ticket state. A database failure before commit should roll back that transaction; the controller catch path attempts rollback.
- The inspected request handlers do not provide a general replay/idempotency contract for a request whose client timed out after the database may already have committed.
- WhatsApp queue table initialization is best-effort and logs initialization failure; it does not make API startup wait for successful queue-table initialization. Ticket WhatsApp enqueue catches/logs errors and deliberately fails soft.

Impact:
- During a roughly 30-second database outage, requests can fail at pool connection/query/statement timeouts. The exact response time depends on whether a request is waiting for a pool connection, running a query or holding a transaction.
- Core ticket transaction atomicity is a positive control, but a lost HTTP response after commit can leave the caller uncertain whether the operation succeeded.
- A WhatsApp queue-table initialization/DB failure can result in a ticket being committed while its WhatsApp notification is silently not queued (error is logged, not returned as a durable pending delivery).
- No evidence here proves the production outage duration or actual request behaviour; environment overrides can change the defaults.

Recommended direction:
1. Define per-operation outcomes: definitely-not-committed, committed, or unknown; do not blindly retry unknown outcomes.
2. Add request idempotency keys for ticket creation and other non-repeatable writes, persisted with the transaction and scoped to actor/operation.
3. Make readiness report database and required queue-schema readiness separately from liveness; avoid accepting work that depends on unavailable durable infrastructure without a clear response.
4. Surface queue enqueue failure as an observable delivery state, even when ticket creation itself must remain successful.
5. Test pool saturation, DB down before BEGIN, DB loss mid-transaction, commit success followed by lost response, and recovery while requests are still in flight.

### RT-16.2 — SMS send has an ambiguous-timeout duplicate window and no durable support-notification outbox

**Severity: High — paid external side effect can be lost or duplicated**

Evidence:
- createTicket() commits the ticket and its events, then starts an unawaited asynchronous SMS/WhatsApp notification path. The ticket transaction does not include a durable SMS outbox row.
- updateTicket() commits the ticket change, then starts an unawaited asynchronous notification path for assignment/status changes.
- server/utilities/smsService.js creates a fresh csms_id from current time plus Math.random() for each call. It does not derive the provider ID from a stable ticket/event/recipient identity.
- The SMS request has a 15-second timeout. On timeout or connection error, the client resolves with success=false; the code cannot distinguish “provider never accepted” from “provider accepted but response was lost”.
- Support auto-notification logs are written after the provider call. logSms() catches database errors and only logs them; its reference_id argument is not persisted in the inspected sms_logs insert.
- Manual sendSmsPortal() sends first and inserts the SMS log afterwards. If the provider accepted the SMS but the subsequent DB insert fails, the API can return an error even though the paid external side effect may have happened.
- There is no inspected stable event-level idempotency key or provider reconciliation state for support SMS.

Impact:
- Process restart after ticket commit but before the detached notification finishes can lose the SMS notification; there is no durable SMS job to replay.
- Provider acceptance followed by timeout/response loss, then a human or system retry, can send a duplicate because the retry generates a new csms_id.
- A log-write failure can leave an SMS with no corresponding local audit row.
- The risk is not solved by adding a low per-user rate limit. The owner's sequential individual ticket-assignment workflow is legitimate and must remain usable.

Recommended direction:
1. Add a transactional outbox row in the same transaction as the ticket/event change, with stable event ID, channel, recipient snapshot, message/template version and delivery state.
2. Dispatch outbox records asynchronously with stable idempotency identity; persist provider request ID, provider response, attempt count and timestamps.
3. Treat timeout as UNKNOWN delivery, not definite failure. Reconcile by provider ID/status where supported before retrying; if the provider offers no lookup/idempotency guarantee, expose the ambiguous state for controlled operator handling.
4. Keep manual SMS and automatic ticket notifications distinguishable while sharing delivery observability.
5. Preserve repeated legitimate assignment throughput. Use queue-aware throughput, retry backoff, global spend/balance alerts and explicit exception/approval policy—not a generic low per-user cap.
6. Test provider accepted + response dropped, provider rejected, timeout before acceptance, DB log failure after accepted send, and API response lost after successful send.

### RT-16.3 — WhatsApp queue survives process restart, but delivery is at-least-once around the send/ack boundary

**Severity: Medium/High — duplicate group/customer messages after worker crash**

Positive controls:
- whatsapp_worker_jobs is PostgreSQL-backed, so queued pending jobs are not held only in worker memory.
- Jobs are claimed with FOR UPDATE SKIP LOCKED, increment attempts, and move to processing.
- The worker has separate support and leave queue polling lanes.
- The portal reclaims jobs whose updated_at is older than 10 minutes; the worker heartbeat/state is also persisted.
- Ordinary worker exceptions are reported to the portal with retry=false, moving the job to failed rather than creating an uncontrolled immediate retry loop.

Evidence of the delivery ambiguity:
- whatsapp-worker/server.js calls processJob(job) first and only afterwards calls the portal /complete endpoint.
- A send_text job sends through WhatsApp before this completion acknowledgement. If the message is accepted by WhatsApp and the worker/process/network fails before the completion update, the database row remains processing.
- After 10 minutes, reclaimStaleJobs() moves that row back to pending, so a later worker can send the same message again.
- The stale reclaim path does not check the configured MAX_JOB_ATTEMPTS; that cap is applied only when markJobFailed(..., retry=true) is used. The inspected worker reports ordinary failures with retry=false. Repeated crash/reclaim cycles can therefore exceed the apparent five-attempt cap.
- The completion endpoint updates by job ID and processing status; no provider-side deduplication key or message identity is passed to WhatsApp in the inspected send path.

Impact:
- The durable queue prevents simple loss of pending jobs on restart, but it does not provide exactly-once delivery.
- The send-then-ack crash window can produce duplicate WhatsApp messages.
- Repeated crashes can keep reclaiming the same job beyond the nominal retry cap.
- A job that throws a normal processing error is marked failed (not automatically retried), so transient WhatsApp errors can instead require explicit operational retry.

Recommended direction:
1. Document the actual guarantee as at-least-once delivery unless provider-level idempotency is introduced.
2. Persist a stable notification/event ID in every job and include it in message metadata where useful; maintain a delivery ledger and operator-visible duplicate/ambiguous state.
3. Apply a bounded attempt policy to stale reclaim as well as explicit retries, with backoff and a dead-letter state.
4. Add worker lease/heartbeat ownership so an old worker cannot acknowledge or overwrite a job after a newer lease has been issued.
5. Test crash before send, crash during send, send accepted then worker killed before complete, completion API unavailable, DB unavailable during acknowledgement, stale reclaim at the boundary, and repeated crash cycles.
6. Keep support and leave queue isolation; do not let a slow leave job block support notifications.

### RT-16.4 — MikroTik REST active-session lookup failure can falsely mark every synced customer offline

**Severity: High — customer operational state can be corrupted by a partial upstream response**

Evidence:
- In server/services/mikrotikSupportService.js, the REST-protocol path fetches PPP secrets and active sessions in parallel.
- A non-OK secrets response throws and fails the router sync.
- A non-OK active-session response is instead converted to an empty array (activeRes.ok ? await activeRes.json() : []).
- The service then builds an empty active-name set and maps every returned secret to online=false.
- syncDevice() writes those values into network_customers.is_online and updates last_synced_at, then marks the router sync completed.
- By contrast, the API-protocol path treats active-session lookup failure as a rejected Promise, so the entire sync fails rather than declaring everyone offline.

Impact:
- A temporary permission error, router API failure or transient HTTP error on only the active-session endpoint can make every customer on that router appear offline even though PPP secrets were retrieved successfully.
- This is not a partial database transaction: the database transaction can successfully and atomically commit incorrect online-state values.
- The API and REST protocol paths currently have different failure semantics.

Recommended direction:
1. Treat required active-session lookup failure as a failed/degraded sync; do not convert unknown state to false.
2. If stale online state is intentionally retained, persist an explicit freshness/status field and do not advance the online-state freshness timestamp as if the lookup succeeded.
3. Separate offline from status unknown / last lookup failed in the customer model and UI.
4. Add protocol-parity tests for non-OK, timeout, malformed JSON and empty-but-valid active-session responses.
5. Add a guardrail: if a sync would change an implausibly large share of a router's customers from online to offline, require a second successful lookup or mark the run degraded instead of silently publishing it.

### RT-16.5 — MikroTik customer writes are atomic per router, but a process crash can strand sync-run status

**Severity: Medium — audit trail can disagree with committed customer state**

Positive control:
- syncDevice() fetches router data before opening the customer-write transaction.
- It writes all customer batches (50 rows per SQL statement) inside one PostgreSQL transaction and commits only after every batch succeeds. A thrown DB error triggers rollback. The batches are not independently committed.
- This is a useful all-or-nothing boundary for each router's customer upsert.

Evidence:
- The mikrotik_sync_runs row is inserted with status running before remote fetch begins.
- The status changes to completed only after the customer transaction commits and a separate pool query succeeds.
- Failure handling marks the run failed, but that catch block cannot execute after abrupt process termination, host crash or SIGKILL.
- No stale-running-run reconciler was identified in the inspected service.

Impact:
- A crash before customer transaction commit should leave customer changes rolled back but may leave the sync-run row permanently running.
- A crash after customer transaction commit but before the separate completion update can leave customer data updated while the run still appears running.
- Operators cannot reliably infer whether customer data committed from the run status alone.

Recommended direction:
1. Add a stale-run reconciler using started/heartbeat time and an explicit outcome such as interrupted_unknown; do not label it failed if commit outcome cannot be established.
2. Link the customer transaction and run completion in one transaction where practical, or persist a clear commit marker atomically with the customer writes.
3. Store per-router fetched time, successful active-session freshness and record counts separately.
4. Test process death before transaction, during batch writes, immediately after commit and before run-status update.

### RT-16.6 — Ticket creation prevents concurrent unresolved duplicates, but retrying a committed request is not idempotent

**Severity: Medium — client can receive conflict after a successful but unacknowledged create**

Evidence:
- createTicket() locks the customer row, checks for an unresolved ticket and inserts the ticket/events within one transaction.
- The existing regression test verifies that the active-ticket lookup occurs after the customer lock and that the insert is skipped when an unresolved ticket exists.
- There is no inspected client-supplied idempotency key or persisted request-result mapping for ticket creation.

Impact:
- The customer lock is a strong duplicate-open-ticket safeguard.
- However, if the first create commits and its HTTP response is lost, retrying the same request returns a conflict because the first ticket is now unresolved. It does not return the already-created ticket as the result of the original request.
- This is not duplicate ticket creation; it is an ambiguous client outcome and retry UX gap.

Recommended direction:
1. Preserve the customer lock and unresolved-ticket rule.
2. Add a request idempotency key with actor, operation and payload hash; return the original ticket for a replay of the same request.
3. Reject reuse of the same key with a different payload.
4. Test concurrent identical requests, response loss after commit, retry after commit and key expiry/retention.

### RT-16 audit boundary

Static repository review only. No PostgreSQL outage, 30-second network interruption, pool saturation, API restart, worker kill, SMS gateway request, WhatsApp delivery, router endpoint failure, sync crash, production job row or customer record was exercised. No production environment overrides, process supervisor state, deployed worker version, provider idempotency contract or provider delivery-reconciliation API was verified. The findings describe inspected source behaviour and testable failure scenarios, not observed production incidents.


## RT-17 — Security boundary and privilege-escalation audit

**Scope:** static review of RBAC role mutation routes/controllers, user permission override route/controller, permission resolution, employee role-change controls, and the internal WhatsApp worker API. This is not a live penetration test. No credentials were guessed, no user role or permission was changed, and no internal worker endpoint was called.

### RT-17.1 — Role management permission can grant organization-wide all-access without the actor holding all-access

**Severity: High — privilege escalation path in role administration**

Evidence:
- `server/routes/roleRoutes.js` gates role create/update/delete and role assignment with `requirePermission('permissions.manage')`; it does not require `system.all_access`.
- `server/controllers/roleController.js::saveRole()` accepts the caller-supplied role permission object and writes it to `roles.permissions`, then synchronizes normalized `role_permissions`. The controller does not reject `all_access` / `system.all_access` grants from an actor who lacks all-access.
- `server/controllers/roleController.js::assignRoleToUser()` resolves any existing role and assigns it to the target user, increments `token_version`, and does not perform the all-access-target / all-access-role checks found in the employee-controller path.
- The separate employee creation/update path explicitly checks `canGrantAllAccess(req.user)` before assigning a role whose JSON grants all-access. That protection is not mirrored in role save/assign.
- `permissionRegistry.resolvePermission()` treats `all_access` or `system.all_access` as a global permission bypass. `getEffectivePermissions()` loads normalized effective grants for role-linked users, so the exact exploitability depends on the live permission catalog containing the matching all-access permission entry and the actor being able to invoke role administration with `permissions.manage`.

Impact:
- If a non-all-access user has `permissions.manage`, and the all-access permission is represented in the normalized catalog, they may be able to add an all-access grant to a role and/or assign that role to another user. That user then receives the global permission bypass after token-version refresh.
- This is a source-confirmed missing controller-side authorization check; the live catalog contents, actual role grants and whether any non-all-access account currently has `permissions.manage` were not inspected. Therefore treat the exploit path as High priority to verify, not as a confirmed production compromise.
- A UI restriction is not a security boundary. The backend route and controller must enforce the actor's authority even for manually crafted requests.

Required corrective design:
1. Enforce a server-side invariant: only an actor with `system.all_access` may create, modify, assign or remove any role containing `all_access` / `system.all_access`.
2. Apply the same rule to user-level permission overrides; reject any direct attempt to grant global bypass unless actor has global bypass.
3. Make role update and role assignment authorization decisions against locked/current role and target-user rows inside the same transaction as the mutation.
4. Prevent non-all-access role managers from modifying a role that currently grants all-access, including removing its bypass or changing its name/permissions.
5. Audit actor, target role/user, old/new effective permission diff, and request ID; alert on any all-access grant.
6. Test direct API calls, not only the Manage Permissions UI.

### RT-17.2 — Internal WhatsApp worker API is a broad machine principal; queue and job ownership are not independently enforced

**Severity: Medium — blast radius if worker credential is exposed or a worker is misconfigured**

Positive controls:
- `/api/internal/whatsapp-worker` is mounted under the API route registry and is not anonymous: every route passes `requireWorkerApiKey`.
- The middleware rejects requests if the key is unset and compares SHA-256 digests with `crypto.timingSafeEqual`.
- The worker service sends the key in the `x-worker-api-key` header.
- The queue has separate `leave` and `support` lanes and the remote worker polls them independently.

Evidence:
- The same route-level worker key authorizes job polling, completion, failure and worker/session-state mutation.
- `getNextWorkerJob()` accepts a caller-selected `queue` query/body value. Both `leave` and `support` are valid queues; there is no per-key queue scope.
- `completeWorkerJob()` and `failWorkerJob()` accept a job ID and update any row in `processing` state. The queue records `worker_name`, but completion/failure does not verify that the supplied worker owns the current claim.
- `claimNextJob()` records `worker_name`, but does not issue a unique lease/token. A stale worker with the shared API key can complete/fail a job claimed by another worker if it knows or obtains the ID.
- The route has no explicit per-key rate limit or IP/network allowlist in the inspected route/controller. This does not bypass the API key, but it increases the impact of a leaked credential.
- The worker API key is a long-lived bearer secret: no request timestamp, nonce, signature, key ID, or replay window is checked in the route.

Impact:
- Anyone possessing the key can claim either queue, mutate worker state, and complete/fail any currently-processing job. This includes cross-lane access between support and leave notifications.
- If support and leave workers are intended to have different trust levels or run on separate hosts, the current shared credential and queue selector do not enforce that separation.
- The ownership gap also allows a delayed/stale worker to acknowledge a job after another worker has reclaimed it. A status-only guard prevents changes to already-finished jobs, but not stale-owner completion while the job is again processing.
- No evidence shows the key has leaked, the endpoint is internet-exposed, or separate trust domains currently exist. Deployment topology, reverse-proxy restrictions and actual secret rotation practices were not inspected.

Required corrective design:
1. Issue separate credentials/scopes for support and leave workers if they are separate trust domains; enforce queue authorization server-side, not only in worker configuration.
2. Generate a cryptographically random key, store it only in secret management, support rotation with a bounded overlap window, and never log it.
3. Add a per-claim random lease token or monotonically increasing lease generation; require it for complete/fail and reject stale owners.
4. Bind the claimed job to worker identity and queue; validate job type/queue combinations before processing.
5. Add network-level restriction where deployment permits, plus conservative per-key polling/state-update limits and audit logs.
6. Test key missing/invalid, wrong queue, support key polling leave queue, wrong worker completion, stale lease completion, replayed completion/fail, and credential rotation.

### RT-17.3 — Authentication and permission-resolution controls verified as positive controls

The inspected source contains several meaningful protections:
- JWT verification pins HS256 and requires a configured secret.
- Token version is checked against the shared database; normal requests fail closed with 503 when shared auth state is unavailable.
- Read hot-cache requests still re-check current token version and account status in PostgreSQL; write requests require fresh authentication resolution.
- Permission changes and role updates increment token versions; role update evicts local caches after commit.
- Explicit user-level denies remove legacy default grants.
- Custom users with `role_id` do not receive a name-based Super Admin bypass; Master Admin identity is separately tied to reserved employee ID `SN-01`.
- Employee update blocks assigning `SN-01` to a different employee ID and prevents ordinary managers from changing all-access users' security settings.
- Worker API key comparison uses constant-time digest comparison.

These controls reduce common stale-session and role-name bypass risks. They do not compensate for the role-administration authorization gap in RT-17.1 or the worker ownership gap in RT-17.2.

### RT-17 audit boundary

Static source review against repository `main` at commit `747c9c8ce3c6dbc865664e8f8a241532a76f1295). The documentation branch is separate. No production users, roles, permission catalog rows, permission overrides, JWTs, API keys, worker host/network rules, reverse-proxy configuration or audit logs were queried. No privilege-escalation request or worker API request was executed. The all-access role path depends on live catalog mapping and grants and must be verified in a controlled staging environment before claiming exploitability in production.


## RT-18 — Whole-application API authorization audit (in progress)

### RT-18.1 — Attendance API exposes privileged operations to any authenticated employee

**Severity: High — source-confirmed authorization gap.**

**Evidence reviewed (repository `main`, commit `747c9c8ce3c6dbc865664e8f8a241532a76f1295`):**
- `server/routes/index.js` mounts `attendanceRoutes.js` at `/attendance`.
- `server/routes/attendanceRoutes.js` applies `router.use(requireAuth)`, but the route handlers for daily summary, monthly matrix, raw punch logs, remote door unlock, device list/create/update/delete, device command, and manual attendance adjustment have no permission middleware.
- `server/controllers/attendanceController.js` confirms these handlers do not perform equivalent permission checks:
  - `getDailySummary` and `getMonthlyMatrix` query all active employees, with optional caller-selected filters but no caller authorization or office scope.
  - `getRawLogs` returns punch/device logs and employee identifiers without permission or office scope.
  - `adjustAttendance` accepts a caller-supplied `userId` and writes attendance for that user; `req.user.id` is only recorded as `adjusted_by`, not used to authorize the target.
  - `remoteDoorUnlock` queues an unconditional door-open command.
  - `sendDeviceCommand` queues `UNLOCK_DOOR`, `REBOOT`, `CHECK`, or `SYNC_USERS` for a caller-supplied device serial.
  - `addDevice`, `updateDeviceConfig`, and `deleteDevice` mutate biometric device inventory/configuration.
- In contrast, `getLateApprovals` and `approveLateArrival` perform designated-approver/global-permission checks, while `getMyAttendance` and `submitLateReason` scope records to `req.user.id`. These controls show that authorization was implemented selectively, not uniformly.

**Impact:** any authenticated employee who can reach these routes may be able to read organization-wide attendance/punch data, alter another employee's attendance, or queue physical access/device commands. This is a server-side authorization gap, not merely a frontend visibility issue. Exact production reachability, employee account exposure, and biometric device connectivity were not tested; no live command or attendance update was attempted.

**Required remediation design:**
1. Define distinct capabilities for attendance self-service, attendance reporting, raw biometric log access, attendance adjustment, biometric device administration, and physical access commands. Do not grant all operations through one broad attendance permission.
2. Enforce each capability on the server route and, for sensitive writes, repeat the check in the controller/service boundary so alternate invocation paths cannot bypass it.
3. Restrict adjustment targets by explicit role/office policy; never infer authority from a supplied `userId`. Require reason, actor, before/after values, and immutable audit event.
4. Restrict door unlock and device commands to a small dedicated capability; validate device identity/allowlist, command type, office/site, and record command outcome.
5. Apply office scope to daily/monthly summaries and raw logs where the business policy requires branch isolation. Mask biometric PIN and other unnecessary identifiers from ordinary attendance views.
6. Review frontend gates only after backend enforcement; UI checks are not security controls.

**Audit boundary:** static review only. No production employee permissions, role grants, biometric device, device command queue, attendance record, or branch policy was inspected. No request was sent to production and no device command was queued.

### RT-18.2 — Channel Partner Billing no-op permission middleware is dead code (not a live finding)

`server/routes/channelPartnerBillingRoutes.js` defines a local `requirePermission()` middleware that always calls `next()`. However, `server/routes/index.js` does not mount this router. The active `/channel-partners` route mounts `channelPartnerRoutes.js`, which imports the real permission middleware from `checkPermission`. This no-op remains a maintenance hazard if someone mounts the dead router later, but it is **not counted as a current exploitable route**. The older `docs/SECURITY_AUDIT.md` also records this distinction.

### RT-18 progress and remaining scope

This pass has completed the Attendance route/controller review and checked the channel-partner billing false positive. Employee, leave, assets, procurement, partner portal, and other route families still require endpoint-by-endpoint authorization and object-scope review. Absence of a route-level permission is not automatically a finding where a controller applies an equivalent server-side check; every route must be traced before classification.


### RT-18.3 — Additional sampled modules: controls and unresolved scope policy

The following modules were sampled after RT-18.1. No additional confirmed authorization bypass is recorded from this limited pass; the notes below are controls/policy questions, not a claim that every endpoint has been exhaustively tested.

- **Employee profiles:** `getEmployeeById` allows self or `users.edit.any`; non-self NID/address fields are masked unless the actor has `users.manage`. Profile-history reads separately require self, user-management, or profile-edit permission. Update paths separately gate editing others, work-location changes, privilege changes and all-access role assignment. This is a positive control; test all route methods and file-upload side effects before closing the module.
- **Leave:** status changes re-check global leave-management or designated primary/final approver against the target employee; self-approval is blocked. Early-return/end-date changes also re-check target approver relationship, reject self-edit, and only allow shortening an already approved leave. `my-leaves` and leave submission query by authenticated user ID. This is a positive control, subject to race/transaction and group-application regression testing.
- **Assets:** route and controller both check `assets.view` / `assets.manage`. However, the asset model has office IDs while list/detail/mutation authorization is not visibly restricted to the caller's office; the caller may query an `office_id` filter or target any asset ID if granted the global asset permission. Whether `assets.view/manage` are intentionally organization-wide or should be branch-scoped is an explicit policy decision, not yet a confirmed vulnerability. Confirm role grants and the intended Central Store / Branch Store operating model before changing scope.
- **Procurement:** route and controller both require `procurement.manage`; status values are allowlisted and transitions validated against a state map, with compare-and-set update. The current model appears organization-wide; branch purchasing restrictions need an explicit policy decision if procurement is to be segmented by office.
- **Partner portal:** separate `partner_token` auth realm loads the reseller from token subject, checks active status and token_version, and partner invoice/payment/commission queries use `req.reseller.id` rather than trusting a reseller ID from the request. This is a positive object-isolation pattern for the sampled self-service reads.
- **Channel partner office-side financial routes:** route permissions such as `billing.generate_bill` and `billing.logs.view` are real permission middleware, unlike the unmounted legacy file. Several routes accept `:resellerId`; confirm whether those permissions are intended to be global across all resellers or whether an additional reseller/office ownership scope is required. No production grants were inspected.

The RT-18 review remains open until all mounted route families and their object IDs are traced. Do not infer branch policy from a UI filter or from the existence of an `office_id` column.


### RT-18.4 — Channel Partner financial route scope and pre-authorization metadata probes

**Review result: no confirmed cross-reseller IDOR in the sampled payment/product/reconciliation paths; one low-severity authorization-order information leak and unresolved scope policy.**

**Evidence reviewed:** `server/routes/channelPartnerRoutes.js`, `server/controllers/channelPartnerController.js`, `server/controllers/channelProductController.js`, `server/utilities/channelPaymentWriter.js`, and `server/middleware/reconciliationLock.js` on current repository `main`.

**Positive ownership controls confirmed in source:**
- `writeChannelPayments()` validates every submitted user ID belongs to the URL reseller inside the same transaction before the first write; validates existing payment ownership; locks the financial month; and uses a reseller-qualified conflict update. Single and bulk payment routes both use this writer.
- Channel product usage writes lock the target month and verify the target channel user with `WHERE id = $1 AND reseller_id = $2 FOR UPDATE`. Product-usage imports build an owned-user set and reject rows outside it.
- Commission adjustment/finalize/unfinalize SQL qualifies commission log updates by both `id` and `reseller_id`. Commission payment verifies the commission log belongs to the URL reseller and rechecks it under transaction lock.
- Reconciliation detail, approval and report queries qualify both reconciliation ID and reseller ID. Legacy reconciliation middleware also checks that the reconciliation belongs to the URL reseller.
- Advance apply/dispute/reverse middleware verifies advance ownership against `:resellerId`; the manager receives the reseller ID for a second check.

**RT-18.4a — Low: object existence/lock-state checks run before financial permission checks.**
- Several route chains place `checkCurrentMonthLock`, `checkAdvanceOwnershipAndLock`, `checkOldReconScope`, `checkReconciliationModifiable`, or `checkCommissionMonthLock` before `canWriteFinancials` / `canReadFinancials`.
- These middleware query the database and can return distinct responses for missing IDs, foreign-reseller IDs, locked months, and existing pending records before the caller is rejected by the permission middleware.
- This does not grant financial data or mutation authority, but can disclose limited existence/ownership/workflow-state metadata and offers an enumeration oracle to an authenticated user without financial permission.
- **Recommendation:** put the relevant permission middleware before object-existence and lock-state middleware. Preserve in-transaction ownership and lock checks; route ordering is not a replacement for transactional enforcement. Normalize error responses where appropriate.
- **Severity:** Low (information disclosure / authorization-order hygiene), source-confirmed. No endpoint was called and no live record was enumerated.

**RT-18.4b — Reseller-level scope remains a business-policy question, not a confirmed IDOR.**
- Sampled office-side Channel Partner routes authorize using global capabilities such as `billing.generate_bill`, `billing.logs.view`, `billing.monthly_summary.view`, and `reseller.profile`. They accept a caller-selected `:resellerId` and do not appear to bind that ID to the employee's branch or a per-reseller assignment.
- SQL consistently scopes returned/mutated rows to the supplied reseller ID in the sampled functions. That prevents changing an object ID to cross-write a different reseller's child record, but it does not restrict which reseller an otherwise globally authorized employee may choose.
- The permission model may intentionally mean organization-wide finance access. Production role grants and the business rule for branch/reseller portfolio ownership were not inspected.
- **Decision required:** confirm whether each financial permission is global, branch-scoped, or limited to an assigned reseller portfolio. If scoped, derive authorized reseller IDs server-side and enforce them on every read, export, import and mutation; never trust a UI filter.
- **Severity:** policy gap / unclassified until intended access model and live grants are confirmed.

**RT-18.4c — Global product catalogue has cross-reseller impact by design.**
- `/products` and product import routes use `billing.generate_bill`; controller comments and queries treat `channel_products` as a global catalogue. Product create/update/import can therefore change shared product names/prices used by multiple resellers.
- This may be intentional central catalogue administration. Confirm whether ordinary billing operators should be able to modify shared catalogue pricing or whether a separate product-catalogue capability is required. Do not classify as a vulnerability without the intended policy.

**Audit boundary:** static source review only. No employee role grants, reseller portfolio assignments, production payment rows, commission rows, product catalogue records or reconciliation records were queried. No cross-reseller API request, payment write, product import or financial operation was executed. Existing test source was inspected, but the test suite was not run.


### RT-18.5 — Finance logs and invoice distribution authorization

**Review result: two source-confirmed high-priority authorization-boundary gaps in the office reseller finance API.**

**Evidence reviewed on current `main`:**
- `server/routes/resellerRoutes.js` (blob `0bcb5671731042458765e352f899c2af4f701fb7`)
- `server/controllers/reseller/billing.js` (blob `76c0d68e5f616586d06aeab1a18782f3ef260983`)
- `server/controllers/reseller/invoice.js` (blob `40eecfbcec9e6412ffc9ff378ff3cdd3a7409cfb`)
- `server/utilities/permissionRegistry.js` (blob `461b6a0fe947574b631f9778f29d2c36d908467c`)

**RT-18.5.1 — High: reseller directory permission grants broad financial log visibility.**
- `GET /billing-logs` accepts either `billing.logs.view` or `reseller.list`. `getBillingLogs()` applies a reseller predicate only when `req.params.resellerId` or `req.query.reseller_id` exists; the route has no reseller path parameter and the query parameter is optional. With no `reseller_id`, SQL has no WHERE clause and returns rows from all `billing_logs`, including amounts, descriptions and transaction metadata (`bl.*`).
- `GET /financial-audit-logs` accepts `billing.logs.view`, `reseller.list`, or `audit.system_logs.view`. `getFinancialAuditLogs()` likewise adds a reseller filter only when optional `req.query.reseller_id` is supplied; otherwise it selects all rows from `reseller_financial_audit_logs`, including actor, request payload, route, method, IP and financial change metadata (`SELECT *`).
- `permissionRegistry.js` maps `p_reseller_list` to `reseller.list` separately from `p_billing_logs` → `billing.logs.view`. This is not merely an alias for the financial permission.
- **Impact:** an employee granted reseller directory visibility, but not financial log visibility, can read organization-wide transaction and financial audit records by calling these endpoints without `reseller_id`. Exact production role grants were not inspected.
- **Recommendation:** remove `reseller.list` from both route gates. Require a dedicated financial-log permission for billing logs and a distinct audit permission for financial audit logs. If reseller-scoped access is required, derive allowed reseller IDs server-side and enforce them in SQL; do not rely on optional client filters. Replace `SELECT *` with explicit minimum columns and redact request payload/IP where not needed.
- **Severity:** High, source-confirmed route/controller authorization gap. Production exploitability depends on whether any live role has `reseller.list` without the stronger permission; that role matrix remains unverified.

**RT-18.5.2 — High: invoice-view permission also authorizes sending invoices to arbitrary email recipients.**
- `POST /invoice/by-bill/:billId/send-email` is gated by `billing.invoice.static_view` or `billing.invoice.view`, the same capability used for reading a static/dynamic invoice.
- `sendInvoiceEmailByBillId()` loads the bill by `billId`, constructs static and dynamic invoice links, accepts caller-provided `to_email`, optionally accepts an invoice snapshot attachment, and sends the email. The handler does not require a separate invoice-distribution permission or verify the recipient against a trusted reseller billing contact / approved recipient list.
- **Impact:** an employee whose intended capability is invoice viewing can cause any selected invoice to be distributed to an arbitrary external address. This is a data-exfiltration path even if the employee can already view the invoice in the UI.
- **Recommendation:** introduce a separate capability such as `billing.invoice.email` (or a tightly scoped distribution permission), enforce it server-side, and define recipient policy. Consider requiring an approved billing contact or explicit audited override. Log actor, bill/reseller, recipient, timestamp and attachment presence; avoid returning sensitive links to unauthorized callers. Apply the same review to `sendInvoiceEmailByReseller()`.
- **Severity:** High, source-confirmed. No email was sent and no live SMTP/provider was contacted.

**Positive controls / scope notes:**
- Partner self-service `GET /api/partner/invoice/:billId` is scoped by both bill ID and `req.reseller.id`; partner payment history, dashboard and commission history use the reseller identity from the partner token.
- Office-side reseller detail/lifetime reports use the supplied reseller ID in each relevant query, but their route permission is a global `billing.monthly_summary.view`; confirm whether that permission is intentionally organization-wide.
- Office-side `GET /invoice/by-bill/:billId` also selects by bill ID without a reseller ownership scope and is gated by global invoice-view permissions. This may be intended for central billing staff; if the permission is intended to be portfolio/branch scoped, it needs an authorization scope check as well.

**Audit boundary:** static source review only. No live role grants or reseller assignments were inspected. No financial log, audit log or invoice endpoint was called. No external email was sent. Existing tests were inspected but not executed. These findings do not establish that a specific production user currently has the required permission combination.


### RT-18.6 — Partner trend aggregation filter integrity

**Finding RT-18.6.1 — Medium: partner_type filter is not applied to headline monthly financial aggregates.**

Evidence on current `main`:
- `server/routes/resellerRoutes.js` maps `GET /partner-report/trends` to `billing.monthly_summary.view`.
- `server/controllers/reseller/partnerReport.js` (`getPartnerTrends`, lines 258–406; blob `895592124b0498e5c046cfe477fe0f3bf34d2dbf`) accepts `partner_type`.
- The `monthly_bills` aggregation sums every reseller for the selected date range; it does not join `resellers` or filter by `partner_type`.
- The `billing_logs` aggregation likewise sums every reseller for the selected date range, without reseller join/type filter.
- By contrast, the bandwidth aggregation applies `partner_type`, and the separate partner-type bill breakdown also applies it.
- The response assembles headline `projected`, `paid`, `discount`, `due`, `prev_due`, `product_charges`, and `bill_count` from the unfiltered all-reseller aggregates, while returning a filtered `bandwidth_by_type` and a filtered `partner_type_breakdown`.

**Impact:** requesting a specific partner category returns organization-wide financial trend totals mixed with category-filtered bandwidth and category breakdown data. This is a report correctness / information-scope inconsistency, not a demonstrated row-level invoice disclosure. Because the route uses the global `billing.monthly_summary.view` permission, whether the caller is entitled to organization-wide totals is a separate policy question; the mismatch remains incorrect when the UI presents the response as a partner-type-filtered report.

**Recommendation:** define whether headline trend values are intended to be global or category-filtered. If filtered, aggregate bills and logs through `monthly_bills.reseller_id` / `billing_logs.reseller_id` joined to `resellers` with the same normalized partner-type predicate, and keep parameters consistent. If global totals are intentional, rename/label them explicitly as organization-wide and avoid presenting them as filtered totals. Add parity tests comparing API totals to sums of the filtered detail rows for each partner type and the all-types view.

**Audit boundary:** static source review only. No report endpoint was called and no production figures were read. No test suite was executed. This finding does not establish actual user-visible production mismatch without checking the deployed code version and UI rendering.

**Additional policy checkpoint:** `GET /invoice/by-bill/:billId` accepts `billing.invoice.static_view` as an alternative to `billing.invoice.view`, while `getInvoiceByBillId()` returns invoice details plus payment/discount logs and retroactive-correction metadata. Confirm whether static-invoice viewers are intended to see these additional financial/audit fields. If not, split a minimal static invoice projection from the richer finance view; do not assume the permission name itself defines the policy.


### RT-18.7 — Employee directory, biometric identifiers and HR letter authorization

**Finding RT-18.7.1 — Medium: employee directory exposes every employee's biometric_pin to any authenticated caller.**

Evidence on current `main`:
- `server/routes/employeeRoutes.js` mounts `GET /` with `requireFreshAuth` and `authMiddleware`, but no employee-directory permission middleware.
- `server/controllers/employeeController.js` (`getEmployees`, blob `9d5bcee82020157ea61544eedd1fa855ca4ea40f`) selects `biometric_pin` in `baseCols` for both legacy and paginated responses.
- Both response paths call `maskEmployeeRow()`. That helper removes `password`, and for other employees viewed by non-managers masks `employee_id`, NID number and addresses; it does **not** remove `biometric_pin`.
- Therefore any authenticated user who can call the employee list can receive other employees' biometric PIN values. The exact downstream use of this field in the biometric device is not established by this source review, so severity is Medium pending confirmation of whether it is an enrollment identifier or an access credential.
- The separate `GET /:id` route is stricter: controller allows self or `users.edit.any`; it also leaves `biometric_pin` in the response for authorized profile readers. The broad list route is the main exposure path.

**Recommendation:** remove `biometric_pin` from directory projections entirely. If HR/device administrators need it, expose it through a dedicated capability and narrowly scoped endpoint; preferably avoid returning a reusable credential at all. Add an explicit safe response DTO/allowlist rather than relying on a growing denylist mask. Verify whether the device field is secret/authenticating material; if so, rotate affected values after checking access logs and deployed exposure window.

**Positive control — NID scan static-file gate:** `server/middleware/index.js` detects `nid-` uploads, forces fresh authentication, then invokes `nidAccess`. `server/middleware/nidAccess.js` allows `users.manage` or verifies the requested filename is the current user's own `nid_pic`; DB failure returns 503. This is a source-confirmed owner/manager gate for the static NID path. Profile photos and other non-`nid-` uploads remain public by design in the static mount; confirm no sensitive file is ever stored under an unprefixed name.

**RT-18.7.2 — Medium policy checkpoint: one letter-generation permission grants full salary-increment-letter CRUD and global read.**
- `server/routes/salaryIncrementRoutes.js` applies `requirePermission('appointment_letters.generate')` to every route: create, list, next numbers, get by ID, update and delete.
- `server/controllers/salaryIncrementController.js` lists all rows (including all creators) in `getMyLetters()`; despite the name, there is no `created_by = req.user.id` filter. Get/update/delete by ID have no per-record ownership check. `getLetterById()` and mutations return `form_data` / full row.
- Frontend `SalaryIncrementLetterGenerator.jsx` uses the same permission to show the full list and edit/delete actions. This appears to be the intended HR letter-management workflow, so it is not classified as a confirmed IDOR. However, the permission name implies generation only; confirm whether every holder is intended to view and alter every employee's salary increment letter. If not, split generate/view/manage permissions and add record ownership or HR scope checks.

**Audit boundary:** static source review only. No employee list, biometric terminal, NID image, HR letter or production API was accessed. No user roles or permission assignments were inspected; no tests were executed and no code or production state was changed.


### RT-18.8 — HR document family permission and ownership consistency

**Finding RT-18.8.1 — Medium policy checkpoint: shared HR-generation permission grants cross-creator read/update/delete across multiple document families, while termination letters are creator-scoped.**

Current main route/controller review:
- These routes use requirePermission('appointment_letters.generate') for every endpoint (create, list, next serial, get by ID, update, delete): appointment-letters, experience-certificates, no-dues-certificates, noc-letters, promotions, punishments and salary-increments.
- Their corresponding getMyLetters/getMyCertificates queries list all creators' records; ID lookups select by record ID alone; update/delete statements generally target record ID alone. The appointment-letter controller explicitly documents this global list as intentional for Super Admin / HR, so this is not classified as a confirmed IDOR without contrary policy evidence.
- In contrast, termination-letters uses a distinct termination_letters.generate permission and its controller filters list, get, update and delete by created_by = req.user.id. This is a meaningful scope difference inside the same HR document area.
- The permission key appointment_letters.generate is therefore not merely create-only in actual API behavior: for the document families above it also authorizes viewing, editing and deleting other employees' generated records.

**Impact / decision required:** a role designer may reasonably interpret “generate” as permission to create, not to view/edit/delete all records. The source shows the broader behavior is intentional at least for appointment letters, but does not establish the approved policy for every document family or current production grants. Do not label as an exploitable vulnerability until HR policy and live grants are verified.

**Recommendation:** define a document capability matrix by family: create, list, read full form data, update, delete, and whether scope is own-created, assigned employee, branch, or HR-wide. Split capabilities if needed (e.g. hr.documents.create, hr.documents.view_all, hr.documents.manage_all) and enforce scope in SQL for every ID operation. Consider soft-delete/audit for disciplinary, promotion, salary, termination and NOC documents. Rename “My” list handlers if they intentionally return all HR records. Preserve termination creator scoping if that is the intended model.

**Positive control — leave approval letter:** GET /api/approval/:id builds only approved leave data and then permits another employee's letter only to a legacy admin or a caller with leave.approvals.view; otherwise it requires ownership. The public render path requires a signed HS256 token bound to both purpose=approval-letter-public and the exact approval ID, with expiry. This is a stronger object-scope pattern to preserve.

**Audit boundary:** static route/controller/permission mapping only. No production role grants, HR policy, employee documents or letter records inspected; no APIs called, no tests executed, and no code/production state changed.


### RT-18.9 — ZKTeco biometric ADMS endpoint authentication and device identity

**Finding RT-18.9.1 — High: publicly mounted biometric device protocol endpoints trust caller-supplied serial number without device authentication.**

Evidence on current main:
- server/index.js applies general middleware, then mounts biometricRoutes directly at both `/` and `/api/biometric`; the standard device paths are therefore `/iclock/cdata`, `/iclock/getrequest`, `/iclock/devicecmd` (and `/api/biometric/iclock/...`). The global middleware stack does not itself authenticate every request.
- server/routes/biometricRoutes.js uses router.all for all three endpoints and attaches only raw body parsing where needed; no requireAuth, device secret, signature, nonce, or route-level IP allowlist is present in the route module.
- server/controllers/biometricPushController.js (blob 362d15aea93eea0bfdb4f3971b2144d4e07e6a91) accepts SN/sn directly from query string, defaults to UNKNOWN, and upserts biometric_devices by serial number. It does not verify the serial against a device secret or registered-device credential before processing.
- /iclock/cdata with table=attlog accepts caller-supplied PIN and timestamp, resolves PIN against users.biometric_pin OR users.employee_id, then inserts attendance_logs and triggers daily attendance recalculation. No authenticated device proof or per-device allowlist check is visible.
- /iclock/cdata with table=operlog or user accepts USER PIN/Name/Card payload and queues SET_USER commands for every other biometric device in biometric_devices. An unauthenticated caller can therefore reach a path that broadcasts caller-chosen user identity data into the device command queue.
- /iclock/getrequest uses caller-supplied SN to retrieve the next pending command for that serial and mark it sent. No device authentication is checked.
- /iclock/devicecmd accepts a command ID from body and updates biometric_device_commands by ID only; the update is not bound to the reporting SN or a device-specific claim/secret. A caller may forge command success/failure for a known command ID.
- Controller logs SN, query and first 300 bytes of payload to /tmp/zkteco_debug.log; attendance and user payloads may contain employee identifiers or personal data.

**Impact:** if these routes are reachable from an untrusted network, an attacker may forge attendance punches for a known employee PIN/employee ID, register/spoof a device serial, cause arbitrary user-sync commands to be queued to other terminals, poll a victim device's pending command using its serial, or falsify command execution status. This can undermine attendance integrity and physical access-device user synchronization. These are source-confirmed missing device-authentication controls; actual internet reachability/exploitability depends on reverse-proxy, firewall, VPN and network ACL configuration, none of which was inspected.

**Recommendation:** treat device serial as an identifier, never an authenticator. Enroll each terminal with a high-entropy per-device credential; authenticate every push/poll/ack request with HMAC or equivalent, timestamp/nonce replay protection and constant-time comparison. Bind command acknowledgements to both device identity and an issued per-command token. Allowlist registered active serials; reject unknown devices and unknown command acknowledgements. Put the device listener behind VPN/private network or explicit firewall allowlists as defense in depth, not as the sole identity control. Separate attendance ingestion from device administration/user-sync commands; audit every accepted punch and device command with verified device identity. Redact raw payload logging and protect/rotate any logs containing employee identifiers.

**Audit boundary:** source-only review. No biometric endpoint was called, no device serial or command was tested, no attendance row was inserted, and no device was contacted. No production firewall, reverse proxy, DNS exposure, VPN, device configuration, shared secret, or network ACL was inspected. Do not claim confirmed internet exposure or an actual attendance/device compromise.


### RT-18.10 — Leave reports and audit/system log authorization review

**Result: no new confirmed direct API authorization bypass found in this sampled group; three global-scope policy boundaries require explicit owner confirmation.**

Reviewed on current main:
- GET /api/reports/leave-summary: route requires auth + reports.view; controller repeats the same permission check. It returns all employee metadata (employee IDs/names) and approved leave summary records by default, with optional employee/date filters. This is consistent with an organization-wide reporting permission if that is the intended scope; no branch/employee scope is applied.
- GET /api/audit-logs: requires auth + audit.system_logs.view. Controller paginates and returns audit rows including request_body, response_body, IP address, user agent, route, actor and error metadata. The dedicated permission is a positive control, but this is highly sensitive access and should be reserved for a narrowly defined audit/security role. No branch scoping is applied.
- GET /api/system-logs: route requires audit.system_logs.view and controller additionally requires isSuperAdmin(req.user), then returns audit metadata, reseller financial audit fields, and app_errors including stack traces. The controller's Super Admin check is defense-in-depth. Note: permission-registry semantics for role_id-linked custom roles should be verified; do not assume a role merely named Super Admin gets bypass.
- GET /api/approval/:id: controller fetches only approved leave data, then permits cross-employee viewing only for legacy admin or leave.approvals.view; otherwise owner-only. Public render endpoint requires a signed HS256 token bound to exact approval ID and purpose. Positive control; no bypass identified in source reviewed.

**Policy checkpoints:** confirm reports.view is intentionally organization-wide; confirm audit.system_logs.view holders may see raw request/response bodies and network metadata; keep system log access restricted to intended Super Admin identities. If branch-level reporting is required, derive permitted office/employee IDs server-side rather than trusting optional query filters.

**Audit boundary:** static route/controller review only. No report, audit-log or system-log endpoint was called; no production role grants or records inspected; no tests run and no code/production state changed.


**RT-18.7 clarification after profile-route cross-check:** the same biometric_pin exposure also exists in GET /api/profile/:id. server/routes/profileRoutes.js requires fresh authentication; profileController.getUserProfile permits another employee's profile to users.manage, users.edit.any, p_employees or employees.view, and its explicit SELECT includes biometric_pin. The controller masks NID/address fields for non-managers but does not redact biometric_pin. Therefore this is not limited to the broad employee directory: any role allowed to view another employee's profile through those permissions also receives the field. Owner's own profile also contains it. Treat both employee list and profile response projections as affected paths.

**RT-18.8 scope addendum:** /department-changes also uses appointment_letters.generate for full CRUD and global cross-creator listing/ID operations. Include it in the HR document capability matrix alongside the other shared-permission families.

### RT-18.11 — Asset management office scope and employee-history object authorization

**Finding RT-18.11.1 — Medium policy checkpoint: asset view/manage permissions are organization-wide; caller-selected office_id is only a filter, not an authorization boundary.**

Evidence on current main:
- server/routes/assetManagementRoutes.js applies authMiddleware to the router and requires assets.view or assets.manage for reads; assets.manage for mutations.
- server/controllers/assetManagementController.js requireAssetAccess() checks only those global permission keys. listAssets() applies a caller-supplied office_id only when present; omitting it returns assets across all offices. getSummary() and getReports() aggregate all offices, vendors, stock, purchases and repairs. listMovements(), listStockItems() and related inventory endpoints also do not derive an office scope from req.user.
- Mutations such as create/update/delete/move asset are guarded by assets.manage, but the controller does not enforce that the target asset or destination office is within the caller's assigned branch. Thus a user granted assets.manage can manage assets across offices through direct API calls.

**Impact / policy decision:** this is not a confirmed IDOR if assets.view/assets.manage are intentionally central-office, organization-wide permissions. If branch store operators are expected to see/manage only their branch, current controller behavior does not enforce that boundary; a caller can omit office_id or submit another office/asset ID. Frontend dropdown filtering is not authorization. The production role grants and branch-store operating policy were not inspected.

**Recommendation:** define explicit global vs branch asset capabilities. For branch-scoped users, derive allowed office IDs from authenticated employee/role context on the server; constrain list, summary, reports, movements, stock, warranty, issue, repair, replacement, component, history and every ID-based mutation. Validate both source asset office and destination office on moves. Keep a separate central asset administrator permission for cross-office operations. Never trust office_id from query/body as proof of authorization.

**Positive control — employee profile history:** GET /api/employees/:id/history route has no route-level permission middleware, but getProfileHistory() enforces self, users.manage, users.edit.any or employees.create_edit in the controller before querying history. This is not a missing authorization check. It returns selected audit metadata and request_body for matching employee mutation routes, so its sensitivity follows the same HR audit policy described in RT-18.10.

**No separate biometric admin API discovered in the inspected route module:** biometricRoutes.js contains only the three unauthenticated ADMS protocol endpoints already covered by RT-18.9; no authenticated device-management route is defined there. This does not rule out management through another module or external device console.

**Audit boundary:** static source review only. No asset endpoint was called, no inventory or employee history records were read, no role assignments/office mappings were inspected, no device contacted, no tests run and no code/production state changed.


### RT-18.12 — Internet registration free-ID inventory and partner onboarding object scope

**Finding RT-18.12.1 — Medium: any authenticated user can enumerate all branches' available internet free IDs.**

Evidence on current main:
- server/routes/internetRegistrationRoutes.js protects GET /, /branches, /packages and /free-ids with authMiddleware only. Only POST /free-ids and POST /free-ids/bulk require support.router.manage.
- internetRegistrationController.getAvailableFreeIds() selects every available row from internet_branch_free_ids across all branches and returns branch_code, branch_name, free user_id_ip values and remarks. No permission check, creator filter, office scope or branch scope is applied.
- The returned IDs are inventory/allocation identifiers, not merely static package metadata. Any authenticated account can enumerate the available pool and branch mapping.
- getRegistrations() does apply a controller-side scope: users with support.router.manage see all registrations; other authenticated users see only rows where created_by = req.user.id. This is a positive control for registration records.

**Impact:** internal user-ID allocation inventory for all branches is exposed to every authenticated employee. Whether these identifiers can be abused depends on downstream provisioning controls; no claim of customer account compromise is made. Branch scope is absent.

**Recommendation:** add a dedicated permission such as internet_registration.free_ids.view / support.router.manage and derive allowed branch codes server-side for branch users. If all staff need a count, return counts only, not raw IDs. Keep raw ID allocation restricted to authorized provisioning staff and log access/export. Preserve the own-registration filter unless a documented organization-wide view permission is granted.

**RT-18.12.2 — Medium policy checkpoint: partner onboarding read permission aliases allow broad cross-team visibility.**
- GET /api/partner-onboarding and GET /:id accept a wide OR-list including reseller.list, reseller.profile, reseller.add, reseller.tasks.manage, reseller.requests.create/review/approve, reseller.status_noc.view, users.manage, employees.view and appointment_letters.generate.
- listOnboardings() only applies filters supplied by the caller (status, partner_type, reseller_id, mine=true); it does not derive submitter, office, branch or assigned-reviewer scope from req.user. getOnboarding() selects the requested record by ID alone and returns full form_data plus approval rows.
- Thus any holder of any one listed permission can read all onboarding records by omitting optional filters or guessing an ID. Some aliases (e.g. reseller.requests.create or appointment_letters.generate) sound narrower than unrestricted all-record read. However, the broad access may be intentional for central HR/partner operations; no production permission grants or approved workflow policy were inspected, so classify as policy-sensitive cross-record access, not confirmed IDOR.

**Recommendation:** replace the large read OR-list with a dedicated onboarding.view_all capability and separate my-submissions / assigned-review / branch / global scopes. Enforce scope in SQL and get-by-ID, not optional query parameters. Return minimal list projections; keep NID, financial, agreement and approval data out of list responses unless needed. Verify that creator/submitter, assigned reviewer and status transition policies align across list, detail and update.

**Audit boundary:** static route/controller review only. No registration or free-ID endpoint called, no actual ID pool or onboarding record accessed, no roles/branch mappings inspected, no tests run and no production/code changes made.


**RT-18.8 further scope addendum:** `/device-handovers` also applies `appointment_letters.generate` router-wide to create, list, get-by-ID, update and delete. Its controller lists all `device_handovers` rows and performs ID-only reads/updates/deletes without creator scope. Include device handover in the HR document capability matrix. This remains a policy checkpoint, not a confirmed IDOR, until the intended HR-wide vs creator-only policy and live grants are verified.

**RT-18.8 further scope addendum — employee awards:** `/employee-of-the-year` uses `appointment_letters.generate` for create/list/get/update/delete, and controller list/get/update/delete are not creator-scoped. `/employee-of-the-month` uses a broad OR-list (`appointment_letters.generate`, `termination_letters.generate`, `employees.create_edit`, `users.manage`) for list/save/delete; `GET /latest` is intentionally available to every authenticated employee as a public internal announcement. The list and mutation permission aliases should be validated against the HR award-management policy; do not treat the latest winner announcement as equivalent to unrestricted historical award administration.

### RT-18.13 — Procurement capability separation and partner onboarding approval integrity

**RT-18.13.1 — Medium/High workflow-integrity finding: onboarding can be approved without completing intermediate approval stages.**

Evidence on current main:
- `server/routes/partnerOnboardingRoutes.js` protects PATCH `/:id/status` with `partner_onboarding.approve` or `reseller.requests.approve`.
- `partnerOnboardingController.updateStatus()` accepts any of `draft`, `submitted`, `verified`, `approved`, `rejected` from any current state (except converted records), checks the independent-reviewer/self-approval rule, then directly updates the row. It does not require the record to be verified before approval, nor does it verify Finance Verification and Technical/NOC Verification stages are approved.
- When target is `approved`, it attempts to write only the Management Approval stage, then separately attempts to set linked reseller status to `active`. Errors in both secondary writes are caught and ignored; the endpoint can still return success with onboarding status approved even if approval tracking or reseller status synchronization failed.
- The shared `onboardingStatusError()` prevents a submitter from approving their own record, but it is not a stage-transition/prerequisite validator.

**Impact:** a reviewer with the approval permission may skip configured intermediate stages and activate a reseller without the recorded finance and technical/NOC checks. If those stages are mandatory business controls, this is a workflow bypass. Severity depends on whether the four-stage form is policy-mandatory; source confirms the server does not enforce it. No reseller was activated and no production endpoint was called.

**Recommendation:** define a server-side state machine with allowed transitions and explicit prerequisites. Before `approved`, require verified status and all mandatory stage approvals by eligible independent reviewers. Lock onboarding row and approval rows in one transaction; update onboarding status, approval record and reseller status atomically. Do not swallow approval/reseller synchronization failures; return a retryable failure and reconcile inconsistent legacy records.

**RT-18.13.2 — Medium policy checkpoint: Procurement uses one permission for view, create and approval/status mutation.**
- `server/routes/procurementRoutes.js` requires `procurement.manage` for list, create, detail and PATCH status. The controller's `requireProcurementAccess(req,res,mode)` ignores its `mode` argument and always checks the same permission.
- The status transition map limits legal transitions (pending→approved/rejected/cancelled; approved→ordered/cancelled; ordered→received/cancelled; rejected→pending), and update uses a conditional `WHERE id AND status=old` to reject a concurrent stale update. These are positive controls.
- There is no distinct procurement.view / procurement.approve capability or maker-checker check in the inspected route/controller. A holder of procurement.manage can create an order and approve it themselves. Queries are organization-wide; no office/branch scope is derived from the caller.

**Impact / policy decision:** if procurement.manage is intentionally a central end-to-end role, this may be expected. If procurement requires separation of duties or branch store scope, current API does not enforce it. Production role grants and procurement policy were not inspected.

**Recommendation:** define view/create/approve/receive/cancel permissions separately where segregation is required; enforce maker-checker (creator cannot approve own PO) and derive office scope server-side if branch procurement exists. Preserve current transition allowlist and optimistic concurrency guard. Add immutable status-change audit with actor, old/new status and reason.

**RT-18.13.3 — Low/Medium authorization consistency checkpoint: onboarding delete uses role-name string instead of canonical super-admin check.**
- Route DELETE `/:id` requires one of `reseller.add`, `partner_onboarding.manage`, or `reseller.profile`.
- Controller `deleteOnboarding()` permits global non-owner deletion when `req.user.role` text contains `super admin`, or when raw `permissions.all_access` / `all_access` is truthy. Else only the submitter may delete.
- The canonical permission registry deliberately does not grant name-based super-admin bypass to role_id-linked custom roles. This controller's independent string test may therefore reintroduce that bypass for a custom role named “Super Admin” if it also passes the route's OR-permission gate. Whether such a role exists or has those grants is unknown.

**Recommendation:** use the shared `isSuperAdmin()` / `resolvePermission()` policy only; do not parse role labels in controllers. Test a custom role_id-linked “Super Admin” and a legacy super admin separately.

**Audit boundary:** static review of current main only. No purchase order, onboarding, reseller, role or approval records were read; no APIs or production writes were made; no tests were run. Actual role grants, required approval stages, branch procurement policy and legacy data consistency remain unverified.


### RT-18.14 — WhatsApp administration, route-visit reporting and HR record scope

**RT-18.14.1 — High: broad reporting permissions authorize control of the shared WhatsApp session.**
- `server/routes/whatsappRoutes.js` gates status, QR retrieval, start, reconnect, stop, test message and test-image endpoints with the same OR-list: `users.manage`, `leave.manage`, or `reports.view`.
- `server/controllers/whatsappController.js` exposes the current QR through `getWhatsAppQr()`, can start/reconnect/stop the shared WhatsApp client, and can send test notifications. There is no narrower controller-side permission check.
- A user granted only `reports.view` or `leave.manage` can therefore access the QR and operate the shared WhatsApp integration. A QR code may allow pairing a device to the business account while a session is awaiting authentication; start/stop can disrupt office notifications.

**Impact:** report viewers or leave managers receive integration-administration capabilities beyond the apparent purpose of their permission. This is a source-confirmed permission overreach; whether those roles are assigned in production is unknown. No QR was retrieved, no WhatsApp session was changed and no message was sent.

**Recommendation:** use dedicated `whatsapp.status.view` and `whatsapp.manage` capabilities. Restrict QR retrieval and start/reconnect/stop to a small integration-admin group; audit actor, action and timestamp. Keep test-send separate from session control and consider an explicit destination/approval policy for test messages.

**RT-18.14.2 — Medium policy checkpoint: route-visit reports and target listing are organization-wide for any authenticated employee.**
- `server/routes/routeVisitRoutes.js` applies authentication only to GET `/reports/daily`, GET `/reports/monthly`, and GET `/targets`; it does not require `route_visit.verify` or another report-view permission.
- `routeVisitController.dailyReport()` and `monthlyReport()` aggregate verified visits across all staff. Reports include staff names, sales, collections, bill-submission amounts, advance payments, areas and competitor information.
- `listTargets()` returns target rows for all staff and has no caller-derived ownership filter. By contrast, `listVisits()` and `listRoutes()` use `scopeStaff()` so ordinary field staff see their own rows; users with route_visit.verify/manage see broader data. POST `/targets` is guarded by `route_visit.verify`.

**Impact / policy decision:** any authenticated employee can read cross-staff marketing performance and target data despite the narrower ownership pattern on visit/route records. This may be intentional team transparency, but collection and sales figures are business-sensitive. No live role policy was inspected.

**Recommendation:** define separate `route_visit.report.view` and `route_visit.targets.view` capabilities; default staff to own data, allow managers to see all. Apply server-derived staff/office scope to daily/monthly reports and target listing. Do not rely on client filters for confidentiality.

**RT-18.14.3 — Medium policy checkpoint: HR suggestion, meeting-minutes and PIP endpoints expose global records under a document-generation permission.**
- `employeeSuggestionRoutes.js`, `meetingMinutesRoutes.js` and `pipRoutes.js` each apply `appointment_letters.generate` router-wide to create, list, get-by-ID, update and delete.
- Their controllers' `getMySuggestions()`, `getMyMinutes()`, and `getMyPips()` list all creators' rows despite the “My” names. Get/update/delete queries target record ID only, without creator/employee/branch ownership checks.
- PIP and employee suggestion records may contain employee performance, grievance or personal details; meeting minutes may contain confidential HR/management discussions. A permission intended to generate appointment letters is not a clearly scoped read/edit/delete capability for these record types.

**Impact / policy decision:** any user with appointment_letters.generate can read and mutate other creators' records in these families. This is a source-confirmed broad capability mapping; whether the permission is intentionally a global HR administrator permission must be confirmed. No production records were read.

**Recommendation:** define per-family create, list, detail, update and delete capabilities. Scope ordinary creators to own submissions and assigned HR reviewers to their assigned cases; reserve global read/edit/delete for designated HR roles. Add audit trail and soft-delete for PIP/disciplinary-sensitive records.

**Positive controls reviewed:** office-work personal task CRUD binds reads/writes/deletes/sessions to `req.user.id`; performance summary and KPI endpoints have controller-side `canViewOfficeWorkPerformance()` checks (users.manage/office_work.manage, with legacy name bypass only when no role_id). Calendar leave events are self-only unless `leave.manage` is resolved. These should not be misreported as unauthenticated access.

**Audit boundary:** static route/controller review of current main. No WhatsApp QR/session/message, route visit/report/target, office-work entry, calendar event or HR record was accessed or changed. No tests were run; production role grants and intended visibility policies remain unverified.


### RT-18.15 — Leave entitlement canonical-permission compatibility and leave workflow positive controls

**RT-18.15.1 — Low/Medium functional authorization mismatch: canonical entitlement permission is not recognized by the controller.**
- `server/routes/entitlementRoutes.js` allows `leave.entitlements.manage` OR `leave.manage` through `requireAnyPermission()` for GET/POST/PUT/DELETE.
- `server/controllers/entitlementController.getEntitlementsData()` then performs a second manual check using legacy `p_manage_leaves`, `permissions.p_manage_leaves`, raw `permissions.all_access`, and a legacy role-name check only when no `role_id` exists. It does not call canonical `resolvePermission()` for `leave.entitlements.manage`.
- A custom role granted only canonical `leave.entitlements.manage` can pass the route middleware but be rejected by the controller with 403. The write handlers do not repeat this second check, so GET and write behavior can diverge for the same route-level permission grant.

**Impact:** a legitimate canonical entitlement manager may be unable to load the management screen while POST/PUT/DELETE remain authorized. This is a functional authorization inconsistency, not a demonstrated unauthorized data disclosure. Exact behavior depends on how effective permissions are hydrated into legacy fields in production.

**Recommendation:** use one shared canonical permission helper consistently. Either require `leave.entitlements.manage` in both route and controller or define an explicit legacy alias mapping. Add tests for canonical-only custom role, legacy p_manage_leaves role, leave.manage role and explicit deny.

**Positive controls confirmed in leave workflow:** GET leave requests requires global leave.manage or the employee's designated primary/final approver; status mutation repeats this check and blocks self-approval; two-tier primary/final approval rules are enforced in controller; end-date shortening requires global manager or designated approver, blocks self-edit and only permits shortening an already approved leave. Leave form data and personal leave list are scoped to authenticated user. These are source-level positive controls; tests were not run.

**Audit boundary:** static current-main review only. No leave entitlement or leave request records were read/changed, no endpoint called, no role grant tested and no tests executed.


### RT-18.16 — Concurrent leave submission can bypass overlap and quota checks

**Finding RT-18.16.1 — Medium workflow-integrity risk: concurrent submissions for the same employee are not serialized.**

Evidence on current main:
- `leaveSubmissionController.submitLeave()` starts a transaction and reads the employee's weekly-off/joining-date row using `SELECT weekly_off, joining_date FROM users WHERE id = $1` without `FOR UPDATE`.
- For each submitted line, it checks existing non-rejected leave rows for date overlap, then separately reads previously used holiday/festival quota and calculates whether the new request exceeds annual limits.
- It inserts all request rows and commits, but no per-user advisory lock, locked employee row, serializable transaction or checked-in exclusion constraint for overlapping date ranges was identified in the reviewed source.
- Two concurrent requests from the same employee can both observe no overlapping request / the same remaining quota before either commits, then both insert. The transaction protects each individual batch from partial insertion, but does not serialize separate submissions from the same user.

**Impact:** duplicate/overlapping leave requests or quota over-allocation may be accepted under concurrent submission. This is a concurrency risk inferred from transaction/query ordering, not a reproduced production incident. A production-only database constraint could mitigate part of this risk; production schema was not inspected.

**Recommendation:** serialize submissions per employee inside the transaction (e.g. lock the employee row with `SELECT ... FOR UPDATE` before overlap/quota reads, or use a transaction-scoped advisory lock keyed by user ID). Re-check overlap and quota only after acquiring the lock. Consider a PostgreSQL exclusion constraint for overlapping non-rejected date ranges if compatible with half-day and grouped leave semantics. Keep batch insert atomic and return a clear conflict response for duplicate submissions.

**Audit boundary:** static review only. No concurrent requests were sent, no leave rows or quotas were changed, no production database schema was inspected and no tests were run.


### RT-18 final route-surface cross-check (no new bypass classified)

The central route registry `server/routes/index.js` was rechecked against the reviewed route families. Additional public/partner surfaces were cross-checked for intended access boundaries:
- Public employee verification endpoints intentionally expose a small allowlisted profile (public UUID, employee ID, name, designation, department, profile photo and active/inactive status). The newer QR flow uses a stable random UUID with a unique index; a legacy employee-ID lookup remains available and is rate-limited. The controller does not return the extra father/blood-group/joining-date fields referenced by the page, so those fields are not exposed by this API. Confirm that active/inactive status and employee photo are approved public disclosures; otherwise remove or reduce the legacy lookup and response fields.
- Public approval-letter rendering requires a signed HS256 token bound to both approval ID and purpose, expires after seven days, only renders approved leave, escapes user-controlled HTML fields, and sets CSP/nosniff headers. This is a positive control; token revocation before expiry is not established.
- Partner portal routes use partner-token middleware and sampled invoice/payment/commission queries were previously confirmed reseller-scoped. Keep this as a positive control, not proof that every partner endpoint has been exhaustively runtime-tested.
- Active notice retrieval is intentionally public; it returns the active notice rather than employee/financial records.

This cross-check did not add a new confirmed authorization bypass. It records intended public surfaces and the remaining disclosure-policy decisions. Static source only; no public or partner endpoint was called.


### RT-18.17 — Dashboard, phone directory and profile route-surface cross-check

**RT-18.17.1 — Low/Medium functional authorization mismatch: admin dashboard route and controller disagree.**
- `GET /dashboard/admin` route accepts any of `users.manage`, `leave.manage`, or `reports.view`.
- `adminDashboardController.getAdminDashboardData()` then independently requires legacy Admin (only when no role_id), canonical Super Admin, or `permissions.all_access`. A user with only reports.view/leave.manage/users.manage passes the route but receives 403.
- The dashboard returns organization-wide leave/staff aggregates and recent leave records, so the stricter controller gate may be intentional. The route's OR-list is misleading and may indicate frontend/menu permission mismatch.

**Recommendation:** decide the intended dashboard audience. If Admin-only, narrow the route to the same canonical policy and make UI/menu consistent. If report/leave managers should access it, remove the broader controller block only after splitting response fields into least-privilege projections (do not expose all recent leave rows to every report viewer).

**RT-18.17.2 — Medium policy checkpoint: every authenticated employee receives an organization-wide current-on-leave list from the user dashboard.**
- `GET /dashboard/user` requires authentication only.
- `userDashboardController.getUserDashboardData()` scopes personal entitlements and quota to `req.user.id`, but its `onLeaveListQuery` selects all currently approved leave rows across the organization, returning employee full name, leave type and profile photo.
- This may be intentional office-wide availability awareness. It is nevertheless employee absence information disclosed to all authenticated staff; confirm HR privacy policy and minimize leave-type detail if needed.

**RT-18.17.3 — Low/Medium policy checkpoint: phone directory view permission also grants full CSV export.**
- `GET /phone-directory` and `GET /phone-directory/export` both accept `phone_directory.view` or `users.manage`.
- Both queries return office desk/extension/phone, assigned employee, device model and IP address. The export is not separately gated and has no explicit maximum row limit.
- This is likely intended for an internal office directory, but IP address and bulk export are more sensitive than ordinary phone lookup. Confirm whether all directory viewers should have unrestricted export and network-device IP visibility.

**RT-18.17.4 — Existing RT-18.7 biometric PIN exposure reconfirmed on profile route.**
- `GET /profile/:id` requires fresh auth and allows viewing another employee only with `users.manage`, `users.edit.any`, `p_employees` or `employees.view`; the controller applies NID/address masking for non-managers.
- The explicit profile SELECT still includes `biometric_pin`, and the response does not remove/mask that field. This independently confirms the previously recorded RT-18.7.1 issue: employee directory/profile projections expose other employees' biometric PIN values to permitted profile viewers. Do not duplicate severity; consolidate remediation across both endpoints.

**Positive controls:** profile IDs are parsed and non-owner access is permission-checked; private leave history is returned only to self or leave.manage; employee IDs/NID/address are masked according to viewer permissions; phone directory mutations and user dropdown are restricted to users.manage; menu CRUD is gated by menus.manage; public notice is static text only.

**Audit boundary:** static review of current main. No dashboard, phone directory, profile, export or public notice endpoint was called; no personal data was retrieved and no tests were run. Whether office-wide on-leave visibility, phone/IP disclosure and export are intended remains a policy decision.


### RT-18.18 — Authentication/session lifecycle and login response data minimization

**RT-18.18.1 — Medium/Low data-minimization checkpoint: login and /auth/me serialize broad user-row fields.**
- `login()` selects `SELECT * FROM users`, removes only `password` and `token_version`, then spreads the remaining row into the login response's `user` object.
- `getMe()` similarly selects `u.*`, removes only `password` and `token_version`, and returns the rest. The response can therefore include biometric_pin, NID fields, addresses, personal details and any future sensitive users columns. Both endpoints are for the authenticated account itself; this is not a cross-user IDOR finding, but it unnecessarily places sensitive fields in general client state and potentially browser extensions/logging/telemetry.
- Generic profile endpoint also has the separate cross-user biometric_pin exposure recorded in RT-18.7.1 / RT-18.17.4.

**Recommendation:** define an explicit response allowlist for login and /auth/me; exclude biometric_pin, NID number/image, private addresses and any authentication/security fields unless a specific workflow needs them. Expose sensitive own-profile fields only through a dedicated, purpose-limited endpoint with no-store headers and appropriate re-authentication where justified.

**RT-18.18.2 — Low privacy checkpoint: login logs the raw account identifier.**
- Login controller logs the request body with password redacted, then logs rawIdentifier and normalizedPhone. These may be employee ID, email or personal phone number. No password is logged in the inspected statement, which is a positive control.
- Recommendation: remove raw identifier/phone from routine application logs; use a keyed/one-way correlation token or internal account ID where troubleshooting requires correlation. Confirm log access and retention.

**RT-18.18.3 — RT-10.7 logout invalidation fallback reconfirmed.**
- `logout()` attempts to increment `token_version`; on database failure it logs the error but still clears the cookie and returns HTTP 200. The current browser cookie is cleared, but a copied bearer token can remain valid if the DB update did not commit and may work again after DB recovery. This remains the earlier RT-10.7 finding, not a new duplicate.
- Recommendation: distinguish local cookie clearing from server-side revocation. Return a response that signals revocation failure, record an operational alert, and provide retry/revocation reconciliation; do not claim global logout succeeded when token-version bump failed.

**Positive controls in current source:** account-scoped and coarse IP-scoped failed-login limits use a shared PostgreSQL store with hashed keys; successful logins are excluded from failure counts; generic invalid-credential response avoids user/status enumeration; deactivated accounts cannot authenticate; passwords are bcrypt-verified and plaintext is not accepted; browser JWT is HttpOnly/SameSite=Strict cookie, default session lifetime 12h; persistent login is opt-in and limited to 7 days; refresh rechecks active status and token_version, preserves original session start and caps total session age at 30 days; password change verifies current password and increments token_version; JWT verification restricts algorithm to HS256; auth middleware checks shared DB session version and fails closed on DB unavailability.

**Audit boundary:** static current-main source review only. No login, password-change, refresh, logout or /auth/me endpoint was called; no token was minted or invalidated; no auth logs or user records were accessed; no tests were run. Runtime cookie flags, reverse-proxy IP handling, log retention/access and deployed environment secrets were not inspected.

### RT-18.19 — Frontend route-gate and session-verification parity cross-check

**No frontend-only route-gate bypass of backend authorization was confirmed in this pass.**
- PrivateRoute calls GET /api/auth/me and renders protected routes only after server-side session verification. A localStorage user object is treated as UI cache, not proof of session; API enforcement remains server-side.
- App.jsx explicitly describes route permission checks as display-only. Many routeConfig entries have no frontend permission gate, but their corresponding APIs must enforce access; missing UI gate alone is not a server authorization bypass.
- pageAccess.js mirrors the canonical Master Admin / legacy Super Admin distinction for display.

**RT-18.19.1 — Existing RT-10.3 frontend/backend permission-value mismatch reconfirmed.**
- App.jsx evaluates route permissions with JavaScript Boolean(u.all_access || p.all_access || p[r.permission] || ...). A string value such as "0" is truthy in JavaScript, even though backend permission resolution does not treat it as an allow.
- This can render a protected page for a user whose API calls are denied (403). It is a UI parity defect, not a backend authorization bypass. Similar boolean coercion exists in page-access helpers; keep remediation consolidated with RT-10.3 rather than duplicating the finding.

**RT-18.19.2 — Authenticated user data is persisted in browser localStorage.**
- PrivateRoute stores the full data.user returned by /auth/me as JSON in localStorage and dispatches auth-change. Because /auth/me currently serializes broad users columns (RT-18.18.1), biometric PIN/NID/address fields may be persisted in a JavaScript-readable browser store. This is a consequence/amplifier of RT-18.18.1, not a separate access-control bypass.
- Recommendation: first restrict /auth/me response to a minimal allowlist; then store only display/session fields in localStorage. Keep sensitive profile attributes out of long-lived browser storage.

**Audit boundary:** static review of current main App.jsx, routeConfig.js, PrivateRoute.jsx, and pageAccess.js. No browser session, localStorage, UI page, API or production account was accessed. No tests were run. Frontend route gates are not treated as security controls; server route/controller enforcement remains authoritative.
