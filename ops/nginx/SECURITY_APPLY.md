# Active vhost security verification

These snippets are staged configuration; creating them does not change the live
server. Apply to the actual active office and partner vhosts after reviewing
`nginx -T` locally. Keep configuration output private because it can contain
internal topology. Preserve existing bare-IP HTTP access until the TLS cutover.

1. Copy `spa-security-headers.conf` and `uploads-via-api.conf` to the server's
   nginx snippets directory. Include the header snippet in each SPA server and
   each static location that sets its own `add_header` (especially assets and
   index.html). Do not add a second CSP to API responses already using Helmet.
   If a static location already sets CSP, edit that single policy to include the
   framing/object/base protections instead of emitting competing policies.
2. Replace direct `/uploads/` aliases with the uploads snippet. Do not leave an
   earlier regex location or another server serving the same files directly.
   Check the upstream is the existing loopback API and forwards the request
   Cookie unchanged. For TLS servers retain the existing HSTS directive and
   repeat/include it in locations with their own header directives. Do not add
   HSTS to bare-IP HTTP vhosts.
3. Check `nginx -t`, then reload only after success. Verify SPA shell and a real
   hashed asset both return framing/nosniff/referrer headers. Verify an identity
   scan returns 401 without a session and 403 for an authenticated account lacking
   permission; test an allowed account separately. Use an actual existing scan
   privately, rather than inventing a filename whose 404 proves nothing.
4. Verify both office and partner front doors and both address families where
   DNS publishes IPv6. Check ordinary profile images and the upload health marker
   still behave as intended. Ensure protected responses keep `private, no-store`.

## Firewall verification before any rule changes

Record listeners using `ss -lntup`, enabled rules using `ufw status verbose` or
`nft list ruleset`, and cloud/provider firewall rules. Keep full output private.
Confirm API, worker and database listeners bind loopback, rather than relying
only on an incoming firewall deny. Test their public reachability from an
independent machine; a localhost connection is not an external exposure test.

Before applying an allowlist, identify the actual SSH port, authorized management
source addresses, monitoring routes, web front doors and any required DNS/mail
services. Preserve the established SSH session and verify a second management
connection succeeds before closing it. Never enable a generic firewall profile
that omits the current management port. Review IPv6 rules as well as IPv4.

Restrict unused public FTP/control-panel/database/API/worker access only after
confirming the service's role. Do not copy historical port numbers as policy;
document the approved service list with `${SSH_PORT}`, `${ADMIN_CIDR}` and other
placeholders. After an approved change, externally verify required front doors
still work and restricted services are filtered/closed. Application deployment
and lockfile updates do not themselves change firewall rules or live nginx.
