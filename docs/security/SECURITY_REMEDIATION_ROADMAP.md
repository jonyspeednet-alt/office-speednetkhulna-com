# Security Remediation Roadmap — Speed Net Khulna Office Management System

**Baseline:** `main` @ `54f022c` | **Audit Date:** 2026-12-01 / 2026-12-02  
**Goal:** Sequenced, minimal-disruption remediation plan prioritizing real exploitability, host/database survival, and least-privilege RBAC.

---

## Phase 0 — Immediate Emergency Actions (0–48 Hours)

| Priority | Finding(s) | Exact Action | Owner / Verification |
|---|---|---|---|
| **P0-1** | **`RT-A-01`**, **`RT-A-02`** | **Lock down VPS SSH & Kill XRDP:** (1) Provision Ed25519 SSH keys for admins & CI deploy runner; set `PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `X11Forwarding no` in `/etc/ssh/sshd_config.d/99-hardening.conf` and reload `sshd`. (2) Rotate `officemgt` password to 24+ char random passphrase. (3) Immediately `ufw delete` `3389/tcp` (v4+v6) & `systemctl disable --now xrdp xrdp-sesman lightdm`. (4) Install/enable `fail2ban` (`sshd` jail). (5) Remove `--ssh 127.0.0.1:22` from `/etc/default/sslh` and restrict UFW `22/tcp` to static office/VPN/deploy IPs (remove generic `22/tcp (OpenSSH) ALLOW IN Anywhere`). | Verify `sshd -T`, `ufw status verbose`, `fail2ban-client status sshd`, and external scan showing only `80` & `443` open. |
| **P0-2** | **`RT-D-01`**, **`RT-D-02`** | **Restore Off-Site Backups & Fix `backups/wal` (`0777`):** (1) Fix WAL perms immediately: `chown postgres:officemgt /home/officemgt/office_app/backups/wal && chmod 770 ...` and update `wal_archiving.conf` to `chmod 640`. (2) `chmod 600` or remove stale `final_current.dump`, `office_full.dump`, `revert_reseller4_20261019.sql`, `uploads_backup.tar.gz`. (3) Upgrade off-site storage (`rclone crypt` to S3/Backblaze B2 or paid Mega quota) and exclude `.wwebjs_cache` from `office_files_backup.sh`. (4) Confirm one fresh `office_pg_backup.sh`, `office_files_backup.sh`, and `office_wal_sync.sh` succeeds end-to-end. | `ls -ld backups/wal` (`770`); `rclone ls` confirms today's encrypted DB dump, file tar, and WAL segments uploaded. |
| **P0-3** | **`RT-B-01`** | **Patch `all_access` Self-Escalation (`permissionController.js`):** Add `actorHasAllAccess(req.user)` + target Super-Admin/all-access protection (matching `roleController.js` `36f9548`) inside `POST /api/permissions/update`, blocking self-grant and unauthorized `all_access` / `permissions.manage` grants. Audit `user_permission_overrides` (`349` rows) and verify why `1` non-`all_access` user holds `permissions.manage`. | Regression test confirms `403` when non-`all_access` `permissions.manage` attempts `all_access` toggle or Super Admin modification. |
| **P0-4** | **`RT-A-03`**, **`RT-A-04`** | **Enforce HTTPS Everywhere & Secure Cookies:** Replace Nginx port `80` (`127.0.0.1:8080`) SPA/API pass-through with `return 301 https://$host$request_uri;` (except `/.well-known/acme-challenge/` + internal LAN `/iclock/` if devices cannot use TLS). Remove `COOKIE_SECURE=false`, `CORS_ALLOW_INSECURE_ORIGINS=1`, and `ALLOW_INSECURE_PARTNER_IP=true` from `.env.production` and reload PM2. | `curl -I http://office.speednetkhulna.com/` & `http://partner.speednetkhulna.com/` -> `301` to `https://`; login `Set-Cookie` contains `Secure`. |

---

## Phase 1 — Short-Term Security Fixes (Week 1)

