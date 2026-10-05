# Security audit — 2026-10-04

Target: https://office.speednetkhulna.com/
Method: bounded unauthenticated GET requests, local source review, existing offline tests and isolated mocked reproductions. No production writes, real login attempts, exploitation, load testing, server access or configuration changes. Local source findings are not proof of deployed production behavior. No critical compromise confirmed.

## Findings

1. MEDIUM — Live HTML CSP lacks default-src and script-src. Observed `frame-ancestors 'self'; object-src 'none'; base-uri 'self'`. These protect framing/objects/base but do not restrict inline or external script execution if an injection exists. API responses carry a separate Helmet policy permitting unsafe-inline/unsafe-eval, which does not protect the nginx-served document. Fix: compatible document-level nonce/hash CSP and restrictive script/default sources; remove eval allowance after checking the build. No XSS injection confirmed.

2. MEDIUM — Native-client header is spoofable and exposes JWT to JavaScript. authController.js uses presence of X-App-Version as its only native signal for login/refresh JSON token inclusion. Isolated refresh reproduction with a browser-settable header returned a mock JWT (200). An existing same-origin XSS can call refresh with this header to extract a reusable bearer token despite HttpOnly cookies. Authentication is still required. Fix: distinct native authentication flow or stop returning bearer credentials on cookie-authenticated browser refresh; a stronger static header is not a client identity boundary.

3. MEDIUM — Login account throttles count aliases independently; stores are process-local. Login accepts employee ID/email/phone, while limiter keys derive from the supplied identifier, not canonical account ID. Mock reproduction generated distinct keys for each alias. Rate limit configuration supplies no shared store. Multiple backend processes therefore enforce separate counters and admin unlock affects the receiving process. Fix: canonical account-based counters in a shared store with a coarse IP limiter; keep unknown identifier throttling. Production multiplicity and actual aggregate thresholds were not probed.

4. LOW/MEDIUM — Stated 30-day absolute session cap can extend to nearly 37 days. Refresh checks session_start against 30 days and then unconditionally issues a 7-day JWT. Authentication does not enforce session_start. Mock refresh at age 29.9 days returned a 7-day token. Fix: cap JWT and cookie expiry to remaining absolute session lifetime and validate absolute age during authentication.

5. MEDIUM, conditional — Plaintext password compatibility remains. Both employee and partner login accept stored non-bcrypt plaintext and migrate only on successful login. Dormant rows would remain plaintext if any exist; no database access was performed, so their existence/count is unknown. Fix: private aggregate audit of hash format, followed by an authorized migration/reset plan; never export passwords.

6. LOW — Untrusted Origin is blocked but produces HTTP 500. Observed GET /api/auth/me with Origin https://untrusted.example => 500 rather than normal 403. No allow-origin header granted, no bypass demonstrated. Fix: handle rejected CORS as a controlled 403 and suppress expected rejection noise.

## Verified protections

- HTTPS root 200; HTTP root 301 to HTTPS; normal certificate verification succeeded.
- Root emits HSTS (31536000, includeSubDomains), nosniff, SAMEORIGIN, no-referrer and no-store.
- Anonymous /api/auth/me returns 401.
- /.env and /.git/HEAD return byte-identical SPA HTML, not environment variables or Git metadata. Their 200 status is not a leak finding.
- 27 selected offline tests passed: auth, API, permissions and uploads. These validate local code, not deployed production behavior.

## Limits and priorities

Prioritize native-token exposure, document CSP and shared/canonical login throttling. Then correct absolute expiry and audit legacy password rows. Authenticated cross-role IDOR, SQL injection, stored XSS, production cookies, deployed nginx configuration, dependencies and infrastructure were not exhaustively assessed. Edge limiter configuration in the repo is marked staged; its production activation was not checked. Do not label the site fully secure from this audit.

## Remediation deployed — 2026-10-05

- Browser Origin/Fetch Metadata prevent app-version spoofing from exposing login JWTs; refresh JSON JWTs additionally require bearer authentication. Native bearer clients remain covered by regression tests.
- JWT/cookie refresh duration is bounded by the remaining 30-day absolute lifetime; authenticated requests enforce absolute age.
- Login account aliases resolve to the same account ID. PostgreSQL-backed, atomically updated and hashed counters are shared across workers. Admin unlock uses the middleware's supported resetKey API. Expired counter retention is bounded.
- Office production HTML has restrictive script/default CSP via nginx and a production-only HTML meta policy. Inline stylesheet compatibility remains; inline scripts/eval are blocked. Removed the HTML inline font-loading handler.
- Rejected CORS origins now return a controlled 403 rather than 500.
- One employee plaintext password row was converted to bcrypt without changing its password. Temporary-password change is required for that account. Both employee and partner login reject plaintext rows; plaintext count is now zero in both tables.
- Scoped application backups and nginx backup were made before changes. Both API workers passed readiness checks after sequential reloads.
- All 68 local backend tests passed; selected production regression tests passed. Real PostgreSQL smoke verified shared increment/reset/decrement and account alias resolution in a rollback-only transaction.
- Live Office root returns the restrictive CSP; an untrusted Origin receives 403; readiness is OK. Browser login form rendered with no recorded JavaScript/CSP errors.
- Authenticated workflows were not exhaustively browsed. Partner frontend CSP template/build changes remain staged locally; the live nginx CSP change was limited to the Office site.
