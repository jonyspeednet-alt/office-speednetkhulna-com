# Full Security Red Team Audit — Speed Net Khulna Office Management System

**Audit Date:** 2026-12-01 / 2026-12-02  
**Target Systems:**  
- Primary Office Portal & API: `https://office.speednetkhulna.com` (`${PROD_IP}`)  
- Partner Self-Service Portal: `https://partner.speednetkhulna.com` (`${PROD_IP}`)  
- Source Repository: `jonyspeednet-alt/office-speednetkhulna-com` (`main` @ `54f022c`)  
- Infrastructure: Owner Ubuntu `24.04.2 LTS` VPS, PostgreSQL 16 (`office_db`), Nginx, `sslh`, PM2 (`5002`/`5003`), Headless `whatsapp-worker` (`127.0.0.1:4010`), `technician-app`  

**Authorization & Safety Boundaries:** Authorized defensive red-team assessment. All checks followed strict read-only and non-destructive principles: zero live DB mutations, zero brute-force attempts against real accounts, zero SMS/WhatsApp/email/biometric door sends, zero exposure of customer PII, passwords, tokens, keys, or literal public IP addresses (`${PLACEHOLDERS}` used per `.github/hooks/pre-commit`).

---

## Companion Deliverables in `docs/security/`

1. [EXECUTIVE_SECURITY_SUMMARY.md](EXECUTIVE_SECURITY_SUMMARY.md) — Leadership verdict and direct answers to the 10 priority questions
2. [EXTERNAL_ATTACK_SURFACE.md](EXTERNAL_ATTACK_SURFACE.md) — Phase 1 DNS, CT, TLS/ciphers, HTTP headers, CORS, and port scan evidence (`RT-A-01`..`RT-A-05`)
3. [API_AUTHORIZATION_AUDIT.md](API_AUTHORIZATION_AUDIT.md) — Phases 2–5 & 7 authentication, RBAC, 8 prior concerns, upload, and supply-chain audit (`RT-B-01`..`RT-B-10`, `RT-C-01`..`RT-C-05`)
4. [VPS_INFRASTRUCTURE_AUDIT.md](VPS_INFRASTRUCTURE_AUDIT.md) — Phase 6 OS, SSH, XRDP, UFW, PostgreSQL, Nginx, `.env.production`, and backup audit (`RT-D-01`..`RT-D-05`, `RT-E-01`..`RT-E-02`)
5. [SECURITY_REMEDIATION_ROADMAP.md](SECURITY_REMEDIATION_ROADMAP.md) — Prioritized P0–P3 remediation schedule
6. [SECURITY_REGRESSION_TEST_PLAN.md](SECURITY_REGRESSION_TEST_PLAN.md) — Automated API tests & infrastructure smoke checks

---

## Executive Priority Conclusions (Top 10 Questions)

| # | Priority Question | Verified Conclusion |
|---|---|---|
| 1 | **Can a random internet attacker access the system?** | **Not directly through login/API without credentials**, because auth/JWT/bcrypt/rate-limits hold. **Yes via VPS credential compromise (`22/tcp`, `80/tcp sslh`, `3389/tcp XRDP` with weak 6-digit password & no Fail2Ban)** or **on-path plaintext `http://` session hijacking** (`COOKIE_SECURE=false`). |
| 2 | **Can an attacker bypass login?** | **No cryptographic or logic bypass exists on `main` (`54f022c`).** HS256 pinned, 90/90 staff & 39/39 resellers bcrypt-hashed, 5/15m per-account + 60/15m per-IP DB rate limits, generic `401` errors, online reset disabled. Gaps remain in 8-char password complexity and missing MFA (`RT-C-02`). |
| 3 | **Can an ordinary employee become admin?** | Ordinary Staff/Technicians **cannot** (after `36f9548` fixed `roleController.js`). **However, any holder of `permissions.manage` (currently `1` active non-`all_access` user) CAN self-escalate to `system.all_access` via `POST /api/permissions/update` (`RT-B-01`).** |
| 4 | **Can one office/partner access another office's data?** | **Partners (`/api/partner/*`) are properly isolated** to `req.reseller.id`. **Branch office employees (`14` staff in Boyra/Gollamari/Sonadanga) CAN query org-wide customers via `GET /api/support/customers/search` (`RT-B-06`)**, read global SMS logs (`RT-B-07`), and read company-wide marketing reports (`RT-B-09`). |
| 5 | **Can customer information be extracted?** | Unauthenticated outsiders need host/HTTP compromise first. Authenticated non-tech `support.ticket.view`/`create` holders (**`20`** non-`all_access` users) can scrape `network_customers` globally (`RT-B-06`), all **`51`** `support.ticket.view` holders (incl. 31 Technicians) can dump `sms_logs` (`RT-B-07`), and Technicians see `is_internal` comments (`RT-B-05`). |
| 6 | **Can the VPS or PostgreSQL DB be reached from the internet?** | **VPS: Yes** (`22, 80, 443, 3389` open). **PostgreSQL (`5432`): No direct internet access** (UFW default-deny + `pg_hba.conf` `0.0.0.0/0 reject`), though `postgresql.conf` binds `listen_addresses = '*'`. Host compromise via SSH/XRDP grants full local DB control. |
| 7 | **Top 5 most dangerous attack paths?** | **(1)** SSH/XRDP 6-digit password guess (`officemgt` -> `sudo`/DB/secrets); **(2)** `permissions.manage` self-grant `all_access` (`RT-B-01`); **(3)** Cleartext `http://` MITM cookie theft (`RT-A-03`/`04`); **(4)** 54-user WhatsApp session hijack + global customer/SMS extraction (`RT-B-04/05/06/07`); **(5)** Ransomware/disk loss with off-site Mega backups dead since Nov 25 & `0777` WAL dir (`RT-D-01/02`). |
| 8 | **What must be fixed immediately (0–48h)?** | Disable SSH password auth & delete `3389/tcp` XRDP, enable Fail2Ban, un-multiplex SSH from port `80`, rotate `officemgt` passphrase; restore off-site cloud backups & `chmod 770 backups/wal`; patch `permissionController.js` `all_access` guard; enforce HTTP->HTTPS 301 + `COOKIE_SECURE=true`. |
| 9 | **What can wait (1–4 weeks)?** | Support comment/search/SMS isolation (`RT-B-05..07`), invoice email authZ (`RT-B-08`), route-visit & upload controller gates (`RT-B-09..10`), leave race lock (`RT-C-01`), TLS cipher tightening & CSP deduplication (`RT-D-03`), `ROUTER_VAULT_KEY`/`BIOMETRIC_PUSH_SECRET`, `nid_number` encryption, Dependabot/CVE merges, MFA, and service OS-user isolation. |
| 10 | **What evidence proves each conclusion?** | Direct inspection of `main` @ `54f022c`, live CertSpotter/OpenSSL/curl/port scans, read-only live checks on `office` & `partner-ip` Nginx sites, `sshd -T`, `ufw status verbose`, `ss -tulpn`, `backup.log`, `.env.production` flags, non-PII `office_db` `v_effective_user_permissions` queries, and `npm audit --json`. |

