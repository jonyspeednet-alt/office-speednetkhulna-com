# Security recheck — 2026-10-05

Scope: five read-only public HTTP requests to the requested Office domain, local source review, and an in-memory controller mock. No authentication attempts, production financial writes, configuration changes, exploitation, or load testing. Local source has not been proven identical to the deployed backend. Mock results do not establish production database behavior.

## Findings

### 1. Commission payment retries lack application idempotency — medium, local source/mock confirmed

The permission-gated commission-payment controller inserts a new payment for every accepted request. The inspected table initialization has no unique request key; `reference_no` is ordinary text. Repeating an identical synthetic request produced two 201 responses, two rows and a total of 200 for a requested payment of 100. Transaction locks serialize requests but do not deduplicate them.

Evidence: `server/controllers/channelPartnerController.js:977`, insert at line 1030; `server/utilities/channelPartnerInit.js:282`; permission gate in `server/routes/channelPartnerRoutes.js:191`.

Impact: authorized retries/double submissions can inflate recorded partner payouts and reduce closing balances. This is accounting integrity risk, not evidence that an anonymous user can transfer money. Production constraints and runtime remain unverified.

Fix: accept a scoped idempotency key, enforce database uniqueness, and return the previously committed result on retry. Do not deduplicate legitimate payments merely because amount/date match.

### 2. Financial audit failure returns 500 after payment commit — medium, local source/mock confirmed

`withChannelMonthTransaction` commits before returning. The controller then awaits `logResellerFinancialChange(pool, ...)` outside that transaction. A synthetic audit exception caused status 500 with an additional payment already recorded in the mock. An actual database transaction was not executed; commit ordering was independently verified in source.

Evidence: `server/utilities/channelFinancialLock.js:51`; `server/controllers/channelPartnerController.js:1073`; audit INSERT in `server/utilities/resellerFinancialAudit.js:125`.

Impact: a user sees failure although payment succeeded; retry combines with finding 1 to create duplicates. The corresponding financial audit record may be absent.

Fix: write the mandatory financial audit using the same transaction client before commit, or use a transactional outbox. Add a meaningful rollback/retry integration test.

### 3. Duplicate security headers on API responses — low, live confirmed

The live API returns combined duplicate HSTS, X-Frame-Options and X-Content-Type-Options values, such as `SAMEORIGIN, SAMEORIGIN` and `nosniff, nosniff`. These are configuration hygiene findings; no browser protection bypass was demonstrated. Root HTML has a CSP including `frame-ancestors 'self'`, and API responses also carry CSP.

Fix: choose one authoritative header writer or configure the proxy to replace upstream duplicates. Verify final responses and browser behavior.

## Passing live observations

- HTTPS root: 200; CSP, HSTS, nosniff and framing controls present.
- HTTP root: 301 to HTTPS.
- Anonymous `/api/auth/me`: 401, authentication required.
- Health response: minimal status/check/timestamp, no stack trace or credentials.
- Health request with an untrusted Origin: 403, no allow-origin grant.

## Limits

No critical or high vulnerability was confirmed in this narrow pass. SQL injection, XSS, authenticated IDOR, upload privacy, session revocation, login throttling, TLS protocol/cipher configuration and real financial workflows were not comprehensively tested. Findings 1–2 need isolated real-database integration validation and deployed-code comparison before a production exploit claim. No production changes were made.
