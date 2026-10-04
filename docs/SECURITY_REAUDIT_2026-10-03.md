# Repeat defensive assessment — 2026-10-03

Three agents re-reviewed current authentication, API/financial/upload authorization and runtime/dependency exposure. This round did not change application code or production data. Controller and concurrency reproductions used isolated mocks. Findings establish reviewed code behavior, not successful exploitation of production.

## Confirmed remaining code issues

| Priority | Finding | Attack prerequisites / evidence |
|---|---|---|
| High | Onboarding view grants permit editing others' records and approvals | Authenticated employees.view or appointment_letters.generate account plus target ID. Mock PUT returned 200, forged a management approval and changed linked reseller login. Routes line44; controller lines529,549,606,651. |
| High | Foreign reseller payment ownership is not enforced | Financial endpoint access plus another reseller's valid user ID. Empty ownership lookup does not reject; upsert conflicts on user_id/month. Mock returned200 and wrote. Single handler lines419,445,458; bulk496,532,548. Target reseller/month lock bypass is a potential additional consequence. |
| High | Billing read grants authorize financial writes | billing.logs.view or billing.monthly_summary.view passes canFinancials. Mock product creation returned201 with view permission only. Channel partner routes lines27-35. |
| High | Revoked-token cache repopulation race | Existing valid/stolen token plus revocation overlapping authentication permission lookup. In-flight request repopulates old version after eviction; next revoked-token POST passed mock hot cache. Auth middleware lines189-234. Cross-worker invalidation also remains local. |
| High, conditional | Employee legacy forced-password flag persistence fails open | Guessable legacy-password account plus DB UPDATE failure. Login mock still returned200 and cookie; protected POST passed with flag absent. Employee auth controller lines117-120. Live account prevalence was not measured. |
| Medium | Private NID files lack object-level authorization | Any authenticated account plus another employee's filename. Gate checks login only, not ownership/HR authorization. Middleware lines47-54. Anonymous access is separately fixed. |
| Medium | Employee-ID casing multiplies account attempt budget | Anonymous attacker varies case; account lookup is case-insensitive while limiter keys are not. Mock keys differ for same account. Per-IP limiter still applies. Auth routes line24; auth controller line55. |
| Medium | Revoked expired tokens can force new sessions to logout | Possession of authentic token expired less than24h ago. Loose logout omits current-version verification; mock proceeds to version bump. Auth middleware lines263-273; partner loose logout analogous. This is session denial of service, not demonstrated takeover. |

## Live verification

- Anonymous employee/reseller/self/support endpoints returned401.
- Ordinary and percent-encoded NID URLs returned401.
- Sensitive-file URL responses had exactly the same SHA256 as index.html: SPA fallback, not evidence of secret exposure.
- Public office and partner front doors returned plaintext HTTP200. No TLS listener was present; coordinated DNS/TLS cutover remains outstanding.
- External web connections succeeded. External database/backend/worker connection attempts timed out; timeout is not proof of complete network isolation. Backend and worker listeners were loopback-only.
- Firewall is active; SSH password authentication remains enabled, with connection limiting and a deployment-client exception. Fail2ban is inactive.
- Fresh firewall inspection showed only the worker deny rule among the earlier explicit backend denies. Other backend services currently remain protected by loopback binding; do not claim all explicit deny rules persist.

## Advisory reachability, not demonstrated exploits

- Authenticated partner profile-image uploads reach the vulnerable Sharp decoder; no working native exploit was demonstrated.
- Authenticated billing email requests supply recipient addresses to Nodemailer without a length cap. Parser DoS has a plausible input path, but this review did not reproduce it. Arbitrary raw/file/URL sendMail inputs were not found.
- Puppeteer FTP/archive advisories chiefly concern setup/download paths; no arbitrary public download URL/archive input was found.
- Worker remains loopback and API-key protected. A public JSON-parser DoS path would require explicit public exposure. Chromium's disabled sandbox weakens containment if a browser exploit succeeds, but no such exploit was demonstrated.
- Spreadsheet isolation tests still pass. V8 heap limits do not bound all native Buffer/RSS allocation; no worker escape was found.

