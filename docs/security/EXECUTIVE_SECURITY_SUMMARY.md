# Executive Security Summary — Speed Net Khulna Office Management System

**Assessment Date:** 2026-12-01 / 2026-12-02  
**Target Environment:** `https://office.speednetkhulna.com`, `https://partner.speednetkhulna.com`, Owner Ubuntu VPS (`${PROD_IP}`), PostgreSQL 16 (`office_db`), Headless WhatsApp Worker, Technician App  
**Repository Baseline:** `main` @ `54f022c` (subsequent to Nov 27 hardening commits `d3c7a2a`, `dec578a`, `36f9548`, `54f022c`)  
**Assessment Rules:** Authorized red-team / defensive audit conducted with passive external recon, read-only live VPS/DB verification (aggregate non-PII counts only), and full source/dependency review. Zero production mutations, zero destructive tests, zero real-user brute force, and zero external notifications triggered.

---

## Overall Security Verdict

| Risk Domain | Rating | Executive Reality |
|---|---|---|
| **Unauthenticated Internet Exposure (Web/API)** | **Medium-High** | Web/API login cannot be bypassed directly via unauthenticated routes (HS256 JWT, bcrypt across all 90 users & 39 resellers, DB-backed rate limits). However, **plain HTTP (`80/tcp`) remains active with `COOKIE_SECURE=false` and `CORS_ALLOW_INSECURE_ORIGINS=1`**, exposing cookies/credentials to active network interception. |
| **VPS Host & Network Exposure** | **Critical** | `22/tcp` (direct + `80/tcp sslh` multiplex) and `3389/tcp` (XRDP GUI) accept `Anywhere` password authentication, **Fail2Ban is inactive**, and the `sudo`/`postgres`/`lxd`-privileged SSH user relies on a weak 6-digit numeric password. |
| **PostgreSQL Direct Internet Reachability** | **Low (Defended)** | PostgreSQL listens on `*:5432`, which violates defense-in-depth, **but** UFW default-deny (`5432` absent from allowlist) and `pg_hba.conf` (`0.0.0.0/0 reject`) block external connections. Real DB compromise path is via **SSH/XRDP host compromise**, not direct `5432` access. |
| **Authenticated Privilege Escalation & RBAC** | **Critical** | `roleController.js` (`36f9548`) now blocks `all_access` escalation, **but** `POST /api/permissions/update` (`permissionController.js`) still allows any holder of `permissions.manage` (currently **1 non-`all_access` active user**) to grant themselves `system.all_access` (`all_access`). |
| **Tenant/Role/Branch Data Isolation & Abuse** | **High** | Cross-office customer search (`GET /api/support/customers/search`), global SMS log access (`51` non-`all_access` users), internal comment leakage to `31` technicians, broad WhatsApp session disconnect/QR abuse (`54` non-`all_access` users), and biometric door unlock behind `p_manage_leaves` (`6` non-`all_access` users) remain live on `main`. |
| **Backup & Disaster Recovery Readiness** | **Critical** | **Off-site Mega (`mega-crypt:`) backups and 15-min WAL uploads have been failing since 2026-11-25** (`Request over quota`, >20 GiB over free tier). Today's local files archive (`2026-12-01`) also failed, `backups/wal` is `0777` world-writable, and local dumps/tarballs sit unencrypted on the VPS disk. |

---

## Direct Answers to Priority Questions

### 1. Can a random internet attacker access my system?
- **Via the application login/API alone:** **No direct unauthenticated bypass was found.** Public endpoints are limited to `/api/health`, `/api/health/ready`, `/api/public/employee/:public_id`, and IP-gated `/iclock/*` (`192.168.144.2`, `192.168.144.3` verified). All `/api/*` business endpoints enforce JWT verification (`authMiddleware` or `requirePartner`), and `/uploads/nid-*` enforces `nidAccess`.
- **Via the VPS infrastructure or plaintext HTTP interception:** **Yes, via credential guessing/interception.** SSH (`22/tcp` & `80/tcp sslh`) and XRDP (`3389/tcp`) are exposed globally with password authentication enabled, no Fail2Ban, and a weak 6-digit numeric password on `officemgt`. Additionally, because `80/tcp` serves the SPA/API without HTTPS redirect alongside `COOKIE_SECURE=false`, an on-path attacker on local Wi-Fi/ISP transit can intercept `token`/`partner_token` session cookies.

