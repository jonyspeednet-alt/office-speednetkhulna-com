# Whole-Application Security Assessment

**Repository:** jonyspeednet-alt/office-speednetkhulna-com  
**Product:** Speed Net Khulna Office Management System  
**Assessment date:** 2026-11-27  
**Source baseline reviewed:** 747c9c8ce3c6dbc865664e8f8a241532a76f1295 (main)  
**Assessment branch:** docs/future-digital-isp-gap-analysis  
**Status:** Static source review and documentation complete for reviewed route families; production validation and regression execution remain outstanding.

## 1. Executive assessment

The application has meaningful security controls: shared authentication middleware, database-backed token-version checks, explicit permission resolution, branch-scoping middleware in selected modules, transactional ticket/financial writes, approval ownership checks, and authenticated partner self-service boundaries.

However, source review found several high-priority authorization and workflow weaknesses. The most important are:

1. Attendance APIs expose sensitive attendance and biometric-device operations behind authentication without consistent role/permission authorization.
2. ZKTeco ADMS endpoints accept device/attendance payloads without device authentication in the route/controller layer. Exploitability depends heavily on whether endpoints are reachable outside a trusted network.
3. Role management can accept caller-supplied global all-access grants without a consistent server-side check that the actor already has all-access. Live role/catalog conditions determine exploitability.
4. Reseller directory permission can authorize organization-wide billing and financial audit log retrieval.
5. Invoice-view permission also authorizes sending invoices to caller-supplied email recipients.
6. Broad ticket-detail responses include internal comments and verification/history data for users who pass the ticket-level access guard.
7. General report/leave permissions can operate the shared WhatsApp session and retrieve its QR code.
8. The checked-in file-backup include list omits the Support Ticket attachment directory, risking metadata-without-file recovery if production uses that script without another backup job.

These are source-confirmed control gaps or source-confirmed missing checks. They are not evidence that an attacker has exploited production. Some findings depend on deployed role grants, network reachability, business policy, reverse-proxy behavior, or production-only database/backup configuration.

No Critical severity classification is confirmed by this static review. Several High findings require urgent validation before that should be interpreted as reassurance.

## 2. Severity and evidence rules

- **High:** a missing authorization/integrity/recovery control can expose sensitive organizational data, enable privileged actions, or materially undermine a business workflow. Actual exploitability may still depend on production roles/network configuration.
- **Medium:** meaningful confidentiality, integrity, concurrency, or reliability risk with narrower impact or a stronger policy/configuration dependency.
- **Low:** functional mismatch, hardening gap, or limited operational risk.
- **Policy decision:** code implements broad access, but the intended business audience/scope is not established. Do not call these confirmed vulnerabilities until the owner confirms the policy.
- **Positive control:** a source-level safeguard worth preserving; it does not certify the entire module.

## 3. Highest-priority findings

