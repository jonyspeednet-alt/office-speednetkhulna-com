# Security review — 2026-10-03

Three parallel agents reviewed authentication/authorization, API/upload handling, and deployment/edge configuration. This was a bounded defensive assessment; it does not establish that the service is immune to attack.

## Confirmed issues fixed

- An uncached JWT could recover privileges during database outages. Authentication now fails closed; revoked/deleted/deactivated-user cache entries are evicted.
- Custom role names could bypass all-access role assignment restrictions. Stored role permissions are now checked.
- Role invalidation happened before transaction commit. It now happens after commit.
- Partner forced-password-change persistence failures could proceed with login. Login now fails closed.
- Onboarding POST/PUT bypassed the self-approval check used by status PATCH. All transitions share authorization.
- Work-report multipart uploads bypassed the attachment limiter. Both upload routes share the limiter before storage.
- Untrusted spreadsheets were parsed on the HTTP event loop. Parsing now uses bounded workers, deadlines, concurrency and worksheet limits. This mitigates exposure; it does not resolve the underlying SheetJS advisories or impose an OS memory limit.
- Live nginx served identity scans directly, bypassing Express authentication. An anonymous scan URL returned 200 before the fix and 401 after uploads were routed to Express. Existing scans received owner-only filesystem permissions; new NID uploads create private files before writing. Encoded NID paths are decoded before authentication checks, and identity scans use private/no-store caching.
- Internal backend ingress rules were tightened and SSH connection rate limiting applied without disabling current access.
- nginx templates now preserve security headers in locations with their own add_header directives; redirect targets use canonical hosts. PHP fallback requests no longer follow redirects.

## Validation and limits

- Six API regression tests and one encoded-upload regression test passed locally; seven focused authentication mock scenarios passed in the agent review. Changed JavaScript syntax checks and whitespace checks passed. All six API tests also passed on the deployed production runtime.
- Live nginx configuration test passed, reload succeeded, application health returned 200, and anonymous identity-scan access returned 401.
- Compatible lockfile updates reduced production npm audit entries from 20 to 14: 12 high and 2 moderate, zero critical. These entries include dependency chains and are not fourteen independently proven exploits. No forced major upgrade was performed.
- Database listens on all interfaces but external connection attempts timed out. Firewall rules restrict database ingress to existing source ranges; this review did not prove public database access.
- HTTPS is not active on the current host. Both application DNS names currently resolve elsewhere; a coordinated DNS/TLS cutover is required to avoid split-brain writes.
- SSH password authentication remains enabled. Connection rate limiting reduces brute-force exposure; key-only authentication requires a verified usable key and recovery path.
- Auth-cache invalidation remains process-local. Other workers can retain old permissions for the configured hot-cache window.
- SheetJS, Puppeteer dependency chains, Nodemailer, Sharp and uuid/gaxios retain audit findings requiring further compatibility work. Spreadsheet import routes already reject spreadsheets through their image-only upload filter; this pre-existing functional issue was not changed.
- Previously cached identity scans cannot be recalled by a server-side fix.

## Deployment outcome

Backend security changes and compatible dependency lock updates were deployed using the standard rolling deployment. Both backend instances and the reverse-proxy health gates passed. Post-deployment health returned 200; ordinary and percent-encoded identity-scan URLs both returned 401 anonymously.

The initial SSH connection rate limit interrupted deployment because the deployment tool opens multiple legitimate SSH connections. A narrow rule now exempts only the current deployment-client IP while retaining rate limiting for other sources. Replacing this with fail2ban was rejected by automatic approval review; fail2ban was not installed. If the deployment client's public address changes, the exception must be updated.

Live upload routing, identity-file permissions and firewall changes were applied. The additional PHP/canonical-host/header edits are repository templates; they have not been installed as live edge configuration. HTTPS deployment remains blocked on coordinated DNS/data cutover, for which clarification was requested.
