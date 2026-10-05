# Authenticated workflow fixes — 2026-10-05

## Outcome

The Owner requested fixes using multiple agents. Three agents implemented authentication, financial, and other workflow changes; peer review identified additional PDF delivery, pool acquisition, and purchase-order allocation issues, which were also fixed.

Final validation against a fresh isolated database restored from production **schema only**: **960/960 authenticated API/browser assertions passed**. Backend suite: **101/101 tests passed**. Browser assertions include 59 Office routes, four role pages and browser login, plus 18 partner real-login/navigation checks. No production rows were copied and no production workflow, configuration or deployment change was made in this fix phase.

## Changes

| Area | Final behavior |
|---|---|
| Partner login | User ID, contact number and company-name aliases resolve to one canonical account; PostgreSQL account/IP counters apply across workers. Plaintext password-change fallback removed. |
| Employee authentication | Every authenticated read/write verifies current shared session version/status. Cross-worker logout, account deactivation and permission revocation invalidate cached sessions. Authentication returns 503 when database state cannot be verified. |
| Applicant data | Staff registration lists contain their own submitted records only; managers with existing `support.router.manage` may list all. Provisioning passwords are omitted from creation/list responses. Free-ID writes require that management permission. |
| Financial amounts | Malformed API amounts are rejected with 400 before mutation. Single/bulk payments preserve prior amounts on validation failure. |
| Purchase orders | Required legacy vendor/date fields populated. Monthly transaction advisory lock and maximum numeric suffix allocation prevent concurrent duplicate numbers and suffix reuse after deletion. |
| Registration/directory/audit | INSERT arity and bind counts match schema; directory joins compare text identifiers; audit reads map actual immutable-schema fields to existing response names. |
| Reconciliation | Current and legacy completed states are protected. Modern details/PDF require matching reseller ID. Missing records return 404; inappropriate repeated transitions return controlled conflict/permission responses. |
| Reports | PostgreSQL dates normalize to the Bangladesh business month. PDF data reads use actual commission settings. Frontend receives a protected scoped download URL; download streams PDF bytes with private/no-store headers. |
| Transactions | Product deduction reads reuse the held transaction client, avoiding a second pooled connection and pool exhaustion. |
| Advance/finalization errors | Repeated advance apply returns 409; missing reseller finalization returns 404; malformed IDs/months return 400; duplicate finalization returns 409. |

## Migration prerequisite

`server/migrations/20261005_reconciliation_statuses.sql` extends the reconciliation CHECK to `draft`, `pending`, `approved`, `rejected`, `reconciled`, `finalized`. It preserves existing status values and rows, runs atomically, and uses bounded lock/statement timeouts. Apply this migration before the new reconciliation workflow code is enabled on a database with the older three-state constraint.

The migration was applied and reapplied only in local QA. Record counts remained unchanged and an unsupported status was rejected in a rolled-back probe. Historical reconciled/finalized rows remained protected by integration tests. A fresh synthetic database was used for the final run because approved records correctly reject deletion; their immutability trigger was not disabled or weakened.

The exact reviewed migration is explicitly exempted from SQL-dump ignore rules. Other database dumps and local QA artifacts remain ignored.

## Validation details

- Original failure cases pass, including foreign applicant NID isolation, unchanged payment balance after malformed input, partner alias/shared-worker lock, stale-session rejection, procurement creation, directory/export, audit reads, registration creation and both reconciliation workflows.
- Actual authenticated PDF bytes verified by content type and `%PDF` signature; anonymous/staff and mismatched-reseller downloads denied.
- Concurrent purchase orders produced distinct document numbers. Concurrent channel payment saves remained one authoritative row; mixed foreign batches rolled back atomically.
- Ordinary staff reads, writes and private reads reject revoked sessions on a second application process. Employee and partner rate limits apply across worker processes and canonical aliases.
- Unit regressions cover fail-closed authentication during database outage, legacy locked statuses/business-month boundaries, transactional client reuse, schema bindings/privacy and resource scoping.
- `git diff --check` passed; no QA artifacts or credentials were staged.

## Operational limits

These are local verified fixes, not a live-production deployment claim. Authenticated reads now become temporarily unavailable during database outages because stale cached authentication is no longer accepted. External WhatsApp/SMS/SMTP/router/provisioning integrations were not exercised. Browser checks validate login/navigation/rendering, not every UI form or visual styling; partner external fonts/images/stylesheets were blocked in QA.

Commission payout retry deduplication remains an unconfirmed source-observed follow-up risk and was not silently added as a new schema/API contract. Existing audit events with null prior amounts continue to show null calculated deltas. The unmounted legacy billing router is not treated as a reachable vulnerability.

The earlier audit report records historical failures; this document records the verified fixed state. Test services were stopped after final evidence collection.