| Priority | Finding | Source conclusion | Key validation dependency |
|---|---|---|---|
| P0 | RT-18.1 Attendance authorization | Most attendance routes have authentication but no consistent permission gate; controller permits sensitive attendance adjustments/device actions in reviewed paths | Confirm route reachability, deployed roles and intended attendance operator model |
| P0 | RT-18.9 ZKTeco ADMS device identity | ADMS ingestion, polling and command acknowledgement lack device credential/signature/replay validation in inspected routes/controllers | Confirm firewall/VPN/proxy allowlists and whether endpoints are Internet reachable |
| P0 | RT-17.1 Global role grant escalation | Role CRUD/assignment path does not consistently prevent a non-all-access actor from creating/assigning a role containing global all-access | Verify permission catalog, live role grants and user overrides |
| P0 | RT-18.5.1 Financial log visibility | reseller.list can satisfy billing/financial audit log route gates; omitted reseller filter yields organization-wide results | Verify live grants and whether reseller directory users should see financial logs |
| P0 | RT-18.5.2 Invoice distribution | Invoice-view capability also permits sending a selected invoice to caller-supplied email | Confirm deployed grants; SMTP was not contacted |
| P0 | RT-18.14.1 WhatsApp session control | reports.view or leave.manage can reach shared WhatsApp QR/session control routes | Verify live grants and QR/session exposure; no session was accessed |
| P0 | RT-05 Ticket detail exposure | Ticket detail/comments responses include internal comments and verification/history data without field-level role projection | Confirm intended visibility policy; current source response is over-broad |
| P0 | RT-11.5 Support attachment backup gap | Checked-in backup include list omits server/uploads/ticket_attachments; DB metadata backup alone cannot restore attachment bytes | Verify actual production backup job/archive and run an isolated restore drill |
| P1 | RT-04 SMS logs global visibility | Support SMS log endpoint is not office-scoped and schema has no immutable office/ticket ownership key | Verify permission grants and whether logs are intentionally org-wide |
| P1 | RT-03 Customer search office boundary | Ordinary branch users with support permission can search global network customers in the inspected controller path | Verify branch grants and head-office policy |
| P1 | RT-18.7 / RT-18.17.4 Biometric PIN projection | Employee directory and profile projections expose biometric_pin to permitted cross-user viewers | Confirm PIN semantics; remove from generic profile/list responses regardless |
| P1 | RT-18.13.1 Onboarding approval bypass | Status API can set approved without enforcing required Finance and Technical/NOC stages; secondary updates are separate and errors are swallowed | Confirm mandatory approval policy; test atomicity and stage prerequisites |
| P1 | RT-18.16 Leave submission race | Concurrent submissions for the same employee can both pass overlap/quota reads before either commits | Inspect production constraints and run concurrency tests |
| P1 | RT-16.4 MikroTik sync false-offline state | REST active-session lookup failure can be treated as an empty active-session list and persist customers as offline | Validate router API behavior and degraded-state handling in staging |
| P1 | RT-16.2 SMS notification ambiguity | Ticket commit and notification sends are not protected by a durable transactional outbox; timeout/retry can duplicate paid SMS | Verify provider reconciliation/idempotency support and live worker topology |
| P1 | RT-17.2 WhatsApp worker principal | One worker key authorizes multiple queues and job completion/failure without a unique lease ownership token | Verify deployment secret handling and network boundary |
| P1 | RT-18.12.1 Free internet ID inventory | Any authenticated employee can enumerate available IDs across branches | Confirm whether inventory is intentionally visible to all staff |
| P1 | RT-18.14.3 HR record scope | Suggestions, meeting minutes and PIPs use appointment-letter generation permission for broad CRUD/list | Confirm HR capability matrix and reviewer ownership |
| P2 | RT-18.17.1 Dashboard permission mismatch | Route OR-permission and stricter controller Admin-only check disagree | Decide dashboard audience and align route/controller |
| P2 | RT-18.15.1 Entitlement permission mismatch | Canonical entitlement permission is not consistently recognized by controller's legacy-only check | Verify role grants and standardize canonical resolver |
| P2 | RT-18.19.1 Frontend permission truthiness | String "0" may be treated as true by JavaScript route gate while backend denies | Consolidate with RT-10.3 |
| P2 | RT-18.18.3 Logout revocation fallback | Logout returns success even when token-version update fails; copied bearer token may remain valid after DB recovery | Test injected DB failure and add retry/alert semantics |

Priority labels are remediation order, not a claim that all items share identical severity or confirmed production exploitability.

## 4. Policy decisions required from the system owner

1. **Attendance:** which roles may view all staff attendance, edit attendance, unlock devices, issue biometric device commands, and export logs?
2. **Branches/offices:** are assets, procurement, resellers, partner onboarding, route visits, customer search and reports global, branch-scoped, or assigned-portfolio scoped?
3. **Finance:** should reseller.list ever imply billing-log or financial-audit access? Who may view static invoices, payment/discount history, and send invoices externally?
4. **HR documents:** define create/list/read/update/delete rights and creator/employee/branch/reviewer scope separately for PIPs, suggestions, meeting minutes, letters, certificates, punishments, promotions and handovers.
5. **WhatsApp:** who may view QR, start/reconnect/stop the shared session, and send test messages?
6. **Procurement:** is maker-checker mandatory? Can the creator approve their own PO? Which offices can see or mutate stock/orders?
7. **Employee privacy:** should all authenticated employees see colleagues' leave type/photo? Should employee public verification expose photo and active/inactive status?
8. **Biometric PIN:** is it merely an enrollment identifier or a reusable access credential? It should not be returned by generic directory/profile APIs either way.

## 5. Remediation sequence

### Phase A — Contain high-impact authorization paths

1. Add explicit permission checks to attendance read, adjustment, remote unlock and device-command routes; split read, edit and device-admin capabilities.
2. Require per-device authentication for ZKTeco ADMS using high-entropy device credentials or HMAC with timestamp/nonce replay protection; bind acknowledgements to the authenticated device and command lease.
3. Enforce a server-side invariant: only an existing all-access actor can create, modify, assign or remove a role/user override that grants global all-access.
4. Remove reseller.list from billing/financial audit log gates; require dedicated permissions and server-derived reseller scope.
5. Separate invoice view from invoice distribution; validate recipient policy and audit external sends.
6. Restrict WhatsApp QR/session operations to dedicated integration administrators.
7. Replace broad ticket response payloads with role/capability-based field projections; exclude internal comments and verification data unless explicitly authorized.
8. Add Support attachment bytes to encrypted backup coverage and perform an isolated restore drill.