---

## Audit Finding Distribution

| Category | Critical | High | Medium | Low | Total |
|---|---|---|---|---|---|
| **A. Confirmed Externally Reachable / Exploitable** | 1 | 2 | 1 | 1 | **5** |
| **B. Authenticated Vulnerabilities** | 1 | 6 | 3 | 0 | **10** |
| **C. Source-Code Weaknesses (Unvalidated in Live Prod)** | 0 | 0 | 4 | 1 | **5** |
| **D. Infrastructure Misconfigurations** | 1 | 1 | 3 | 0 | **5** |
| **E. Hardening Recommendations** | 0 | 0 | 0 | 3 | **3** |
| **Total Active Findings** | **3** | **9** | **11** | **5** | **28** |

---

## Category A — Confirmed Externally Exploitable / Reachable Vulnerabilities

### `RT-A-01` — Internet-Exposed SSH (`PasswordAuthentication yes`) With Weak 6-Digit Password & No Fail2Ban
- **Severity:** Critical | **Confidence:** Confirmed | **Urgency:** Immediate (0–24h)
- **Affected Component:** `${PROD_IP}:22/tcp` & `${PROD_IP}:80/tcp` (`sslh`), `/etc/ssh/sshd_config`, `/etc/default/sslh`, OS user `officemgt`
- **Exact Evidence (Redacted):** `sshd -T` reports `passwordauthentication yes`, `maxauthtries 6`, `x11forwarding yes`; `systemctl is-active fail2ban` returns `inactive`; UFW allows `22/tcp (OpenSSH) ALLOW IN Anywhere` and `80/tcp ALLOW IN Anywhere`; `sslh` runs as `root` with `--listen 0.0.0.0:80 --ssh 127.0.0.1:22`; `officemgt` holds `sudo`, `lxd`, and `postgres` group memberships and uses a 6-digit numeric password in deployment config.
- **Attacker Prerequisites:** Unauthenticated internet access.
- **Attack Scenario:** Low-rate credential guessing against `officemgt` over `22/tcp` or unthrottled `80/tcp` (`sslh` terminates TLS-less SSH and relays locally via `127.0.0.1:22`), exploiting a 1-million-keyspace 6-digit numeric password with zero Fail2Ban blocking.
- **Realistic Impact:** Full server root compromise, full PostgreSQL DB exfiltration/tampering, `.env.production` secret theft, and unencrypted backup destruction.
- **Externally Exploitable:** Yes.
- **Safe Verification Steps:** Inspect `sshd -T`, `ufw status verbose`, `systemctl is-active fail2ban`, `/etc/default/sslh`, and `id officemgt` read-only.
- **Recommended Fix:** Enforce `PasswordAuthentication no` + Ed25519 keys, remove `--ssh 127.0.0.1:22` from `sslh`, enable `fail2ban`, restrict UFW `22/tcp` to admin/CI IPs, and rotate `officemgt` password to a strong 24+ character passphrase.
- **Regression Test:** Check `sshd -T` reports `passwordauthentication no` and password-only SSH fails immediately.

### `RT-A-02` — Internet-Exposed XRDP (`3389/tcp`) Open to `Anywhere`
- **Severity:** High | **Confidence:** Confirmed | **Urgency:** Immediate (0–24h)
- **Affected Component:** `${PROD_IP}:3389/tcp` (`xrdp`, `Xorg :10`), UFW rule `3389/tcp ALLOW IN Anywhere` (IPv4 + IPv6)
- **Exact Evidence (Redacted):** External TCP port check confirmed `3389/tcp` open; `ufw status verbose` lists `3389/tcp ALLOW IN Anywhere` (v4 & v6); `ps` shows live desktop `chrome` (`PID 3828679`) and `wineserver` inside `officemgt`'s GUI session.
- **Attacker Prerequisites:** Unauthenticated internet access + RDP client.
- **Attack Scenario:** Attacker connects to `${PROD_IP}:3389` and guesses `officemgt`'s 6-digit password without rate limiting or Fail2Ban lockout.
- **Realistic Impact:** Full GUI desktop takeover and direct access to signed-in desktop Chrome, VS Code tunnel, `sudo`, and PostgreSQL.
- **Externally Exploitable:** Yes.
- **Safe Verification Steps:** Single TCP connect check on `${PROD_IP}:3389` and `ufw status verbose`.
- **Recommended Fix:** Delete UFW `3389/tcp` rules and run `systemctl disable --now xrdp xrdp-sesman lightdm`.
- **Regression Test:** External probe to `${PROD_IP}:3389` times out; `ss -tln` shows `3389` unbound.

### `RT-A-03` — Plaintext HTTP (`80/tcp`) Without Redirect + `COOKIE_SECURE=false` + `CORS_ALLOW_INSECURE_ORIGINS=1`
- **Severity:** High | **Confidence:** Confirmed | **Urgency:** Immediate (0–48h)
- **Affected Component:** `http://office.speednetkhulna.com/*`, `/etc/nginx/sites-enabled/office:7-125`, `secrets/.env.production`, `server/controllers/authController.js:194-201`, `server/config/cors.js:54-62`
- **Exact Evidence (Redacted):** `http://office.speednetkhulna.com/` responds `200 OK` (no `301` redirect to HTTPS); `Origin: http://office.speednetkhulna.com` yields `Access-Control-Allow-Origin: http://office.speednetkhulna.com` + `Access-Control-Allow-Credentials: true`; `.env.production` sets `COOKIE_SECURE=false`, `ALLOW_INSECURE_PARTNER_IP=true`, `CORS_ALLOW_INSECURE_ORIGINS=1`.
- **Attacker Prerequisites:** On-path/MITM network position when staff/partner connects over HTTP (`http://`).
- **Attack Scenario:** Victim opens `http://office.speednetkhulna.com`; login credentials and `token`/`partner_token` session cookies (missing `Secure` flag) traverse the network in plaintext and are intercepted or replayed.
- **Realistic Impact:** Session hijacking and credential theft across both portals.
- **Externally Exploitable:** Yes (requires MITM/on-path position on unencrypted HTTP connection).
- **Safe Verification Steps:** `curl -i http://office.speednetkhulna.com/` and `curl -I -H "Origin: http://office.speednetkhulna.com" https://office.speednetkhulna.com/api/health`.
- **Recommended Fix:** Replace HTTP `8080` SPA/API pass-through with `301 https://$host$request_uri`, remove `COOKIE_SECURE=false`, `ALLOW_INSECURE_PARTNER_IP=true`, and `CORS_ALLOW_INSECURE_ORIGINS=1`.
- **Regression Test:** Assert `http://` returns `301` -> `https://` and login `Set-Cookie` enforces `Secure`.