### 2. Can an attacker bypass login?
- **No cryptographic or logic bypass exists in current `main` code.**
  - JWT verification in `server/middleware/auth.js:148` and `server/middleware/partnerAuth.js:227` strictly pins `algorithms: ['HS256']` with `JWT_SECRET` / `SESSION_SECRET` (`128`-char configured in `.env.production`).
  - Plaintext password login fallback is removed in both `server/controllers/authController.js` and `server/controllers/partner/authController.js`; live DB confirms **90/90** users and **39/39** resellers use `$2*` bcrypt hashes.
  - DB-backed rate limiters (`LoginRateStore` in PostgreSQL) enforce **5 failed attempts / 15 min per account** and **60 / 15 min per IP** on both staff and partner logins, returning generic `401` messages to prevent username/deactivation enumeration.
  - Self-service password reset (`ForgotPassword.jsx`) is disabled online (admin/IT contact only), avoiding reset-token/OTP bugs.
- **Residual login risks:** Staff/partner password policies require only 8+ characters without complexity/breached-password checks (`RT-C-02`), and privileged Admin / Super Admin accounts have **no MFA** (`RT-C-02`).

### 3. Can an ordinary employee become admin?
- **Directly as an ordinary Staff/Technician without `permissions.manage`:** **No.** Role editing/assignment (`roleController.js`) now enforces `actorHasAllAccess()` (`36f9548`), `isSuperAdmin()` ignores custom `role_id`-linked role names, and `adminDashboardController.js` validates `all_access` or legacy `!role_id && role === 'admin'`.
- **If an employee holds `permissions.manage` (currently 1 non-`all_access` active user in live DB):** **Yes — Confirmed Critical Escalation (`RT-B-01`).** `POST /api/permissions/update` (`permissionController.js:20-99`) checks only `resolvePermission(req.user, 'permissions.manage')` and maps `column: 'all_access'` -> `'system.all_access'` directly into `user_permissions` + `user_permission_overrides('allow')` with **zero `actorHasAllAccess` guard**.

### 4. Can one office/partner access another office's data?
- **Partner Portal (`/api/partner/*`):** Properly tenant-scoped to `req.reseller.id` via `partnerAuth.js` (`reseller_id = req.reseller.id`), limiting cross-partner access between resellers.
- **Internal Staff across Branch Offices (Boyra, Gollamari, Sonadanga, Corporate):** **Yes (`RT-B-06`, `RT-B-07`, `RT-B-09`).**
  - `GET /api/support/customers/search` omits `requireSupportOffice` and only filters when `isFieldTechnician(req.user)` is true — any non-technician in Boyra/Gollamari/Sonadanga (`14` active branch users org-wide; `20` active non-tech users hold `support.ticket.view`/`create`) can search and view **all** `network_customers` org-wide (`pppoe_username`, phone, address, IP, `comment_raw`).
  - `GET /api/support/sms-logs` exposes the entire global `sms_logs` table (all recipients & SMS bodies across all offices) to **51 non-`all_access` active users**.
  - `GET /api/route-visits/reports/daily`, `/monthly`, `/targets` allow **all 74 active staff** (no role/branch check beyond `authMiddleware`) to read company-wide marketing revenue/collection reports.

