# Security & Red-Team Audit — Handover Guide

**Project:** Speed Net Khulna Office Management System  
**Repository:** `jonyspeednet-alt/office-speednetkhulna-com`  
**Documentation branch:** `docs/future-digital-isp-gap-analysis`  
**Pull request:** [#61](https://github.com/jonyspeednet-alt/office-speednetkhulna-com/pull/61)  
**Last handover review:** 2026-11-27

## Purpose

This file is the entry point for any developer, reviewer, auditor, or AI agent continuing the repository security/red-team work. It is designed to make the work recoverable without access to the original ChatGPT conversation.

**Source of truth:** the detailed findings and test specifications linked below. Do not rely on chat history or this summary when implementing a fix.

## Start here

1. Read [Support Ticket Module — Technical & Operational Audit](SUPPORT_TICKET_MODULE_AUDIT.md) for source evidence, RT findings, severity, impact, remediation design and audit boundaries.
2. Read [Red-Team Security Test Specification](SUPPORT_TICKET_REDACT_TEST_SPEC.md) for regression, negative, concurrency, recovery and isolation test cases.
3. Read [Future-Ready Digital ISP — Gap Analysis](FUTURE_DIGITAL_ISP_GAP_ANALYSIS.md) for wider product/architecture context.
4. Check PR #61 and the current branch head before editing. The PR is documentation-only; do not assume it has been merged.
5. Re-fetch current source files from `main` before implementing any finding. Audit evidence was reviewed against the source commit recorded inside each RT section; the current main branch may have changed.

## Audit progress

| Workstream | Status | Where to continue |
|---|---|---|
| RT-01 to RT-17 | Source review and findings documented | Detailed audit and test specification |
| RT-18 — whole-application API authorization | In progress; attendance gap documented; Channel Partner scope/authorization-order review added | RT-18 sections in both detailed files |
| Regression tests | Specifications documented; execution not established | Run in isolated test/staging environment and record results |
| Production verification | Not performed | Requires explicit authorization and controlled operational plan |
| Application fixes | Not part of this audit-only branch | Separate implementation PRs after triage/approval |

“RT documented” means the source-review finding and/or test plan has been written down. **It does not mean the test was executed, the vulnerability was reproduced, or the production system was verified.**

## High-priority findings to triage

This is a navigation summary, not a replacement for the full evidence in the audit:

- **RT-03:** Support customer search lacks branch-office scoping for ordinary branch staff.
- **RT-04:** SMS log endpoint has organization-wide visibility without immutable office/ticket ownership.
- **RT-05:** Ticket detail/timeline responses include sensitive fields and internal comments without sufficiently separated projections.
- **RT-06 / RT-08:** Work-report submission/review has transaction, concurrency and uploaded-file lifecycle risks.
- **RT-10:** Core role seeding can restore baseline permissions; logout token-version failure handling needs review.
- **RT-11.5:** Checked-in file backup include list omits `server/uploads` where support attachment bytes are stored.
- **RT-16.2 / RT-16.3:** External notification side effects can be ambiguous across DB/worker crashes; WhatsApp retry/lease semantics need hardening.
- **RT-16.4:** MikroTik REST active-session fetch failure can be interpreted as an empty active-session list and falsely mark customers offline.
- **RT-17.1:** Role administration path may allow a non-all-access actor with role-management permission to create/assign a role containing global bypass keys; live catalog/grants determine exploitability.
- **RT-18.1:** Attendance routes expose reporting, adjustment and biometric device/door-command operations behind authentication without equivalent controller authorization in the reviewed source. Treat as high priority for isolated verification and remediation.
- **RT-18.4:** Channel Partner payment/product/reconciliation samples show transaction-level reseller ownership checks, but authorization/lock middleware order can disclose limited object existence or lock state before permission denial. Reseller-level access policy and global product-catalogue administration remain decisions to confirm.
- **RT-18.5:** `reseller.list` is accepted as an alternative to financial-log permissions on billing and financial-audit log endpoints; without an optional reseller filter, the controller returns organization-wide records. Invoice-view permission also authorizes sending a bill-ID invoice to a caller-supplied email address. Both are source-confirmed high-priority authorization gaps; live role grants and SMTP were not tested.
- **RT-18.6:** Partner Trends accepts `partner_type`, but headline monthly bills and billing-log aggregates are organization-wide while bandwidth and partner-type breakdowns are filtered. This is a source-confirmed report-scope/correctness mismatch (Medium), not a demonstrated row-level invoice leak. Also confirm whether `billing.invoice.static_view` should expose payment logs and retroactive-correction metadata from the rich bill-ID invoice response.
- **RT-18.7:** Employee directory `GET /api/employees` is authenticated but has no directory permission; both response shapes select `biometric_pin`, and `maskEmployeeRow()` does not redact it for non-managers. Medium pending confirmation whether this field is an enrollment identifier or an access credential. NID static-file gate is a positive control (owner or `users.manage`, fresh auth). Salary-increment routes use `appointment_letters.generate` for full list/get/update/delete; this is a policy/scope checkpoint, not a confirmed IDOR, until intended HR-wide access is established.
- **RT-18 Assets / Channel Partner scope:** office/reseller ownership policy needs an explicit decision before classifying cross-office/cross-reseller access as a confirmed vulnerability.

The full audit contains additional medium/low findings, positive controls, corrections and explicit evidence boundaries. Read the source sections before prioritizing or changing code.

## RT-18 current scope

RT-18 is an application-wide API authorization review. It is **still in progress**. The current documented pass includes:
- Attendance routes/controllers: source-confirmed authorization gaps for organization-wide attendance reads, cross-employee adjustment and biometric device/door commands.
- Legacy channel-partner billing router: no-op permission middleware is in an unmounted router, so it is recorded as dead-code risk, not a live bypass.
- Sampled employee and leave paths: several positive controls were found.
- Assets and procurement: permission checks exist; intended office/branch scope still needs a business-policy decision and targeted tests.
- Partner portal: sampled self-service queries derive reseller identity from the partner token; partner-to-partner IDOR tests remain required.
- Channel-partner office-side financial routes: permission checks exist; reseller ownership scope remains to be confirmed.

Do not mark RT-18 complete until all mounted route families, object IDs, controller/service checks, side effects and relevant office/partner boundaries have been reviewed.

## Evidence and testing rules

For every finding or closure decision, record:
- exact source commit and file/function/route;
- route middleware plus controller/service authorization;
- object scope (user, office, reseller, ticket, device, etc.);
- expected vs actual behavior;
- severity and the assumptions that affect exploitability;
- whether the result is source-confirmed, reproduced in isolated tests, or verified in production;
- test name, environment, date and result;
- remediation PR/commit and retest result.

Use these labels precisely:
- **Source-confirmed:** code path demonstrates the condition; no runtime exploit claim implied.
- **Reproduced in test:** an isolated test demonstrates the behavior.
- **Production-verified:** explicitly authorized verification against the deployed environment.
- **Not tested / unknown:** no evidence either way.

Never claim tests passed merely because test cases were written. Never test privilege escalation, physical door unlock, SMS/WhatsApp delivery, or destructive financial actions against production as part of a static audit.

## Handover checklist for the next person

- [ ] Confirm the latest main commit and the documentation branch/PR head.
- [ ] Read both detailed audit files before changing code.
- [ ] Check whether the finding still exists in current source; do not blindly implement stale recommendations.
- [ ] Confirm the business policy for branch-wide, organization-wide and reseller-scoped access.
- [ ] Build isolated fixtures for ordinary user, manager, branch user, approver, technician, partner A/B and all-access actor as relevant.
- [ ] Add tests that assert denied requests cause **no** database, file, notification, queue, device or financial side effect.
- [ ] Implement fixes in a separate focused PR; preserve audit docs and link the fix commit.
- [ ] Run relevant tests and record actual commands/results. Keep production verification separate and explicitly authorized.
- [ ] Update this handover table and both detailed documents when status changes.

## Current safety boundary

The work recorded here is repository/source and documentation review. No production database, employee permissions, attendance records, biometric device, router, SMS gateway, WhatsApp delivery, or production backup archive was exercised by this handover. No application code change or regression-test execution is implied. Verify the current state before relying on these statements for a later date.

- **RT-18.7:** Employee directory GET /api/employees is authenticated but has no directory permission; both response shapes select biometric_pin, and maskEmployeeRow() does not redact it. GET /api/profile/:id also selects biometric_pin for users with users.manage/users.edit.any/p_employees/employees.view and does not redact it. Medium pending confirmation whether this field is an enrollment identifier or an access credential. NID static-file gate is a positive control (owner or users.manage, fresh auth). Salary-increment routes use appointment_letters.generate for full list/get/update/delete; this is a policy/scope checkpoint, not a confirmed IDOR, until intended HR-wide access is established.
- **RT-18.8:** Multiple HR document families (appointment, experience, no-dues, NOC, promotion, punishment, salary increment, department changes) use appointment_letters.generate for all CRUD and global cross-creator listing; appointment-letter source explicitly says global HR/Super Admin visibility is intentional. Termination letters instead use termination_letters.generate and creator-only SQL scope. Treat as a permission/ownership policy inconsistency, not a confirmed vulnerability; define a per-document create/read/update/delete matrix. Leave approval letter has an owner-or-leave.approvals.view check and signed ID-bound public token.
- **RT-18.9:** ZKTeco ADMS routes are mounted directly at `/iclock/*` and `/api/biometric/iclock/*` without route-level user/device authentication. Caller-supplied SN is trusted; ATTLOG can insert attendance punches by PIN/employee ID, OPERLOG/USER can enqueue user-sync commands to other terminals, getrequest polls a serial's command queue, and devicecmd updates command status by ID without binding to the reporting device. High source-level device-authentication gap; actual reachability depends on uninspected firewall/VPN/proxy controls. No device or production endpoint was contacted.
- **RT-18.10:** Sampled leave-summary, audit-log, system-log and approval-letter routes. No new confirmed bypass. reports.view returns organization-wide employee leave summaries; audit.system_logs.view exposes raw audit request/response bodies and network metadata; system logs add a Super Admin controller check and include financial audit/error details. Treat report/log scope as policy-sensitive and restrict raw logs. Approval letters retain owner-or-leave.approvals.view checks plus signed ID/purpose-bound public token.
- **RT-18.11:** Asset management endpoints require assets.view/assets.manage, but these permissions are global in requireAssetAccess(); office_id is an optional caller filter, not an access boundary. Summary/reports and ID-based mutations are not scoped to the caller's branch. Treat as a branch-vs-central-store policy checkpoint; if branch operators should be restricted, enforce server-derived office scope on every query and mutation. Employee profile-history route has no route permission but controller enforces self/manage/edit/create_edit. biometricRoutes contains only the unauthenticated ADMS protocol paths already recorded in RT-18.9; no separate device-admin route was found there.
- **RT-18.12:** `GET /api/internet-registration/free-ids` requires authentication only and returns all branches' available `user_id_ip` inventory; add a dedicated provisioning permission and branch scope or return counts only. `getRegistrations()` does scope ordinary users to their own rows (positive control). Partner onboarding list/detail accepts a broad OR-list of unrelated permissions and relies only on optional client filters; list/get-by-ID return all records/full form_data without server-derived submitter/branch/reviewer scope. Treat onboarding as a policy-sensitive cross-record access checkpoint pending intended central HR/partner visibility.
- **RT-18.8 addendum:** `/device-handovers` also uses `appointment_letters.generate` for all CRUD and global cross-creator listing/ID operations; include it in the HR document capability matrix. This is a permission-scope policy checkpoint pending approved HR policy and live grants.
- **RT-18.8 further scope:** `/employee-of-the-year` also grants full global CRUD under `appointment_letters.generate`; `/employee-of-the-month` uses a broad permission OR-list for historical list/save/delete, while `/latest` is intentionally available to all authenticated staff as an announcement. Include both in HR document/award permission matrix.
- **RT-18.13:** Partner onboarding PATCH status can set `approved` from earlier states without requiring Finance/Technical-NOC stages; approval-row and reseller activation writes are separate and errors are swallowed. Enforce stage prerequisites and atomic status/approval/reseller updates. Procurement uses one `procurement.manage` permission for view/create/status updates; maker-checker and branch scope are not enforced in inspected code (policy checkpoint). Onboarding delete parses role-name text for `super admin`, inconsistent with canonical `isSuperAdmin()` for role_id-linked custom roles; test and replace with shared authorization helper.
- **RT-18.14:** `/internal/whatsapp` permits users with `reports.view` or `leave.manage` to retrieve QR and start/reconnect/stop the shared WhatsApp session; split dedicated view/admin capabilities. Route-visit daily/monthly reports and all targets are readable by any authenticated user; decide report/target visibility and scope by staff/office. Employee suggestions, meeting minutes and PIPs grant global list/get/update/delete under `appointment_letters.generate`; split per-family capabilities and creator/reviewer/admin scope. Positive controls: office-work personal entries are user-scoped, performance/KPI has controller permission checks, and calendar leave events are self-only unless leave.manage.
- **RT-18.15:** Entitlement routes allow `leave.entitlements.manage` or `leave.manage`, but `getEntitlementsData()` repeats a legacy-only check (`p_manage_leaves`/raw all_access/legacy role) instead of canonical `resolvePermission()`. Canonical-only custom roles may pass route middleware but receive 403 from GET while write handlers behave differently. Use one canonical resolver. Positive controls: leave list/status/end-date are scoped to global leave manager or designated approver; self-approval/self-edit blocked; personal leave endpoints are self-scoped.
- **RT-18.16:** `submitLeave()` checks overlap and yearly quotas inside a transaction but does not lock the employee row or otherwise serialize concurrent submissions per user; no checked-in exclusion constraint was found. Concurrent same-user submissions may both pass stale overlap/quota reads. Lock per employee before checks and consider a DB exclusion constraint compatible with half-day/group semantics. Production schema was not inspected.
- **RT-18 final route-surface cross-check:** public employee verification intentionally returns an allowlisted identity profile and uses stable UUID for the newer QR route; legacy employee-ID lookup remains rate-limited. Confirm photo and active/inactive status are approved public disclosures. Public approval letters use a signed purpose+ID-bound HS256 token (7-day expiry), HTML escaping and CSP/nosniff. Partner portal uses partner-token middleware with reseller-scoped sampled financial reads. No new confirmed bypass from this cross-check.

- **RT-18.17:** Admin dashboard route accepts users.manage/leave.manage/reports.view but controller re-requires Admin/Super Admin/all_access (permission mismatch). User dashboard returns organization-wide on-leave names/photos/leave types to any authenticated employee (policy decision). Phone directory view permission also grants unbounded CSV export including device IPs (policy decision). Profile endpoint still includes biometric_pin for permitted cross-user profile viewers; consolidate with RT-18.7.1 and remove from generic profile/directory projections.
- **RT-18.18:** Login and `/auth/me` use `SELECT *`/`u.*` and serialize all user columns except password/token_version; this is own-account data exposure, not cross-user IDOR, but should become an explicit response allowlist excluding biometric PIN/NID/private address/security fields. Login logs raw identifier/normalized phone (password redacted); minimize PII logs. RT-10.7 logout revocation gap reconfirmed: DB token_version bump failure still returns 200 and clears cookie, so copied bearer may revive after DB recovery. Positive controls: hashed PostgreSQL account/IP rate-limit keys, generic login errors, bcrypt-only password verification, HttpOnly/SameSite cookie, 12h default / 7d opt-in and 30d absolute session cap, refresh checks status/token_version, password change invalidates sessions.
- **RT-18.19:** Frontend route gates are display-only; PrivateRoute validates session through `/auth/me`, and no frontend-only bypass was confirmed. Existing RT-10.3 mismatch reconfirmed: App.jsx Boolean coercion treats string `"0"` as truthy, potentially showing UI that backend denies. PrivateRoute stores the full `/auth/me` user object in localStorage; combined with RT-18.18 broad user projection, sensitive fields may persist in JS-readable storage. Minimize `/auth/me` allowlist and localStorage profile state.
- **Consolidated report:** `docs/WHOLE_APPLICATION_SECURITY_ASSESSMENT.md` now contains the prioritized whole-application findings, policy decisions, phased remediation plan, positive controls and production-validation boundaries. Use it as the executive entry point; detailed evidence remains in SUPPORT_TICKET_MODULE_AUDIT.md and test cases in SUPPORT_TICKET_REDACT_TEST_SPEC.md.