# Authenticated workflow QA — 2026-10-05

**Fix follow-up:** the Owner-requested multi-agent fixes passed 960/960 isolated integration assertions and 101/101 backend tests. See [Security fixes](SECURITY_FIXES_2026-10-05.md) for the current local fixed state and migration prerequisite. Findings below are historical audit evidence; this follow-up has not been deployed to production.

## Result and scope

The Owner selected a local test environment separated from production data. A portable PostgreSQL instance restored the production **schema only** (97 tables); no production rows were copied. The application used synthetic employees in nine account states/roles and four synthetic distribution/channel/MAC partners. Passwords and signing secrets were randomized in process memory. External application connections and messaging were disabled. Production received no workflow writes.

Final evidence combines the last API run and the successful browser run: **790 checks, 777 passed, 13 failed**. Backend regression suite: **68 passed, zero failed**. The static mounted-route inventory contains 275 entries, including endpoints explicitly excluded from active integration testing. Inventory size does not mean every endpoint's successful business workflow was completed.

Browser evidence: authenticated browser login, 59 Office routes, and four role-specific pages passed rendering checks with no recorded page JavaScript errors. These are page rendering checks, not a claim that every form/button was exercised through the UI. Most business operations were exercised through authenticated HTTP requests against the actual local server.

## Successful coverage

- Employee and partner login, inactive-account denial/rate limiting, identity reads, HttpOnly cookies, no JWT exposure in browser responses, cookie refresh, and forced-password-change write restrictions.
- Anonymous denial and least-privilege staff probes across non-integrated routes; HR, finance, technician and employee permission boundaries.
- Own task create/update-toggle/delete and foreign task mutation denial; support assignment, comments, reports, resolution, protected deletion, reopening and cancellation.
- Leave submission, approval and own approval read.
- Employee create/update/deactivation; private NID upload and authenticated owner/manager access, foreign employee and anonymous denial, encoded-prefix checks, and HTML upload rejection.
- Asset create/update/history/delete; appointment and termination document create/read/update/delete, staff denial; monthly award and partner onboarding lifecycle.
- Monthly bill generation, reseller payment creation, idempotent retry and database assertion of a single payment; invoice reads.
- Channel subscriber create/update/payment/delete, foreign subscriber ownership rejection and product creation/update.
- Distribution/channel/MAC portal restrictions; partner request creation/editing, foreign request mutation denial, approval and implementation, edit prohibition after approval; own invoice access and foreign invoice denial.
- Permission grant/revoke and old-session invalidation; employee and partner password changes, new-password login, logout and token revocation.
- Legacy reconciliation initiation and existing-record report/settlement reads; remaining reconciliation operations encountered the failures below.

## Reproduced failures

| Finding | Evidence | Impact / classification |
|---|---|---|
| Purchase-order creation | Valid vendor/date/item request returns 500; SQL omits required `vendor_name` (and legacy `po_date` is also required). | Business workflow blocked by schema/controller mismatch. |
| Phone directory and export | Both return 500; query compares varchar `assign_to` with integer user ID. | Directory and export unavailable. |
| Audit log read | Returns 500; query selects nonexistent `reference_table`. | Audit visibility broken. |
| Internet registration | Valid required applicant fields return 500; INSERT has more target columns than expressions. | Registration workflow blocked. |
| Reconciliation statuses | Legacy approval and current initiation return 500; code writes statuses rejected by database CHECK, which allows `draft`, `reconciled`, `finalized`. | Approval/initiation blocked; successful approval-dependent lock checks could not be completed. |
| Reconciliation PDF | Existing-record request returns 500: `reconciliation_month.replace is not a function`. | Report generation blocked by PostgreSQL date-to-string assumption. Reproduced by generic and focused tests. |
| Reconciliation URL scope mismatch | Details URL for reseller A with reseller B's reconciliation ID returns 200 with B's record. Query filters only reconciliation ID. | Resource-scoping defect. Tested with an Office admin authorized to read financial data globally; this alone does **not** establish unauthorized lower-role or partner data disclosure. |
| Missing reconciliation handling | Legacy report and settlement endpoints return 500 when no reconciliation exists. Both succeed when a valid synthetic reconciliation is present. | Missing-record error handling should return a controlled 404/appropriate response. |
| Missing reseller finalization | Invoice finalize with nonexistent reseller returns 500 (`Reseller not found`). | Missing-resource validation/error handling defect; not evidence that existing-reseller finalization fails. |

Thirteen failed assertions represent these nine issue groups; directory/export, missing-reconciliation endpoints and repeated PDF probes account for multiple assertions.

## Limits and next validation

- This is a schema-backed isolated assessment, not authenticated live-production end-to-end certification. No production financial, approval, password or deletion action was performed.
- WhatsApp, SMTP/SMS, router/MikroTik, external provisioning, upstream synchronization and real remote spreadsheet/webhook integrations were not called. Their real delivery/side effects remain unverified.
- Failed prerequisite workflows block their downstream successful-state checks. Approval-dependent reconciliation locking requires retesting after the status/schema contract is corrected.
- Protected Office UI routes were checked; partner portal business APIs were checked, but a complete partner frontend UI walkthrough was not performed.
- Successful login through the browser used a browser-side API request and the application's client session storage, rather than every login-form interaction.
- Backend regression tests cover additional cache, permission, upload, renderer, spreadsheet and resource bounds; passing unit/regression checks do not replace complete real browser/device coverage.
- Existing source-only legacy partner password-change fallback remains in `settingsController`; this assessment did not seed plaintext passwords or demonstrate authentication through that fallback. Previously hardened partner login remains separately covered.