### 5. Can customer information be extracted?
- **By unauthenticated outsiders:** Only indirectly if they compromise VPS SSH/XRDP (`RT-A-01`/`RT-A-02`) or intercept a privileged HTTP session (`RT-A-03`). Public `/api/public/employee/:public_id` exposes only sanitized active employee profile directory fields (`d3c7a2a`).
- **By any low-privileged authenticated employee with `support.ticket.view` (`51` active non-`all_access` users):** **Yes.**
  - Any of **20** non-technician support/NOC/staff holders of `support.ticket.view`/`create` can query `GET /api/support/customers/search` across all MikroTik routers/offices (`network_customers` phones, addresses, PPPoE usernames, notes).
  - All **51** `support.ticket.view` holders (including **31 Technicians**) can dump `GET /api/support/sms-logs` (`sms_logs` phone numbers & messages), and Technicians can inspect internal comments (`is_internal = TRUE`) on assigned tickets (`RT-B-05`).
  - Any of the **74** logged-in employees can download files inside `/uploads/partner_onboarding`, `/uploads/route_visits`, `/uploads/partner`, and `/uploads/seals` if paths are known/enumerated (`RT-B-10`).

### 6. Can the VPS or PostgreSQL database be reached from the internet?
- **VPS:** **Yes.** `22/tcp` (SSH), `80/tcp` (`sslh` -> HTTP Nginx + SSH `127.0.0.1:22`), `443/tcp` (HTTPS Nginx), and `3389/tcp` (XRDP GUI) are publicly reachable on `${PROD_IP}`.
- **PostgreSQL (`5432/tcp`):** **No, not directly from the internet** — verified externally closed via TCP probe, UFW default-deny, and `pg_hba.conf` (`0.0.0.0/0 reject`). However, `postgresql.conf` sets `listen_addresses = '*'` instead of `localhost`, leaving a soft dependency on UFW/HBA rules, and anyone reaching `officemgt` over SSH/XRDP immediately inherits `postgres` group + `127.0.0.1` DB credentials.

### 7. What are the 5 most dangerous attack paths?
1. **SSH / XRDP Weak Password -> Full VPS & PostgreSQL Compromise (`RT-A-01`, `RT-A-02`):** Brute-forcing or credential-stuffing the 6-digit password on exposed `3389/tcp`, `22/tcp`, or unthrottled `80/tcp` (`sslh`) against `officemgt` (no Fail2Ban) yields `sudo` root + full `office_db` + `.env.production` + unencrypted `backups/`.
2. **`permissions.manage` Self-Escalation to Super Admin (`RT-B-01`):** A compromised or rogue `permissions.manage` holder calls `POST /api/permissions/update` with `column: "all_access", value: true` -> full system takeover (billing adjustments, user password/role resets, door unlock, MikroTik routers, audit/DB access).
3. **Plaintext HTTP MITM / Cookie Hijack (`RT-A-03`, `RT-A-04`):** Any user/partner visiting `http://office.speednetkhulna.com` or `http://partner.speednetkhulna.com` transmits credentials and `HttpOnly` session cookies in cleartext (`COOKIE_SECURE=false`, no HTTP->HTTPS redirect, `CORS_ALLOW_INSECURE_ORIGINS=1`).
4. **Support / Technician WhatsApp Hijack + Customer & SMS Extraction (`RT-B-04`, `RT-B-05`, `RT-B-06`, `RT-B-07`):** Any of **54** non-`all_access` staff disconnects `leave`/`support` corporate WhatsApp sessions or re-links a rogue phone, extracts global `sms_logs`, reads internal ticket notes, and (for non-tech branch users) scrapes all `network_customers`.
5. **Cloud Ransomware/Host Loss With Broken Off-Site Backups (`RT-D-01`, `RT-D-02`):** Because Mega cloud sync has failed continuously since **2026-11-25** (quota exhausted), `backups/wal` is `0777`, and local dumps sit unencrypted on the same host, host compromise or ransomware destroys production AND backups together.