### Phase B — Restore data and workflow boundaries

1. Enforce office scope on customer search, SMS logs and branch-scoped asset/procurement/report APIs.
2. Remove biometric_pin from employee directory, profile, login and /auth/me projections; use explicit response allowlists.
3. Make onboarding approval stages mandatory and update onboarding status, stage records and reseller activation atomically.
4. Serialize leave submissions per employee before overlap/quota checks; add a compatible database constraint where possible.
5. Treat MikroTik active-session fetch failure as unknown/degraded, never as an empty successful session list.
6. Add durable notification outbox/idempotency/reconciliation for SMS and WhatsApp; do not introduce arbitrary per-user SMS throttles that block legitimate sequential ticket assignments.
7. Bind worker completion/failure to a unique claim lease token and queue scope.

### Phase C — Permission consistency, auditability and operational hardening

1. Standardize canonical permission resolution across route middleware, controllers, UI and seed logic.
2. Split view/create/approve/export/delete capabilities where business policy requires separation of duties.
3. Add audit events for role permission diffs, invoice sends, WhatsApp session control, device commands, bulk exports and sensitive HR access.
4. Remove PII from routine login logs; minimize /auth/me and localStorage user state.
5. Align route/controller permission gates and make UI permission coercion match backend semantics.
6. Benchmark query plans and implement measured indexes/cache bounds/worker concurrency controls from RT-15.

## 6. Positive controls to preserve

- JWT verification is pinned to HS256; auth middleware checks shared token_version/account status and fails closed on DB unavailability.
- Login uses bcrypt-only verification, generic invalid-credential responses, account/IP failed-login limits and HttpOnly browser cookies.
- Refresh rechecks active status/token_version and preserves an absolute session start cap.
- Password changes verify the current password and increment token_version.
- Custom role_id-linked roles do not receive Super Admin bypass solely from their display name in the canonical permission registry.
- Support ticket creation has transactional protection against duplicate unresolved tickets.
- Ticket status transitions use an explicit transition map and row locking in core update paths.
- Selected branch/technician scoping middleware, partner-token authentication, reseller-qualified financial writes and approval ownership checks are present.
- Public approval-letter rendering uses a signed purpose/ID-bound token, expiry, HTML escaping and response security headers.
- Support attachment files are not served by the inspected generic public static upload mount; authenticated attachment retrieval is used.

These controls are source-level observations, not a substitute for runtime tests.

## 7. Production verification required

Static source review cannot establish the following:

- Actual production user/role grants, explicit permission denies, custom role definitions and reseller/branch assignments.
- Whether ZKTeco ADMS endpoints are exposed through public DNS, reverse proxy, firewall, VPN or IP allowlists.
- Whether production has database constraints/triggers absent from checked-in schema/migrations.
- Whether deployed backup jobs include Support attachments, and whether archives can be restored.
- Whether production proxy maps /uploads paths or adds another static alias.
- Actual SMS/WhatsApp provider delivery, retry/idempotency semantics, account spend, worker credentials and process topology.
- Real router API partial failures and sync behavior.
- Production query plans, table sizes, memory profiles and concurrency behavior.
- Log access/retention and actual secrets/cookie environment settings.

## 8. Test execution status and completion statement

- Regression tests have been specified in docs/SUPPORT_TICKET_REDACT_TEST_SPEC.md, including RT-18A through RT-18U and the support-module suites.
- **No automated tests were executed during this audit.**
- No production API was called, no live user/customer/financial/attendance data was retrieved, no SMS/email/WhatsApp message was sent, no biometric/router device was contacted, and no production database or deployment was modified.
- Application code and database schema were not changed. The assessment work on this branch is documentation-only.
- Whole-application route-surface review has covered the central route registry and the reviewed route/controller families. This is a static source coverage statement, not a penetration-test certification or guarantee that every runtime mount, reverse-proxy rule or production override was observed.

## 9. Source documents

- docs/SUPPORT_TICKET_MODULE_AUDIT.md — detailed support-module, reliability and RT-18 whole-application findings.
- docs/SUPPORT_TICKET_REDACT_TEST_SPEC.md — regression and security test specifications.
- docs/SECURITY_AUDIT_HANDOVER.md — concise continuation handover for another developer/AI.