No production fixes were deployed during this testing phase. Findings need implementation and focused regression checks before the blocked workflows can be marked complete.

## Multi-agent follow-up requested by Owner

Three independent agents reviewed authentication/permissions, financial workflows, and the remaining business workflows. Each supplied a separate synthetic test module; the primary agent reviewed and executed them sequentially against the shared isolated environment. No agent changed application code, production data, database constraints or security configuration.

**Latest follow-up run: 833 assertions, 817 passed, 16 failed.** These are executed assertions, not 833 unique endpoints or a sum with the preceding 790-check run. The initial nine failed assertions in this latest run overlap earlier findings. Earlier focused reconciliation status/scope failures remain documented above even though those focused assertions were not repeated in this run. Original 68 passing backend regression tests and Office rendering evidence remain applicable; application source was unchanged in the follow-up.

Additional successful coverage:

- **18 partner browser assertions passed:** actual username/password form submission for distribution, channel and MAC accounts; seven distribution pages (including pending-request edit and own invoice), three pages each for channel/MAC, and distribution-only route redirects for those types. A local bridge selected the unchanged partner-host SPA; external images, fonts and stylesheets were blocked. This validates login/navigation/rendering behavior, not visual styling or every form submission.
- Valid decoded partner avatar upload and owner read; anonymous and foreign partner denial. An initial corrupt PNG fixture was replaced with a valid generated PNG; its earlier libpng failure is not an application finding.
- Invalid-bearer precedence, employee/partner authentication realm separation, all remaining partner read APIs/type gates, password confirmation and current-password checks, token revocation and restored synthetic sessions.
- Seeded purchase-order downstream transitions and terminal-state protection; invalid vendor/quantity and registration input validation. Schema-complete synthetic PO seeding deliberately bypassed the already-broken creation endpoint and does not certify that creation succeeds.
- Support attachment ownership, assignment changes, invalid HTML rejection and immediate loss of technician scope. The anonymous direct upload URL returned SPA HTML, not private image bytes; its initial HTTP-200-only assertion was corrected. **No direct attachment disclosure was demonstrated.**
- Channel payment identical retry, duplicate-row prevention, foreign subscriber rejection, mixed-batch atomic rollback and concurrent saves; commission adjustments/finalize/unfinalize, finalized amount preservation and payout ledger agreement.
- Two independent local application processes used the same synthetic database/signing configuration. Revoked employee writes and private reads were rejected across workers; employee account lock was shared across canonical login aliases.

### Six additional reproduced issue groups

| Finding | Local runtime evidence | Scope / priority |
|---|---|---|
| Applicant sensitive data visible to ordinary staff | Synthetic foreign applicant with a distinctive NID was returned by staff registration listing. Route uses authentication only; controller selects all columns/all creators. | High privacy concern: NID/address and the `internet_password` column are included in the response shape. No real passwords were seeded, returned or inspected; this is not a claim about populated production rows. Validate staff visibility requirements and minimize fields. |
| Malformed financial amount overwrites saved payment | Saving a valid payment, then sending `amount_paid: 'not-an-amount'`, returns 200; database payment becomes `0.00`. Two assertions fail; synthetic balance was restored. | High integrity concern. Reject invalid amounts before writing; parsing currently falls back to zero. |
| Partner login alias evades account lock | Five failed attempts lock the user-ID login (429); the same account's company-name alias with correct password succeeds (200). | Medium authentication hardening defect; failed-attempt limits must resolve the canonical reseller first. No production guesses were made. |
| Partner lock is independent per worker | Worker A rejects the locked partner user ID with 429; worker B accepts the identical account/password with 200. | Medium authentication hardening defect. Partner limiters still use per-process memory. Employee shared PostgreSQL limiter passed the equivalent cross-worker canonical-alias check. |
| Ordinary read-session revocation lags across workers | Worker B caches staff2's own work read; logout on A causes A to reject the token but B still returns 200. B rejects sensitive employee reads and writes with 401. | Medium residual revocation window for cached ordinary reads, bounded by the configured hot-cache TTL (60 seconds). The test demonstrates immediate stale access, not that access lasts beyond the configured bound. |
| Repeated partner-advance application returns 500 | First apply succeeds; repeating the same advance returns 500 with an already-adjusted-state error. | Reliability/error-handling defect. No double adjustment was demonstrated. Should produce a controlled conflict/validation response. |

### Reviewed but not established as reachable/runtime vulnerabilities

- Modern reconciliation details/PDF queries lack reseller URL scoping, but Office financial read grants are global. The mismatch is real; unauthorized partner data theft has not been demonstrated.
- Legacy partner settings password-change still has a plaintext comparison fallback, requiring an existing valid partner session and a plaintext row. No such row was seeded in this phase; partner login rejects plaintext.
- Commission payout insertion has no apparent request deduplication in source. Duplicate payout through client retry was not asserted in this run; classify as a follow-up integrity risk, not a reproduced defect.
- The separate legacy billing router has a no-op permission helper but is not mounted/imported. It is not a demonstrated reachable authorization bypass.
- Failed prerequisite reconciliation states still prevent successful approved-month lock certification. No schema changes were made to fabricate success.

All test application listeners and the portable test database were stopped after evidence collection. Production remains unchanged by this follow-up.