### 8. What must I fix immediately (0–48 hours)?
1. **VPS Access Lockdown:** Disable `PasswordAuthentication no` in `sshd_config`, disable/UFW-restrict `3389/tcp` (XRDP) to VPN/admin IP only, enable `fail2ban`, remove `22/tcp` SSH multiplexing from `sslh` port `80` (or lock SSH to static admin/VPN IPs + SSH Ed25519 keys), and rotate the `officemgt` password to a strong unique passphrase + remove unused UFW allow rules (`8443,993,995,465,5433,15432,54321,55432,4000,9009,8081`).
2. **Code Hotfix — Escalation & Critical AuthZ (`RT-B-01`, `RT-B-02`, `RT-B-03`, `RT-B-04`):**
   - Enforce `actorHasAllAccess(req.user)` + target protection inside `permissionController.js:updatePermission`.
   - Parameterize `department` in `attendanceController.js:219` (`$2` instead of string interpolation).
   - Separate physical door unlock / ZKTeco admin from `p_manage_leaves` into a dedicated `attendance.device.manage` / `attendance.door.unlock` permission.
   - Restrict WhatsApp session start/stop/QR/reconnect/disconnect to dedicated `whatsapp.manage` (remove `support.ticket.*`, `reports.view`, `leave.manage`).
3. **Restore Off-Site Backups & Fix WAL Permissions (`RT-D-01`, `RT-D-02`):** Provision paid cloud/S3-compatible backup storage (or prune `.wwebjs_cache` bloat from `office_files_backup.sh` + clean stale files), `chmod 750 backups/wal` (not `777`), `chmod 600` leftover dumps (or remove stale dumps after off-site verification).
4. **Enforce HTTPS + `COOKIE_SECURE=true` (`RT-A-03`, `RT-A-04`):** Set `301 https://$host$request_uri` on Nginx `8080` (or verify ISP DPI workaround compatibility cleanly via HTTPS-only policy), remove `CORS_ALLOW_INSECURE_ORIGINS=1` and `ALLOW_INSECURE_PARTNER_IP=true`, and set `COOKIE_SECURE=true`.

### 9. What can wait (Short-to-Medium Term, 1–4 weeks)?
- Filtering `is_internal` comments (`RT-B-05`), adding `requireSupportOffice` to `/customers/search` (`RT-B-06`), scoping `/sms-logs` + rate-limiting `/send-sms` (`RT-B-07`), restricting `invoice/send-email` recipients + `nodemailer` upgrade (`RT-B-08`), validating `routeVisitController` `photo_url` + gating reports (`RT-B-09`), and owner/manager auth on `PRIVATE_UPLOAD_DIRS` (`RT-B-10`) — target **Week 1** sprint.
- Tightening TLSv1.2 ciphers, deduplicating Express/Nginx CSP headers, adding DNS CAA & DMARC (`RT-D-03`, `RT-A-05`), pinning `postgresql.conf` `listen_addresses = '127.0.0.1'`, migrating `users.nid_number` (`86` rows) to encrypted values, setting `ROUTER_VAULT_KEY` & `BIOMETRIC_PUSH_SECRET`, resolving Puppeteer `--no-sandbox` / `whatsapp-worker` isolation, removing GUI/desktop tools (`vscode-tunnel`, `opencode`, `wine`, `cups`) from prod VPS, and merging Dependabot/CVE updates — target **Weeks 2–4**.

### 10. What evidence proves each conclusion?
Every claim in this report suite is backed by exact, session-verified file paths/line numbers (on `main` @ `54f022c`), live external probes against `office.speednetkhulna.com` / `partner.speednetkhulna.com` / `${PROD_IP}`, and live read-only inspection of Nginx, UFW, `sshd -T`, `ss`, PostgreSQL config, `backup.log`, `.env.production` flags, and `v_effective_user_permissions` non-PII aggregates. Full citations appear across:
- [SECURITY_RED_TEAM_AUDIT_2026-12-01.md](SECURITY_RED_TEAM_AUDIT_2026-12-01.md)
- [EXTERNAL_ATTACK_SURFACE.md](EXTERNAL_ATTACK_SURFACE.md)
- [API_AUTHORIZATION_AUDIT.md](API_AUTHORIZATION_AUDIT.md)
- [VPS_INFRASTRUCTURE_AUDIT.md](VPS_INFRASTRUCTURE_AUDIT.md)
- [SECURITY_REMEDIATION_ROADMAP.md](SECURITY_REMEDIATION_ROADMAP.md)
- [SECURITY_REGRESSION_TEST_PLAN.md](SECURITY_REGRESSION_TEST_PLAN.md)