### `RT-A-04` — Plaintext HTTP Host Misrouting & Incomplete Partner Portal CSP (`http://partner.speednetkhulna.com`)
- **Severity:** Medium | **Confidence:** Confirmed | **Urgency:** Short-term (Week 1)
- **Affected Component:** `http://partner.speednetkhulna.com/`, `https://partner.speednetkhulna.com/`, `/etc/nginx/sites-enabled/office:7-125`, `/etc/nginx/sites-enabled/partner-ip:45-102`
- **Exact Evidence (Redacted):** `curl -i http://partner.speednetkhulna.com/` serves `200 OK` with `Content-Length: 2801` (Office SPA HTML, not Partner's `1484`-byte HTML); `partner-ip:95` emits CSP `frame-ancestors 'self'; object-src 'none'; base-uri 'self'` without `default-src 'self'` or `script-src 'self'`.
- **Attacker Prerequisites:** Reseller visiting `http://partner.speednetkhulna.com` (or DOM XSS injection in `client-partner`).
- **Attack Scenario:** Resellers visiting plain `http://` hit the wrong portal over unencrypted HTTP (`COOKIE_SECURE=false`); HTTPS Partner portal also lacks script-src CSP defense-in-depth.
- **Realistic Impact:** Credential interception over HTTP and reduced XSS mitigation on Partner Portal.
- **Externally Exploitable:** Yes.
- **Safe Verification Steps:** `curl -sI http://partner.speednetkhulna.com/` vs `https://partner.speednetkhulna.com/`.
- **Recommended Fix:** Force port 80 `301` redirect to `https://$host$request_uri`; align `partner-ip` TLS and full CSP headers with `office.speednetkhulna.com`.
- **Regression Test:** Assert `http://partner.speednetkhulna.com/` redirects `301` to `https://` and Partner `index.html` sends `script-src 'self'`.

### `RT-A-05` — Missing DMARC Policy (`_dmarc`) & Permissive SPF (`~all`)
- **Severity:** Low | **Confidence:** Confirmed | **Urgency:** Planned (30 days)
- **Affected Component:** DNS records for `speednetkhulna.com`
- **Exact Evidence (Redacted):** DNS `TXT` ends with `~all` and `_dmarc.speednetkhulna.com` returns empty.
- **Attacker Prerequisites:** Ability to send unauthenticated spoofed SMTP `From: *@speednetkhulna.com`.
- **Attack Scenario:** External phishing campaign impersonating billing/HR emails faces weaker receiver rejection without DMARC enforcement.
- **Realistic Impact:** Phishing risk against resellers and employees.
- **Externally Exploitable:** Yes.
- **Safe Verification Steps:** Query DNS `TXT` for `speednetkhulna.com` and `_dmarc.speednetkhulna.com`.
- **Recommended Fix:** Configure DKIM, align authorized sender IPs, move SPF `~all` to `-all`, and publish `_dmarc` (`p=quarantine`/`reject`).
- **Regression Test:** DNS check verifying `_dmarc` TXT presence and policy `>= quarantine`.

---

## Category B — Authenticated Vulnerabilities

*(Note on Prior Assessment Hygiene: Previously flagged concern #2 — billing logs via `reseller.list` — was **verified remediated** by commit `36f9548` in `server/routes/resellerRoutes.js:51-52`, now gated on `billing.logs.view` [`4` non-`all_access` active users] and `audit.system_logs.view`.)*

### `RT-B-01` — Privilege Escalation to `system.all_access` via `POST /api/permissions/update`
- **Severity:** Critical | **Confidence:** Confirmed | **Urgency:** Immediate (0–24h)
- **Affected Route & File:** `POST /api/permissions/update`, `server/controllers/permissionController.js:20-99`
- **Exact Evidence (Redacted):** Unlike hardened `roleController.js` (`36f9548`), `updatePermission` checks only `resolvePermission(req.user, 'permissions.manage')` (`permissionController.js:23`), resolves `all_access` -> `system.all_access` (`lines 32,43`), writes `user_permissions` + `user_permission_overrides('allow')` (`lines 85-95`), and omits `actorHasAllAccess(req.user)` + Super-Admin target guards. Live DB confirms `1` non-`all_access` active user currently holds `permissions.manage`.
- **Attacker Prerequisites:** Valid session for any user holding `permissions.manage`.
- **Attack Scenario:** Attacker calls `POST /api/permissions/update` with `{ user_id: ownId, column: 'all_access', value: true }`, refreshes/re-logs in, and gains `system.all_access` across the entire platform.
- **Realistic Impact:** Total business/system takeover (arbitrary financial writes, user/password resets, MikroTik/door controls, customer data export).
- **Externally Exploitable:** Conditional (requires compromised/malicious `permissions.manage` account).
- **Safe Verification Steps:** Synthetic-account test verifying `permissions.manage` non-`all_access` user against test DB.
- **Recommended Fix:** Enforce `actorHasAllAccess(req.user)` on any `all_access`/`system.all_access`/`permissions.manage` grant/revoke and reject non-`all_access` edits targeting any Super Admin / `all_access` user.
- **Regression Test:** Assert `403` when non-`all_access` `permissions.manage` actor requests `all_access` grant or edits Super Admin user.

### `RT-B-02` — Raw SQL String Interpolation & Array `TypeError` Crash (`GET /api/attendance/raw-logs`)
- **Severity:** High | **Confidence:** Confirmed | **Urgency:** Immediate (0–48h)
- **Affected Route & File:** `GET /api/attendance/raw-logs`, `server/controllers/attendanceController.js:138,219`
- **Exact Evidence (Redacted):** `department` from `req.query` (`line 138`) is concatenated directly into SQL (`line 219`: `'${department.replace(/'/g, "''")}'`) rather than using parameterized `$N`. Reachable by `6` non-`all_access` active users holding `p_manage_leaves`.
- **Attacker Prerequisites:** Authenticated user holding `p_manage_leaves`.
- **Attack Scenario:** Non-string query (`?department[]=x`) triggers unhandled `TypeError` 500 crash; manual quote replacement violates DB parameterization safety invariants.
- **Realistic Impact:** Privileged route DoS and latent SQL injection sink.
- **Externally Exploitable:** Conditional (authenticated `p_manage_leaves` holder).
- **Safe Verification Steps:** Inspect line 219; test query type handling in staging.
- **Recommended Fix:** Validate string type and pass `department` via `$2` bind parameter.
- **Regression Test:** Pass SQL metacharacters and array `?department[]=a` in test suite; expect clean parameterized query execution without 500 error.

### `RT-B-03` — Biometric Door Unlock & Device Admin Over-Scoped Under `p_manage_leaves`
- **Severity:** High | **Confidence:** Confirmed | **Urgency:** Immediate (0–48h)
- **Affected Routes & File:** `POST /api/attendance/remote-unlock`, `/devices*`, `/device-command`, `/adjust` (`server/routes/attendanceRoutes.js:10,16-43`)
- **Exact Evidence (Redacted):** Line 10 defines `requireAttendanceAdmin = requireAnyPermission(['p_manage_leaves'])`. Live `office_db` confirms `6` active non-`all_access` users hold `leave.manage` / `p_manage_leaves` over `3` active ZKTeco terminals.
- **Attacker Prerequisites:** Authenticated HR/manager account holding leave approval permission.
- **Attack Scenario:** Leave-approval user triggers `POST /api/attendance/remote-unlock` (`AC_UNCONDITIONAL_OPEN`), reboots devices, deletes terminals, or tampers with attendance logs.
- **Realistic Impact:** Unauthorized physical facility access and attendance integrity tampering.
- **Externally Exploitable:** Conditional (authenticated `leave.manage` user).
- **Safe Verification Steps:** Inspect `attendanceRoutes.js:10` and `v_effective_user_permissions` non-`all_access` count (`6`).
- **Recommended Fix:** Split into explicit `attendance.door.unlock` and `attendance.device.manage` permissions separated from HR leave approval.
- **Regression Test:** Assert `leave.manage` holder receives `403` on `/remote-unlock`, `/devices*`, `/device-command`.

### `RT-B-04` — Corporate WhatsApp Session Hijack, QR Access & Disconnect Abuse (`54` + `6` Non-All-Access Users)
- **Severity:** High | **Confidence:** Confirmed | **Urgency:** Immediate (0–48h)
- **Affected Routes & Files:** `/api/whatsapp/*` (`server/routes/whatsappRoutes.js:7-13`), `/api/support/whatsapp/*` (`server/routes/supportRoutes.js:135-137`, `server/controllers/supportController.js:1880-1906`)
- **Exact Evidence (Redacted):** `whatsappRoutes.js` permits `users.manage | leave.manage | reports.view` (`6` non-`all_access` active users); `supportRoutes.js:135-137` permits `support.ticket.create | support.ticket.update | leave.manage` (**`54` of `74` active non-`all_access` users**) to call `reconnect` & `disconnect` on **both** `support` and `leave` sessions (`supportController.js:1889-1905`).
- **Attacker Prerequisites:** Almost any active staff/technician/NOC/HR login (`54` accounts).
- **Attack Scenario:** Disgruntled or compromised technician unlinks official `leave` & `support` WhatsApp sessions, grabs QR link codes (`/whatsapp/qr`), pairs rogue phone, or abuses `/test` endpoints to send arbitrary WhatsApp messages.
- **Realistic Impact:** Business messaging outage, official WhatsApp number hijacking, and spam/phishing via Speed Net WhatsApp identity.
- **Externally Exploitable:** Conditional (54 internal logins).
- **Safe Verification Steps:** Inspect route permission middleware & live DB counts (`54` and `6`).
- **Recommended Fix:** Restrict all WhatsApp QR/session/test endpoints strictly to dedicated `whatsapp.manage`.
- **Regression Test:** Assert `support.ticket.*`, `leave.manage`, `reports.view`, and `users.manage` return `403` on all `/api/whatsapp/*` and `/api/support/whatsapp/*` mutations/QR endpoints.

### `RT-B-05` — Internal Support Comments (`is_internal = TRUE`) Leaked to Field Technicians
- **Severity:** High | **Confidence:** Confirmed | **Urgency:** Short-term (Week 1)
- **Affected Routes & File:** `GET /api/support/tickets/:id`, `/tickets/:id/comments`, `/customers/:customerId/comments` (`server/controllers/supportController.js:576-579, 1680-1690, 1771-1778`)
- **Exact Evidence (Redacted):** Comment SQL queries return `SELECT c.* FROM support_ticket_comments c` with no `is_internal = FALSE` filter for `isFieldTechnician(req.user)`. Live DB confirms `31` active Technicians and `51` non-`all_access` active `support.ticket.view` holders.
- **Attacker Prerequisites:** Authenticated Field Technician (or `support.ticket.view` user).
- **Attack Scenario:** Technician inspects API response for assigned tickets and reads confidential internal-only supervisor notes (`is_internal = TRUE`).
- **Realistic Impact:** Confidentiality breach of internal escalation, billing dispute, and HR remarks.
- **Externally Exploitable:** Conditional (authenticated `31` technicians).
- **Safe Verification Steps:** Integration test with synthetic ticket containing `is_internal = true` and `false` comments.
- **Recommended Fix:** Filter `AND COALESCE(c.is_internal, FALSE) = FALSE` when caller lacks internal-comment privilege / is a field technician.
- **Regression Test:** Assert `is_internal = true` comment is omitted for Technician role on all 3 endpoints.

### `RT-B-06` — Cross-Office Customer Database Extraction via Unscoped `GET /api/support/customers/search`
- **Severity:** High | **Confidence:** Confirmed | **Urgency:** Short-term (Week 1)
- **Affected Route & File:** `GET /api/support/customers/search` (`server/routes/supportRoutes.js:75`, `server/controllers/supportController.js:56-71`)
- **Exact Evidence (Redacted):** Route omits `requireSupportOffice`; controller restricts only `isFieldTechnician(req.user)`. Any non-technician with `support.ticket.view` or `create` (`20` non-`all_access` users; `14` active staff in Boyra/Gollamari/Sonadanga offices) can search all rows of `network_customers`.
- **Attacker Prerequisites:** Authenticated non-technician holding `support.ticket.view` or `create`.
- **Attack Scenario:** Branch staff enumerates short search terms (`?q=01...`, `LIMIT 30`) to export subscriber PPPoE usernames, phones, addresses, remote IPs, and comments across all offices and MikroTik routers.
- **Realistic Impact:** Org-wide customer PII exfiltration across branch isolation boundaries.
- **Externally Exploitable:** Conditional (`20` non-tech support/NOC/staff accounts).
- **Safe Verification Steps:** Seed synthetic customers on Office A and Office B routers in test DB and query as synthetic Boyra user.
- **Recommended Fix:** Apply `requireSupportOffice` to `/customers/search`, scope query by `req.supportOfficeScope` router mapping, and rate-limit search.
- **Regression Test:** Branch user receives zero customer rows from other offices' routers.

### `RT-B-07` — Global SMS Logs Exposed to All `51` Ticket Viewers & Unthrottled SMS Gateway Send
- **Severity:** High | **Confidence:** Confirmed | **Urgency:** Short-term (Week 1)
- **Affected Routes & File:** `GET /api/support/sms-logs`, `POST /api/support/send-sms` (`server/routes/supportRoutes.js:132,134`, `server/controllers/supportController.js:1819-1877`)
- **Exact Evidence (Redacted):** `listSmsLogs` runs `SELECT * FROM sms_logs` globally across all offices under `support.ticket.view` (`51` non-`all_access` users, incl. 31 Technicians); `sendSmsPortal` (`support.ticket.create`, `20` non-`all_access` users) lacks rate limiting and office/customer scoping.
- **Attacker Prerequisites:** Any Technician (`31`) for logs, or support staff (`20`) for SMS send.
- **Attack Scenario:** Technician paginates `sms_logs` to read all company SMS recipients and contents; rogue `support.ticket.create` user drains SMS balance or sends unauthorized messages under `SPEEDNET` Sender ID.
- **Realistic Impact:** Subscriber PII/notification leakage, financial credit drain, SMS phishing abuse.
- **Externally Exploitable:** Conditional (authenticated tech/support account).
- **Safe Verification Steps:** Inspect `supportRoutes.js:132-134` & `supportController.js:1819-1877`.
- **Recommended Fix:** Gate `/sms-logs` and `/send-sms` behind dedicated `support.sms.view`/`send` (excluded from Technicians), scope logs by sender/office, and enforce strict rate limits.
- **Regression Test:** Technician role receives `403` on `/sms-logs` and `/send-sms`.

### `RT-B-08` — Invoice Email Sending Using View Permission & Unverified Caller `to_email` + `nodemailer` CVEs
- **Severity:** Medium | **Confidence:** Confirmed | **Urgency:** Short-term (Week 1)
- **Affected Routes & File:** `POST /api/resellers/invoice/by-bill/:billId/send-email`, `POST /api/resellers/invoice/:resellerId/send-email` (`server/routes/resellerRoutes.js:67,69`, `server/controllers/reseller/invoice.js:431-565`)
- **Exact Evidence (Redacted):** Requires only `billing.invoice.view` / `static_view` (`3` non-`all_access` users); emails arbitrary caller `req.body.to_email` with up to 12MB image payload without reseller contact verification or `reseller_financial_audit_logs` write; `server/package.json` uses `nodemailer` vulnerable to `GHSA-8c8m-p3m8-cjg8`, `GHSA-m943-m63m-w62w`, `GHSA-85x2-q946-cp5h` (fixed in `10.6.2`).
- **Attacker Prerequisites:** Authenticated `billing.invoice.view` holder.
- **Attack Scenario:** View-only user emails invoices/arbitrary snapshot attachments from `billing@speednetkhulna.com` to arbitrary external emails or triggers `nodemailer` addressparser recipient confusion without leaving financial audit logs.
- **Realistic Impact:** Unauthorized invoice data egress, corporate SMTP abuse, audit gap.
- **Externally Exploitable:** Conditional (`3` non-`all_access` users).
- **Safe Verification Steps:** Inspect `resellerRoutes.js:67,69` & `npm audit` `server`.
- **Recommended Fix:** Require `billing.invoice.send`/`generate_bill`, validate `to_email` against DB reseller contacts, write `reseller_financial_audit_logs`, and upgrade `nodemailer >= 10.6.2`.
- **Regression Test:** View-only billing user gets `403`; send creates financial audit log entry.

### `RT-B-09` — Unvalidated Photo Path/URL Injection & Company-Wide Marketing Reports (`routeVisitRoutes`)
- **Severity:** Medium | **Confidence:** Confirmed | **Urgency:** Short-term (Week 1)
- **Affected Routes & File:** `GET /api/route-visits/reports/*`, `/targets`, `POST/PUT /api/route-visits` (`server/routes/routeVisitRoutes.js:18-25`, `server/controllers/routeVisitController.js:150-154,326-413`)
- **Exact Evidence (Redacted):** `photoUrlFromReq` accepts raw JSON `req.body.imageFilename` or `photo_url` without path/URL validation; report/target endpoints enforce `authMiddleware` only (accessible to all `74` active staff).
- **Attacker Prerequisites:** Any active employee account (`74` accounts).
- **Attack Scenario:** Technician reads company-wide sales leads/collections/targets, or passes JSON `{ imageFilename: "../../seals/x.png" }` or arbitrary URI into `photo_url`.
- **Realistic Impact:** Cross-department financial/sales leakage and stored path-confusion/link injection.
- **Externally Exploitable:** Conditional (`74` internal accounts).
- **Safe Verification Steps:** Inspect `routeVisitRoutes.js:23-25` & `routeVisitController.js:150-154`.
- **Recommended Fix:** Gate reports/targets on `route_visit.verify` (or self-scope), ignore client-supplied `imageFilename`, and enforce strict regex/safe-path validation on `photo_url`.
- **Regression Test:** Technician gets `403`/self-scoped view on reports; `../` `imageFilename` returns `400`.

### `RT-B-10` — Broad Employee Access to Private Upload Subdirectories (`/uploads/partner_onboarding`, `/seals`, `/route_visits`, `/partner`)
- **Severity:** Medium | **Confidence:** Confirmed | **Urgency:** Short-term (Week 1)
- **Affected Component:** `server/middleware/index.js:56-100`, Nginx `/uploads/` proxy (`office:82,212`), `uploadMiddleware.js`
- **Exact Evidence (Redacted):** While `nid-*` files invoke `nidAccess.js` (owner or `users.manage`), `PRIVATE_UPLOAD_DIRS` (`seals`, `partner_onboarding`, `route_visits`, `partner`) invoke only generic `authMiddleware` (`line 78`) and files use predictable timestamped names (e.g., `reseller_${id}_${ts}.webp`).
- **Attacker Prerequisites:** Any authenticated employee (`74` active accounts) + filename knowledge/enumeration.
- **Attack Scenario:** Authenticated Technician fetches partner onboarding KYC images or management digital seals from another office.
- **Realistic Impact:** Unauthorized internal access to sensitive KYC imagery and digital signature seals.
- **Externally Exploitable:** Conditional (authenticated employee).
- **Safe Verification Steps:** Trace `server/middleware/index.js:56-100` vs `nidAccess.js`.
- **Recommended Fix:** Serve sensitive documents exclusively via authorized controller routes validating ownership/role permissions and migrate to `crypto.randomUUID()` filenames.
- **Regression Test:** Non-authorized Technician receives `403` fetching another user/partner's onboarding photo or digital seal.

---

## Category C — Source-Code Weaknesses Not Yet Validated via Exploitation in Production

### `RT-C-01` — Leave Request Overlap & Quota TOCTOU Race Condition
- **Severity:** Medium | **Confidence:** Strong evidence | **Urgency:** Short-term (Week 1)
- **Affected Route & File:** `POST /api/leave-submissions`, `server/controllers/leaveSubmissionController.js:17-198`
- **Exact Evidence (Redacted):** `submitLeave` executes overlap and monthly/yearly quota checks inside a default `READ COMMITTED` transaction without `SELECT ... FOR UPDATE` or `pg_advisory_xact_lock(userId)` prior to `INSERT`.
- **Attacker Prerequisites:** Authenticated employee eligible for leave (`74` accounts).
- **Attack Scenario:** Concurrent HTTP requests race past quota/overlap checks before either commits, exceeding annual/monthly caps.
- **Realistic Impact:** Leave quota bypass and duplicate overlapping leave rows.
- **Externally Exploitable:** Conditional (authenticated employee).
- **Safe Verification Steps:** Review `leaveSubmissionController.js:17-198`; run `Promise.all` concurrency test strictly in isolated CI DB.
- **Recommended Fix:** Call `SELECT pg_advisory_xact_lock($1)` for `userId` after `BEGIN` and enforce DB `daterange` exclusion constraints.
- **Regression Test:** Concurrent 5-request `Promise.all` test yields 1 `201` and 4 `400`/`409`.

### `RT-C-02` — Weak 8-Character Password Policy & Zero Privileged MFA
- **Severity:** Medium | **Confidence:** Strong evidence | **Urgency:** Medium-term (Weeks 3–4)
- **Affected Routes & Files:** `POST /api/auth/change-password`, `POST /api/partner/settings/password`, `server/controllers/authController.js:225-234`, `server/controllers/partner/settingsController.js:35-52`, `client/src/pages/Login.jsx`
- **Exact Evidence (Redacted):** Only `length >= 8` and `new !== current` enforced; no breached-password list or MFA on Super Admin (`SN-01`), Admin (`7`), HR (`1`), or Partners (`39`).
- **Attacker Prerequisites:** Password guessing or phished user credentials.
- **Attack Scenario:** Compromised single-factor privileged password immediately grants full administrative login.
- **Realistic Impact:** Account takeover on highest-privilege Admin/Finance accounts.
- **Externally Exploitable:** Conditional.
- **Safe Verification Steps:** Inspect password validation handlers and `auth.js`/`Login.jsx`.
- **Recommended Fix:** Enforce breached-password rejection + entropy rules, and mandate TOTP/WebAuthn MFA for `all_access`, `permissions.manage`, HR, and finance accounts.
- **Regression Test:** Weak dictionary passwords rejected `400`; privileged logins require MFA verification.

### `RT-C-03` — Express Hot Auth Permission Cache Window (`AUTH_HOT_CACHE_TTL_MS = 60s`)
- **Severity:** Low | **Confidence:** Confirmed | **Urgency:** Planned (30 days)
- **Affected Component:** `server/middleware/auth.js:27-30,170-203`
- **Exact Evidence (Redacted):** `hotEntry` checks `token_version` & `status` live against DB on every cached read (revoked tokens die immediately), yet caches resolved permission maps up to 60s if `token_version` wasn't incremented on a DB permission edit.
- **Attacker Prerequisites:** Out-of-band permission revocation omitting a `token_version` bump.
- **Attack Scenario:** Stale worker cache permits downgraded `GET` permission up to 60s across PM2 workers `5002`/`5003`.
- **Realistic Impact:** Brief (~60s) permission revocation lag on direct/out-of-band DB mutations.
- **Externally Exploitable:** No.
- **Safe Verification Steps:** Inspect `auth.js:170-203`, `roleController.js:129`, `permissionController.js:96`.
- **Recommended Fix:** Add PostgreSQL triggers or central DB helper ensuring all permission/role writes atomically increment affected `users.token_version`.
- **Regression Test:** Revocation integration test checks immediate `403` across repeated `GET` requests.

### `RT-C-04` — MikroTik Router Credential Vault Falls Back to `JWT_SECRET` (`ROUTER_VAULT_KEY` unset)
- **Severity:** Medium | **Confidence:** Confirmed | **Urgency:** Short-term (Weeks 2–3)
- **Affected Component:** `server/services/supportRouterCrypto.js:179-198`, `.env.production`, `mikrotik_routers` (`4` routers)
- **Exact Evidence (Redacted):** `.env.production` leaves `ROUTER_VAULT_KEY` unset; AES-256-GCM encryption falls back to `SHA256(JWT_SECRET)`.
- **Attacker Prerequisites:** Disclosure of `JWT_SECRET` + DB `mikrotik_routers` read access.
- **Attack Scenario:** Secret exposure decrypts all 4 core ISP MikroTik router credentials; rotating `JWT_SECRET` alone breaks router credential decryption.
- **Realistic Impact:** Expanded blast radius coupling web JWTs to core network router credentials.
- **Externally Exploitable:** No.
- **Safe Verification Steps:** Inspect `.env.production` boolean/set status and `supportRouterCrypto.js:179-235`.
- **Recommended Fix:** Provision independent `ROUTER_VAULT_KEY` and rotate/re-encrypt router ciphertexts.
- **Regression Test:** Unit test confirms `JWT_SECRET` cannot decrypt ciphertexts created under `ROUTER_VAULT_KEY`.

### `RT-C-05` — Plaintext `users.nid_number` (`86` Rows), Vulnerable Dependencies, External SheetJS CDN, & CI Audit Gap
- **Severity:** Medium | **Confidence:** Confirmed | **Urgency:** Short-term (Weeks 2–3)
- **Affected Component:** `office_db` `users.nid_number`, `whatsapp-worker`, `technician-app`, `server`, `client`, `client-partner`, root `package-lock.json`, `.github/workflows/deploy.yml`
- **Exact Evidence (Redacted):** Live `office_db` holds `86` plaintext numeric `nid_number` rows (`0` `enc:`); `npm audit` reports `whatsapp-worker` (`20` prod: 1 critical `cross-spawn`, 12 high incl. `body-parser`/`extract-zip`/`zod`), `technician-app` (`25` prod: 2 critical `cross-spawn`+`shell-quote`, 5 high incl. `node-forge`/`undici`/`postcss`), `server` (`9` moderate incl. 3 `nodemailer` CVEs), `client` (`7` total / `4` prod), `client-partner` (`4` total / `2` prod); `package-lock.json` resolves `xlsx-0.20.3.tgz` from `cdn.sheetjs.com`; `puppeteer`/`bcrypt`/`ssh2` execute install scripts; 13 Dependabot PRs sit unmerged; `deploy.yml` omits `npm audit` and uses `@v5`/`@v4` tag refs.
- **Attacker Prerequisites:** DB leak (`nid_number`), malformed parser inputs (`nodemailer`/`extract-zip`/`body-parser`), or upstream CDN/Action tag compromise.
- **Attack Scenario:** Database or backup dump reveals 86 cleartext NID numbers; unpatched parsers or `nodemailer` header inputs trigger DoS/recipient-confusion flaws.
- **Realistic Impact:** Staff identity theft (`nid_number`), service DoS, and elevated supply-chain exposure.
- **Externally Exploitable:** Partially (`nodemailer` via `/send-email`, `react-router` client-side).
- **Safe Verification Steps:** `npm audit --json`, `gh pr list`, lockfile inspection, non-PII DB format aggregate query.
- **Recommended Fix:** Encrypt `users.nid_number` (`enc:`), merge `nodemailer`/`whatsapp-web.js`/`react-router`/`vite`/`cross-spawn` fixes, SHA-pin GitHub Actions, enable CI `npm audit`, and vendor/mirror `xlsx`.
- **Regression Test:** CI fails on Critical/High prod `npm audit` findings; DB check verifies `0` plaintext numeric `nid_number` rows.

---

## Category D — Infrastructure Misconfigurations (Verified Read-Only on VPS)

### `RT-D-01` — Off-Site Backups & WAL Sync Broken Since Nov 25 (Mega Quota Exhausted) + Failed Dec 1 Local Files Archive
- **Severity:** Critical | **Confidence:** Confirmed | **Urgency:** Immediate (0–24h)
- **Affected Component:** `/home/officemgt/office_app/backups/`, `office_pg_backup.sh`, `office_files_backup.sh`, `office_wal_sync.sh`, `mega-crypt:`
- **Exact Evidence (Redacted):** `backup.log` shows continuous `Request over quota` errors blocking DB, file, and 15-min WAL uploads to Mega; `backups/files` lacks Dec 1 and 11+ Nov days (`.wwebjs_cache` bloats tars to 1.4–2.0 GB); `3.2G` DB dumps & `15G` file archives sit unencrypted on the VPS disk.
- **Attacker Prerequisites:** Host compromise (`RT-A-01`), ransomware, or storage failure.
- **Attack Scenario:** Server breach or encryption destroys both PostgreSQL and unencrypted local backups while cloud `mega-crypt:` lacks any recent state after ~Nov 25.
- **Realistic Impact:** Multi-day unrecoverable business/financial/customer data loss.
- **Externally Exploitable:** No (amplifies host compromise / disaster loss).
- **Safe Verification Steps:** Inspect `backup.log` tail and `ls -lh backups/db backups/files`.
- **Recommended Fix:** Provision dedicated paid cloud object storage (`rclone crypt`), exclude `.wwebjs_cache` from tar, GPG-encrypt local dumps with offline private key, and alert on backup failure.
- **Regression Test:** Automated daily check verifying fresh cloud DB dump (<26h), files tar (<26h), and WAL segment (<30m).

### `RT-D-02` — World-Writable (`0777`) WAL Archive Directory & World-Readable (`0664`) Manual Dumps
- **Severity:** High | **Confidence:** Confirmed | **Urgency:** Immediate (0–48h)
- **Affected Component:** `/home/officemgt/office_app/backups/wal`, `/home/officemgt/office_app/backups/*.dump`, `/etc/postgresql/16/main/conf.d/wal_archiving.conf`
- **Exact Evidence (Redacted):** `backups/wal` is `drwxrwxrwx` (`0777`); `wal_archiving.conf` executes `chmod 644`; manual dumps (`final_current.dump` 71M, `office_full.dump` 71M, `revert_reseller4_20261019.sql`, `uploads_backup.tar.gz`) have mode `0664`.
- **Attacker Prerequisites:** Local OS execution under any non-privileged account.
- **Attack Scenario:** Local process reads historical DB dumps/WALs or corrupts/deletes WAL files to break PITR recovery.
- **Realistic Impact:** Cross-account DB disclosure and PITR sabotage.
- **Externally Exploitable:** No.
- **Safe Verification Steps:** `ls -ld backups/wal` and `ls -lh backups/`.
- **Recommended Fix:** `chown postgres:officemgt backups/wal && chmod 770 backups/wal`, update `wal_archiving.conf` to `chmod 640`, and purge or `chmod 600` leftover manual dumps.
- **Regression Test:** Host permissions check ensures 0 files/dirs under `backups/` match `-perm /007`.

### `RT-D-03` — Weak TLSv1.2 Ciphers, Duplicate CSP Headers, Missing Nginx Static Headers & Absent CAA
- **Severity:** Medium | **Confidence:** Confirmed | **Urgency:** Medium-term (2 weeks)
- **Affected Component:** `/etc/nginx/sites-enabled/office`, `/etc/nginx/sites-enabled/partner-ip`, `server/middleware/index.js:18-37`, DNS zone
- **Exact Evidence (Redacted):** `office.speednetkhulna.com:443` accepts `ECDHE-RSA-AES128-SHA`, `AES256-SHA`, `AES128-GCM-SHA256`, `ECDHE-RSA-AES128-SHA256`, `ECDHE-RSA-AES256-SHA384`; `/api/health` emits conflicting duplicate Nginx+Helmet CSP & security headers; Nginx regex static rules omit `add_header` security headers; DNS CAA returns `ENODATA`.
- **Attacker Prerequisites:** TLS negotiation probing or unauthorized CA issuance attempt.
- **Attack Scenario:** Non-PFS RSA and SHA-1/CBC cipher suites degrade transport secrecy; conflicting CSP/dropped static headers weaken browser enforcement.
- **Realistic Impact:** Weakened transport security and inconsistent browser security headers.
- **Externally Exploitable:** Conditional (TLS cipher acceptance externally observable).
- **Safe Verification Steps:** `openssl s_client -tls1_2 -cipher ...` and `curl -sI`.
- **Recommended Fix:** Restrict Nginx TLSv1.2 ciphers to AEAD PFS suites across both sites, deduplicate Helmet/Nginx CSP headers, restore security headers on static blocks, and publish DNS CAA `letsencrypt.org`.
- **Regression Test:** Cipher probe rejects SHA-1/CBC/static-RSA; single clean CSP header on responses.

### `RT-D-04` — Stale Open UFW Ports, `Chrome --no-sandbox`, Desktop/Dev Daemons, `deployWebhook.js`, & Pending Kernel Reboot
- **Severity:** Medium | **Confidence:** Confirmed | **Urgency:** Short-term (Weeks 1–2)
- **Affected Component:** UFW (`8443,993,995,465,5433,15432,54321,55432,4000,9009,8081`), `whatsapp-worker` Chromium, `vscode` tunnel, `opencode`, `wineserver`, `cups-browsed`, `deployWebhook.js` (`127.0.0.1:4567`), kernel `6.8.0-142-generic`
- **Exact Evidence (Redacted):** 11 unused ports allowed in UFW; headless Chrome uses `--no-sandbox --disable-setuid-sandbox` as `officemgt` (`sudo`/`lxd`/`postgres`); desktop Chrome + VS Code tunnel + `opencode` + `wineserver` + `cups` + `deployWebhook.js` active on prod DB box; `/var/run/reboot-required` present.
- **Attacker Prerequisites:** Chromium/Node vulnerability via malicious WhatsApp Web payload, or service bound to stale UFW port.
- **Attack Scenario:** Renderer exploit in unsandboxed Chrome executes directly as `officemgt`, yielding immediate `sudo`/DB takeover.
- **Realistic Impact:** Immediate escalation from WhatsApp worker flaw to full host & database compromise.
- **Externally Exploitable:** Indirectly (untrusted WhatsApp payloads processed in unsandboxed browser).
- **Safe Verification Steps:** `ufw status verbose`, `ps`, `ss -tulpn`, `/var/run/reboot-required`.
- **Recommended Fix:** Delete unused UFW rules, stop dev/GUI/webhook services, isolate Node/WhatsApp under unprivileged OS users with Chromium sandbox enabled, and reboot for kernel updates.
- **Regression Test:** Host audit verifies minimal UFW ports, zero GUI/dev/webhook processes, and zero `--no-sandbox` processes under `sudo`-capable users.

### `RT-D-05` — Biometric `/iclock/*` Lacks `BIOMETRIC_PUSH_SECRET` (`UNSET`)
- **Severity:** Medium | **Confidence:** Confirmed | **Urgency:** Short-term (Weeks 2–3)
- **Affected Component:** `/iclock/*`, `server/middleware/biometricAuth.js:48-76`, `.env.production` (`BIOMETRIC_PUSH_ALLOWED_IPS=192.168.144.3,192.168.144.2`, `BIOMETRIC_PUSH_SECRET=UNSET`)
- **Exact Evidence (Redacted):** Shared secret verification is skipped when `BIOMETRIC_PUSH_SECRET` is unset; access relies solely on allowlisted tunnel/NAT IP + registered `SN` (`3` devices).
- **Attacker Prerequisites:** Access to a host behind office/VPN IP `192.168.144.2` or `192.168.144.3`.
- **Attack Scenario:** Compromised office workstation behind `192.168.144.2/3` spoofs ZKTeco ADMS punches or polls device commands without knowing a device secret.
- **Realistic Impact:** Attendance log falsification from internal LAN/VPN peers.
- **Externally Exploitable:** No (blocked from internet by IP allowlist + loopback-only `trust proxy`).
- **Safe Verification Steps:** Inspect `.env.production` flags and `biometricAuth.js:48-87`.
- **Recommended Fix:** Set `BIOMETRIC_PUSH_SECRET` across devices & backend and place biometric hardware on an isolated VLAN/tunnel IP.
- **Regression Test:** `/iclock/*` request from allowlisted IP without valid secret returns `401`.

---

## Category E — Hardening Recommendations

### `RT-E-01` — Bind PostgreSQL to Loopback & Run Quarterly Verified PITR + Files Restore Drills
- **Severity:** Low | **Confidence:** Confirmed | **Urgency:** Planned (30–60 days)
- **Affected Component:** `/etc/postgresql/16/main/postgresql.conf` (`listen_addresses = '*'`), backup restore governance (`pitr_test_20261116`)
- **Exact Evidence (Redacted):** `postgresql.conf` binds `*:5432` (guarded today by UFW + `pg_hba.conf`); latest observed PITR drill (`pitr_test_20261116`) is 15 days old without automated recurring verification.
- **Attacker Prerequisites:** Future UFW/`pg_hba.conf` misconfiguration.
- **Attack Scenario:** Accidental UFW reload/flush exposes `5432` if bound to `*`.
- **Realistic Impact:** Unnecessary socket exposure risk and unverified backup recoverability over time.
- **Externally Exploitable:** No.
- **Safe Verification Steps:** Check `postgresql.conf` and `ls -la backups/physical`.
- **Recommended Fix:** Set `listen_addresses = '127.0.0.1'` and schedule quarterly automated PITR + encrypted files restore verification into staging.
- **Regression Test:** `ss -tlpn | grep 5432` shows `127.0.0.1:5432` only; restore log signed quarterly.

### `RT-E-02` — Decouple Application Runtimes From Privileged `officemgt` (`sudo`/`lxd`/`postgres`) User
- **Severity:** Low | **Confidence:** Confirmed | **Urgency:** Planned (30–60 days)
- **Affected Component:** OS user `officemgt`, PM2 services, `whatsapp-worker`
- **Exact Evidence (Redacted):** Web API, headless Chrome, backups, `secrets/`, and PostgreSQL peer/admin access share one UID (`officemgt`).
- **Attacker Prerequisites:** Node.js or Chromium RCE vulnerability.
- **Attack Scenario:** Application exploit immediately gains OS `sudo`/`lxd`/`postgres` and unencrypted local backup access.
- **Realistic Impact:** Full vertical compromise from any application-layer bug.
- **Externally Exploitable:** No.
- **Safe Verification Steps:** Inspect `id officemgt` and `ps`.
- **Recommended Fix:** Move Express API and WhatsApp worker to unprivileged systemd service accounts with `NoNewPrivileges=true` and `ProtectSystem=strict`.
- **Regression Test:** `id <service_user>` excludes `sudo`/`lxd`/`postgres`/`adm`.

### `RT-E-03` — Enforce CI Supply-Chain Gates, Action SHA Pinning & Dependabot SLA
- **Severity:** Low | **Confidence:** Confirmed | **Urgency:** Planned (30 days)
- **Affected Component:** `.github/workflows/deploy.yml`, `.github/dependabot.yml`
- **Exact Evidence (Redacted):** `deploy.yml` uses `npm ci --omit=dev --no-audit` and major tags (`@v5`/`@v4`); 13 Dependabot PRs remain unmerged.
- **Attacker Prerequisites:** Compromised upstream GitHub Action tag or unpatched CVE window.
- **Attack Scenario:** Stale vulnerable dependencies or compromised action tags ship automatically via CI/CD.
- **Realistic Impact:** Supply-chain compromise or prolonged CVE exposure.
- **Externally Exploitable:** No.
- **Safe Verification Steps:** Inspect `.github/workflows/deploy.yml` and `gh pr list`.
- **Recommended Fix:** Pin GitHub Actions to commit SHAs, enforce `npm audit --omit=dev --audit-level=high`, maintain weekly Dependabot triage, and vendor/verify `xlsx` tarballs.
- **Regression Test:** CI lint fails on tag-pinned actions or unresolved High/Critical runtime CVEs.