Priority order: fix authorization on financial/onboarding mutations, enforce NID ownership, prevent stale auth-cache repopulation, make employee forced-change enforcement fail closed, canonicalize account limiter identifiers, validate logout token versions, and complete coordinated HTTPS cutover.

## Authorized remediation

The Owner subsequently requested fixes. All eight code findings have implementation changes and regression coverage:

- Financial writes use bill-generation permission; discount writes use discount permission. Existing read grants retain read access. Onboarding writers and approval reviewers are checked separately; supplied approver names cannot impersonate reviewers.
- Single and bulk payments use one transaction, check every user belongs to the URL reseller before writing, lock reconciliation/user/payment rows, reject approved months and reseller-mismatched existing payments, and qualify conflict updates by reseller. Mixed-invalid batches roll back together.
- Authentication has bounded per-user in-flight generation tracking, preventing revoked cache refill without coupling unrelated users. Writes recheck DB version/status after permission resolution. Employee legacy password migration fails closed. Account limiter casing is canonicalized. Employee/partner logout validate versions and use conditional version updates.
- NID files require ownership or users.manage, use private/no-store caching, and request fresh DB authentication even for GET. Outages cannot fall back to stale document access.
- Invoice recipients use bounded single-mailbox validation before Nodemailer parsing.
- Missing backend firewall allow rules were replaced by verified IPv4/IPv6 deny rules. Local reverse-proxy health remained200.
- Standard deployment gained BackendOnly mode so unrelated concurrent UI edits are preserved and frontend hash markers are not falsely advanced.

Validation: 33 security regression tests passed locally and on the production runtime, changed JavaScript syntax checks passed, deployment-script PowerShell parsing passed, and backend-only dry-run passed.

Deployment completed successfully using rolling backend-only deployment. Both backend readiness gates and reverse-proxy health passed; post-deployment health returned200. Ordinary and encoded NID URLs returned401 anonymously. Four payment SQL statements were validated with EXPLAIN inside a production read-only transaction and rolled back without executing payment writes. Unrelated frontend changes and frontend hash markers were preserved.

Residual limits: HTTPS requires coordinated DNS/data cutover; Sharp/Nodemailer major/native dependency compatibility work remains; ordinary reads retain the short auth-cache freshness window, while writes and NID reads require fresh authentication. Payment row locking does not constitute a redesign of the entire financial reconciliation lifecycle.

## Additional hardening (HTTPS/DNS excluded by Owner)

Permission revocation now records explicit deny overrides in the same transaction as token-version invalidation; personal metadata reads require fresh authentication. Financial writers and reconciliation approval share transaction-scoped month advisory locks, including months without reconciliation rows. Ownership, finalized-month checks and commission balances are enforced within writing transactions.

Static approval rendering escapes stored text, disables JavaScript and restricts browser requests. Image uploads validate raster signatures and enforce pixel/time limits. Worker API authentication precedes JSON parsing. Invoice transport disables file and URL attachment access.

Updated SheetJS to the official 0.20.3 distribution, Sharp to 0.35.5, Nodemailer to 10.0.13 and Puppeteer to 25.12.0. Browser compatibility adapters support asynchronous executable-path resolution and SDK connection checks. Both manifests require Node >=22.12.0; development uses built-in node --watch. Server and worker npm audits now report zero findings, including development dependencies.

Validation before deployment: 52 regression tests passed, manifest/lock consistency and changed JavaScript syntax checks passed. Linux native image processing, stream-only mail rendering and secure Chromium screenshot/PDF smoke checks passed in an isolated staging directory. HTTPS/DNS remains explicitly outside this round. These checks do not establish that every possible attack is prevented.

Additional hardening deployed successfully with BackendOnly rolling reload. Live: 52/52 regressions pass; server and worker full npm audits each report zero vulnerabilities. API and worker health return 200; ordinary and encoded protected NID names return 401; malformed unauthenticated worker JSON returns 401 before parsing. Production Sharp, stream-only mail, disabled-script screenshot/PDF and blocked loopback browser requests pass. Financial lock SELECT statements pass against the live schema in a rollback-only transaction for a synthetic nonexistent reseller (no writes). PostgreSQL disallows FOR UPDATE in READ ONLY transactions, so the smoke used BEGIN followed by ROLLBACK instead. HTTPS/DNS and concurrent frontend/mobile edits were excluded.