| Priority | Finding(s) | Exact Action | Verification |
|---|---|---|---|
| **P1-1** | **`RT-B-02`** | Parameterize `department` (`$2`) in `server/controllers/attendanceController.js:219`; enforce `typeof department === 'string'`. | Attendance raw-logs test passes with SQL metacharacters and rejects malformed array queries cleanly. |
| **P1-2** | **`RT-B-03`** | Decouple biometric hardware/door unlock from `p_manage_leaves` in `server/routes/attendanceRoutes.js`: introduce explicit `attendance.door.unlock` & `attendance.device.manage` permissions (`all_access` / designated admins only). | Leave-approver (`6` non-`all_access` staff) receives `403` on `/remote-unlock`, `/devices*`, `/device-command`. |
| **P1-3** | **`RT-B-04`** | Lock down `whatsappRoutes.js` AND `supportRoutes.js:135-137`: require dedicated `whatsapp.manage` permission; strip `support.ticket.create`, `support.ticket.update`, `leave.manage`, `reports.view`, and `users.manage`. | Only authorized WhatsApp operators (`all_access` / explicit grant) can view QR, reconnect, disconnect, or send test WhatsApp messages (`54` non-`all_access` users drop to `0` unauthorized). |
| **P1-4** | **`RT-B-05`** | Filter `is_internal = TRUE` out of `getTicket`, `listTicketComments`, `listCustomerComments`, and timeline APIs in `supportController.js` whenever `isFieldTechnician(req.user)` or caller lacks internal-note permission. | Technician API integration test verifies `is_internal` comments never appear in response payload. |
| **P1-5** | **`RT-B-06`** | Add `requireSupportOffice` to `GET /api/support/customers/search` (`supportRoutes.js:75`), enforce router/office ownership filter inside `searchCustomers`, and apply rate limiting. | Branch user in Boyra/Gollamari/Sonadanga receives zero customer records belonging to other offices. |
| **P1-6** | **`RT-B-07`** | Split `GET /sms-logs` & `POST /send-sms` out of `support.ticket.view`/`create` into dedicated `support.sms.view`/`send` permissions, scope logs by office/sender for non-admins, and add per-user rate limit on `POST /send-sms`. | Technicians (`31`) receive `403` on `/sms-logs` and `/send-sms`. |
| **P1-7** | **`RT-B-08`** | Gate `/invoice/*/send-email` on `billing.invoice.send` / `billing.generate_bill`, validate `to_email` against DB reseller contacts, write `reseller_financial_audit_logs`, and upgrade `nodemailer >= 10.6.2`. | View-only billing user gets `403`; send writes financial audit record. |
| **P1-8** | **`RT-B-09`**, **`RT-B-10`** | Remove untrusted `req.body.imageFilename` / arbitrary `photo_url` trust in `routeVisitController.js`; gate `/route-visits/reports/*` & `/targets` behind `route_visit.verify` (or self-scope); move `/uploads/partner_onboarding`, `/seals`, `/partner` behind controller authorization + UUID filenames. | Non-marketing user gets `403` on team route-visit reports; unprivileged staff cannot fetch another office's onboarding KYC or seals. |
| **P1-9** | **`RT-C-01`** | Serialize concurrent `leaveSubmissionController.submitLeave` per user with `SELECT pg_advisory_xact_lock($1)` and add PostgreSQL range exclusion check. | Parallel `Promise.all` leave test allows at most 1 overlapping/within-quota request. |

---

## Phase 2 — Medium-Term Infrastructure & Supply-Chain Hardening (Weeks 2–4)

| Priority | Finding(s) | Exact Action | Verification |
|---|---|---|---|
| **P2-1** | **`RT-D-03`** | Harden Nginx TLSv1.2 ciphers (disable CBC, SHA-1, static RSA) on both `office` & `partner-ip` vhosts; deduplicate Express Helmet vs Nginx CSP/security headers; complete CSP (`default-src 'self'; script-src 'self'`) on `partner.speednetkhulna.com`; keep security headers on static locations; publish DNS CAA (`letsencrypt.org`). | SSL/header scanner confirms zero weak ciphers, single authoritative CSP, and valid CAA DNS response. |
| **P2-2** | **`RT-D-04`** | Remove the 11 stale open UFW port rules (`8443,993,995,465,5433,15432,54321,55432,4000,9009,8081`), stop `deployWebhook.js` + remove `/deploy-webhook` Nginx location, stop `vscode-tunnel`, `opencode`, `wineserver`, `cups-browsed`, apply pending reboot for kernel updates, and create unprivileged non-`sudo`/`non-postgres` OS user(s) for Node + sandboxed WhatsApp worker (removing Chrome `--no-sandbox`). | `ss -tulpn`, `ufw status verbose`, `ps`, and `id` show minimal least-privilege runtime footprint. |
| **P2-3** | **`RT-D-05`**, **`RT-C-04`** | Set `BIOMETRIC_PUSH_SECRET` across ZKTeco ADMS push headers/URLs + `.env.production`; configure dedicated `ROUTER_VAULT_KEY` and re-encrypt the 4 `mikrotik_routers` records away from `JWT_SECRET`. | `/iclock/*` without secret fails `401`; router sync works with `ROUTER_VAULT_KEY` after `JWT_SECRET` test change. |
| **P2-4** | **`RT-C-05`** | Add field-level encryption (`enc:` AES-256-GCM) backfill for the `86` plaintext `users.nid_number` rows; merge open Dependabot security PRs (`whatsapp-worker` critical/high CVEs, `cross-spawn` in `client`/`worker`/`technician-app`, `react-router`, `vite`, `body-parser`, `node-forge`/`undici`); add `npm audit` CI check & pin GitHub Actions by commit SHA; encrypt local backups at rest with GPG public key. | Zero plaintext digit `nid_number` rows; `npm audit --omit=dev --audit-level=high` reports 0 critical/high in `server`, `client`, `client-partner`, `whatsapp-worker`. |

---

## Phase 3 — Governance & Long-Term Resilience (30–60 Days)

| Priority | Finding(s) | Exact Action | Verification |
|---|---|---|---|
| **P3-1** | **`RT-C-02`** | Enforce password entropy/common-password checks across staff & partner portals; roll out TOTP/WebAuthn MFA mandatory for `all_access`, `permissions.manage`, HR, and finance roles. | MFA challenge enforced on privileged logins. |
| **P3-2** | **`RT-A-05`** | Deploy DKIM signing, verify outbound mailer SPF alignment, tighten SPF `~all` -> `-all`, and publish `_dmarc.speednetkhulna.com` (`p=quarantine` -> `reject`). | DNS & DMARC/DKIM alignment check passes. |
| **P3-3** | **`RT-E-01`**, **`RT-E-02`** | Set `postgresql.conf` `listen_addresses = '127.0.0.1'`; establish quarterly automated backup restoration drill verifying both PostgreSQL PITR recovery and encrypted files/uploads restore into an isolated staging DB. | `ss -tln` shows `127.0.0.1:5432` only; restore drill report signed quarterly. |
