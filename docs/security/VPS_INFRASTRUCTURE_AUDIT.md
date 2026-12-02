# VPS & Infrastructure Security Audit (Phase 6)

**Assessment Date:** 2026-12-01 / 2026-12-02  
**Host:** Ubuntu 24.04.2 LTS (`Linux 6.8.0-142-generic`), 15 GiB RAM, 195 GiB root LV (48% used / 97 GiB free)  
**Access Method:** Authorized read-only inspection via SSH (`officemgt@${PROD_IP}`) — zero host configs modified.

---

## 1. Host & Service Posture Summary

| Area | Observed State (Redacted) | Risk Assessment |
|---|---|---|
| **OS & Kernel Updates** | Ubuntu `24.04.2 LTS`; `6.8.0-142-generic`; **`*** System restart required ***`**; `unattended-upgrades` active (`Dec 1 06:23`); `117` non-security apt upgrades pending | **Medium** — unapplied kernel reboot leaves kernel-level patches inactive. |
| **Privilege Model (`officemgt`)** | `uid=1000(officemgt)` is in **`sudo`, `lxd`, `postgres`, `adm`**; owns PM2 API workers, WhatsApp worker, Chrome GUI, VS Code tunnel, OpenCode daemon, Wine, and backups | **High** — zero isolation between Node/Chromium apps and DB/sudo/backup privilege! Compromising Puppeteer/Node immediately yields DB & `sudo`/`lxd` access. |
| **SSH (`sshd -T`)** | `port 22`, **`passwordauthentication yes`**, `maxauthtries 6`, `permitrootlogin without-password`, `x11forwarding yes` | **Critical** — combined with weak 6-digit password on `officemgt` (`RT-A-01`). |
| **Fail2Ban** | **`inactive`** (`systemctl is-active fail2ban`) | **Critical** — no automated IP banning after SSH or XRDP auth failures. |
| **`sslh` Port 80 Multiplexer** | Runs as **`root`**: `--listen 0.0.0.0:80 --ssh 127.0.0.1:22 --http 127.0.0.1:8080 --timeout 5` | **High** — exposes SSH over unthrottled port `80/tcp` without preserving external client IP (`127.0.0.1` loopback), and runs as `root`. |
| **UFW Firewall** | `active` (Default `deny` incoming); **Excessive ALLOW rules:** `3389/tcp` (v4+v6), `22/tcp (OpenSSH)` after `LIMIT`, plus unused ports `8443, 993, 995, 465, 5433, 15432, 54321, 55432, 4000, 9009, 8081` | **High** (`3389/tcp` XRDP open globally) + **Medium** (11 stale open UFW rules + redundant `22/tcp ALLOW`). |
| **PostgreSQL 16** | `listen_addresses = '*'`, `port = 5432`, `ssl = on`, `archive_mode = on`; `pg_hba.conf`: `local peer`, `127.0.0.1/32` & `::1/128` `scram-sha-256`, **`0.0.0.0/0 reject`** | **Low (Protected)** — external `5432` blocked by UFW + `pg_hba.conf` `reject`; should still bind `listen_addresses = '127.0.0.1'`. |
| **Running Desktop / Dev Daemons** | `xrdp`, `Xorg :10`, signed-in desktop `chrome` (`PID 3828679`), `vscode` tunnel (`officemgt-server`), `opencode` (`127.0.0.1:49374`), `wineserver` (`127.0.0.1:22346`), `cupsd`/`cups-browsed`, headless WhatsApp `chrome` with **`--no-sandbox --disable-setuid-sandbox`**, `deployWebhook.js` (`127.0.0.1:4567`) | **Medium-High** — unnecessary production host attack surface & lateral-movement risk. |
| **`.env.production` Security Flags** | `NODE_ENV=production`, **`COOKIE_SECURE=false`**, **`ALLOW_INSECURE_PARTNER_IP=true`**, **`CORS_ALLOW_INSECURE_ORIGINS=1`**, `DB_SSL` (unset), `BIOMETRIC_PUSH_ALLOWED_IPS` (`192.168.144.3,192.168.144.2`), **`BIOMETRIC_PUSH_SECRET` (unset)**, **`ROUTER_VAULT_KEY` (unset)**, `DEPLOY_WEBHOOK_ENABLED` (unset), `JWT_SECRET` / `SESSION_SECRET` / `INTERNAL_AUTOMATION_TOKEN` (128 chars), `WHATSAPP_WORKER_API_KEY` (32 chars) | **High** — insecure transport flags (`COOKIE_SECURE`, CORS), missing `BIOMETRIC_PUSH_SECRET` and `ROUTER_VAULT_KEY`. |
| **Secrets Directory Permissions** | `/home/officemgt/office_app/secrets` is **`drwx------` (`700`)** owned by `officemgt:officemgt` | **Good** — restricts direct filesystem reads from non-`officemgt` local users. |
| **Backups & PITR Status** | Daily `pg_dump` (`3.2G` in `backups/db`, verified via `pg_restore --list`); `pitr_test_20261116` proves prior local PITR drill on Nov 16; **HOWEVER: Mega `mega-crypt:` cloud uploads 100% failing (`Request over quota`) since Nov 25**, Dec 1 `office_files_backup.sh` tarball failed locally, **`backups/wal` is `0777`**, and leftover `0664` dumps exist | **Critical** — zero off-site backups or off-site WAL safety for 6+ days! |

---

## 2. Detailed Infrastructure Findings (Categories D & E)

### `RT-D-01` — Off-Site Cloud Backups & WAL Sync Continuously Failing Since Nov 25 (Mega Quota Exhausted) + Dec 1 Local Files Backup Failed
- **Severity:** **Critical** | **Confidence:** **Confirmed** | **Urgency:** **Immediate (0–24h)**
- **Affected Component:** `/home/officemgt/office_app/backups/`, `server/scripts/office_pg_backup.sh`, `server/scripts/office_files_backup.sh`, `server/scripts/office_wal_sync.sh`, `mega-crypt:` remote
- **Redacted Exact Evidence:**
  - `/home/officemgt/office_app/backups/backup.log`: flooded with `ERROR : ...: Failed to copy: upload file failed to create session: Request over quota` on every 15-min WAL sync and nightly DB/file uploads (`Dec 1 13:46` latest observed; Mega account 20 GB free tier exceeded).
  - `/home/officemgt/office_app/backups/files`: total `15G` across Nov 2–Nov 30, missing 11+ days (including **Dec 1**, Nov 21–26, Nov 28–29) and spiking up to `2.0G`/tar because `office_files_backup.sh:36-37` archives live Chromium profile dirs `.wwebjs_auth` and `.wwebjs_cache` alongside `uploads/` (`52M`), `.env.production`, and `mikrotik_support_devices.enc.json`.
  - `/home/officemgt/office_app/backups/db`: `3.2G` local `office_db_*.dump` (`Nov 1` – `Dec 1`, `137M` today) stored unencrypted on the same root filesystem (`/`).
- **Attacker Prerequisites:** Host disk failure, ransomware, or `officemgt` compromise (`RT-A-01`).
- **Attack Scenario:** An attacker who compromises the VPS or encrypts `/home/officemgt/office_app` destroys both live PostgreSQL data AND all recent local backups (`backups/db`, `backups/files`, `backups/wal`), while Mega off-site storage contains no DB dumps, file archives, or WAL segments newer than ~Nov 25. Conversely, anyone accessing `backups/files/*.tar.gz` gets plaintext `secrets/.env.production` inside an unencrypted local tarball.
- **Realistic Impact:** Multi-day irreversible data loss (`RPO > 6 days` instead of 15 min) after host loss or ransomware.
- **Externally Exploitable:** No (resilience/availability/recovery failure amplifying host attacks).
- **Safe Verification Steps:** Inspect `backup.log` tail and `ls -lh backups/db backups/files` read-only.
- **Recommended Fix:**
  1. Immediately migrate off the 20 GB free Mega tier to dedicated paid object storage (e.g., Backblaze B2 / S3 / paid Mega with `rclone crypt`) sized for 30+ days of DB + uploads + WAL.
  2. Stop archiving `.wwebjs_cache` (and volatile Chromium lock/temp files) in `office_files_backup.sh` so tars don't bloat to 2 GB or fail mid-read.
  3. Encrypt local DB/file backups with age/GPG public key (offline private key) so server breach alone cannot decrypt backups or extracted secrets.
  4. Add explicit cron alert (monitoring/email/webhook) whenever `rclone` or `tar`/`pg_dump` exits non-zero.
- **Regression Test:** Scheduled backup verification job asserting latest cloud `office_db_*.dump` timestamp < 26h, latest WAL segment < 30m, and `office_files_*.tar.gz` exists for current date.

---

### `RT-D-02` — World-Writable (`0777`) WAL Archive Directory & World-Readable (`0664`) Legacy Database Dumps
- **Severity:** **High** | **Confidence:** **Confirmed** | **Urgency:** **Immediate (0–48h)**
- **Affected Component:** `/home/officemgt/office_app/backups/wal`, `/home/officemgt/office_app/backups/*.dump`, `revert_reseller4_20261019.sql`, `/etc/postgresql/16/main/conf.d/wal_archiving.conf`
- **Redacted Exact Evidence:**
  - `ls -ld /home/officemgt/office_app/backups/wal`: **`drwxrwxrwx`** (`0777` `officemgt:officemgt`), and `wal_archiving.conf` runs `chmod 644 /home/officemgt/office_app/backups/wal/%f`.
  - `ls -lh /home/officemgt/office_app/backups/`: leftover manual files `final_current.dump` (`71M`, `0664`), `office_full.dump` (`71M`, `0664`), `revert_reseller4_20261019.sql` (`4.2K`, `0664`), `uploads_backup.tar.gz` (`41M`, `0664`).
- **Attacker Prerequisites:** Local code execution under any unprivileged local user on VPS (e.g., `www-data`, compromised package/daemon).
- **Attack Scenario:** Because `backups/wal` is world-writable (`777`) and archived WAL segments are `644` (plus legacy DB dumps are `664` world-readable), any unprivileged local user can read historical database transactions/customer records or delete/corrupt WAL files to sabotage PostgreSQL PITR recovery.
- **Realistic Impact:** Local PII/database disclosure across OS privilege boundaries and silent PITR recovery corruption.
- **Externally Exploitable:** No (requires local OS execution / post-exploitation).
- **Safe Verification Steps:** `ls -ld backups/wal` and `ls -la backups/`.
- **Recommended Fix:** Assign ownership `postgres:officemgt` (`chmod 770 /home/officemgt/office_app/backups/wal`), update `wal_archiving.conf` from `chmod 644` to `chmod 640`, delete stale manual dumps (`final_current.dump`, `office_full.dump`, `revert_reseller4_20261019.sql`, `uploads_backup.tar.gz`) after verifying off-site archival, and `chmod 600` any remaining local archives.
- **Regression Test:** Host CIS/audit check failing if any directory/file under `/home/officemgt/office_app/backups` has world read/write bits (`-perm /007`).

---

### `RT-D-03` — Weak TLSv1.2 Ciphers, Duplicate CSP Headers, Missing Nginx Static Security Headers, & Absent CAA
- **Severity:** **Medium** | **Confidence:** **Confirmed** | **Urgency:** **Medium-term (2 weeks)**
- **Affected Component:** `/etc/nginx/sites-enabled/office`, `/etc/nginx/sites-enabled/partner-ip`, `server/middleware/index.js:18-37`, DNS zone
- **Redacted Exact Evidence:**
  - `openssl s_client` on `office.speednetkhulna.com:443`: accepts `ECDHE-RSA-AES128-SHA`, `AES256-SHA`, `AES128-GCM-SHA256`, `ECDHE-RSA-AES128-SHA256`, `ECDHE-RSA-AES256-SHA384`.
  - `/api/health` emits two `Content-Security-Policy` headers (Nginx `frame-src https://maps.google.com ...` + Helmet `frame-src 'none'`), duplicate `HSTS`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`.
  - `nginx` `office` lines `226-235` match `.js/.css/...` without re-declaring `add_header` security headers; `partner-ip:95` CSP omits `default-src`/`script-src`; zero DNS CAA records (`ENODATA`).
- **Attacker Prerequisites:** Passive/active TLS downgrade or XSS/misconfigured frame defense scenario.
- **Attack Scenario:** Legacy CBC/SHA-1 and non-PFS RSA ciphers weaken forward secrecy if a private key is later compromised, conflicting CSP headers complicate policy auditing and risk unintended header mismatches across `/api/` vs static routes, and lacking CAA permits unauthorized CAs to issue certs for `*.speednetkhulna.com`.
- **Realistic Impact:** Weakened transport cryptography and inconsistent browser policy enforcement.
- **Externally Exploitable:** Conditional (TLS handshake probing verified).
- **Safe Verification Steps:** Run `openssl s_client -tls1_2 -cipher ...` and `curl -sI` on `/` and `/api/health`.
- **Recommended Fix:** Configure Mozilla Intermediate/Modern Nginx TLS (`ECDHE+AESGCM:ECDHE+CHACHA20`, disable SHA1/CBC/static-RSA), standardize CSP & security headers solely in Nginx (or remove overlapping Nginx headers on `/api/`), add security headers to static asset locations, and publish DNS CAA `issue "letsencrypt.org"`.
- **Regression Test:** Periodic TLS cipher check confirming SHA-1/CBC/static-RSA ciphers fail handshake and zero duplicate CSP headers appear.

---

### `RT-D-04` — Over-Permissive UFW Rules, `Chrome --no-sandbox`, Active Dev/GUI Daemons, `deployWebhook.js`, & Pending Kernel Reboot
- **Severity:** **Medium** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (1–2 weeks)**
- **Affected Component:** UFW rules, `whatsapp-worker` Chromium (`PID 152069`, `152383`), VS Code tunnel (`PID 373572`), `opencode` (`127.0.0.1:49374`), `wineserver` (`127.0.0.1:22346`), `cups-browsed`/`cupsd`, `deployWebhook.js` (`127.0.0.1:4567`), kernel `6.8.0-142-generic`
- **Redacted Exact Evidence:**
  - UFW allows `8443, 993, 995, 465, 5433, 15432, 54321, 55432, 4000, 9009, 8081` from `Anywhere` (IPv4+IPv6) even though nothing listens externally.
  - Headless WhatsApp Chrome sessions launch with `--no-sandbox --disable-setuid-sandbox` under `officemgt` (`sudo`/`postgres`/`lxd`).
  - `deployWebhook.js` remains running on `127.0.0.1:4567` and mapped at `/deploy-webhook` in Nginx (`office:247`), despite `fef2cdc` disabling webhook deploys.
  - `/var/run/reboot-required` indicates `*** System restart required ***`.
- **Attacker Prerequisites:** Local service bug, accidental port binding on stale UFW ports, or malicious WhatsApp media/link triggering renderer flaw in unsandboxed Chrome.
- **Attack Scenario:** Any vulnerability in an unsandboxed headless Chrome instance processing WhatsApp Web payloads runs directly as `officemgt` (`sudo`, `postgres`, `lxd`), instantly compromising the database and VPS. Stale UFW rules remove firewall protection if any temporary test daemon binds to `8443`/`5433`/`4000`/`8081`.
- **Realistic Impact:** Remote/renderer compromise escalating straight to full DB and host breach.
- **Externally Exploitable:** Indirectly (stale ports unused; WhatsApp Chromium processes external untrusted messages).
- **Safe Verification Steps:** Inspect `ufw status verbose`, `ss -tulpn`, `ps`, and `/var/run/reboot-required`.
- **Recommended Fix:** Delete the 11 unused UFW `ALLOW` rules, remove `location = /deploy-webhook` from Nginx and stop `deployWebhook.js` PM2 process, stop `vscode-tunnel`, `opencode`, `wineserver`, `cups-browsed`, `xrdp`/`lightdm`, run WhatsApp worker & Node backend under unprivileged dedicated non-`sudo`/non-`postgres` OS accounts (or container/VM with Chrome user-namespace sandbox enabled rather than `--no-sandbox`), and schedule a maintenance reboot to activate patched kernel images.
- **Regression Test:** Automated host baseline check ensuring UFW only allows `80`, `443`, and IP-restricted `22`; `ps` shows zero GUI/dev/webhook processes and zero `--no-sandbox` browsers under `sudo`-capable UIDs.

---

### `RT-D-05` — Biometric Push (`/iclock/*`) Relies Solely on Shared VPN/NAT IPs Without `BIOMETRIC_PUSH_SECRET`
- **Severity:** **Medium** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (2 weeks)**
- **Affected Component:** `/iclock/*` (`server/middleware/biometricAuth.js:48-76`), `.env.production` (`BIOMETRIC_PUSH_ALLOWED_IPS=192.168.144.3,192.168.144.2`, `BIOMETRIC_PUSH_SECRET=UNSET`), `biometric_devices` (`3` devices)
- **Redacted Exact Evidence:**
  - `.env.production`: `BIOMETRIC_PUSH_ALLOWED_IPS=192.168.144.3,192.168.144.2`, `BIOMETRIC_PUSH_SECRET=UNSET`.
  - `biometricAuth.js:69-76`: secret check is skipped entirely when `expectedSecret` is empty; authentication checks only `req.ip` allowlist + valid pre-registered `SN` (`biometric_devices`). Note `d3c7a2a` hardened external internet access (`BIOMETRIC_AUTO_REGISTER=false` + `trust proxy` loopback-only prevents `X-Forwarded-For` spoofing from the public internet).
- **Attacker Prerequisites:** Access to a host routed behind `192.168.144.2` or `192.168.144.3` (office LAN / VPN tunnel).
- **Attack Scenario:** Any compromised workstation or rogue device NATted behind `192.168.144.2/3` that knows or guesses one of the `3` active device serial numbers (`SN`) can inject forged attendance punches or poll device command queues (`/iclock/getrequest`) without knowing a shared secret.
- **Realistic Impact:** Attendance log falsification from internal LAN/VPN peers.
- **Externally Exploitable:** No (blocked externally by `BIOMETRIC_PUSH_ALLOWED_IPS` + Nginx/Express loopback-only `trust proxy`).
- **Safe Verification Steps:** Inspect `.env.production` keys (`BIOMETRIC_PUSH_ALLOWED_IPS`, `BIOMETRIC_PUSH_SECRET`) and `biometricAuth.js`.
- **Recommended Fix:** Generate and configure a per-device or shared `BIOMETRIC_PUSH_SECRET` (`x-biometric-secret` header / `?token=` query param if supported by ZKTeco firmware or dedicated TLS client cert / IPSec tunnel endpoint), and isolate biometric terminals onto a dedicated VLAN/tunnel source IP separate from staff workstations.
- **Regression Test:** `iclock` integration test confirming requests from allowed IP without valid `BIOMETRIC_PUSH_SECRET` return `401` once enabled.

---

## 3. Infrastructure Hardening Recommendations (Category E)

### `RT-E-01` — Bind PostgreSQL Exclusively to Loopback & Establish Quarterly Verified Restoration Drills
- **Severity:** **Low** | **Confidence:** **Confirmed** | **Urgency:** **Planned hardening (30–60 days)**
- **Affected Component:** `/etc/postgresql/16/main/postgresql.conf` (`listen_addresses = '*'`), backup restore governance (`backups/physical/pitr_test_20261116`)
- **Redacted Exact Evidence:** `postgresql.conf` sets `listen_addresses = '*'` causing PostgreSQL to listen on `0.0.0.0:5432` and `[::]:5432` (`ss -tulpn`), relying entirely on UFW default-deny and `pg_hba.conf` (`0.0.0.0/0 reject`) for external protection; last observed PITR restoration test directory `pitr_test_20261116` dates to 2026-11-16 (`15` days ago), with no automated restore-verification schedule.
- **Attacker Prerequisites:** Local UFW flush/misconfiguration or accidental `pg_hba.conf` edit.
- **Attack Scenario:** If UFW is temporarily disabled during maintenance or `pg_hba.conf` is broadened for a tunnel, `listen_addresses = '*'` immediately exposes PostgreSQL 16 on the public internet interface; meanwhile unverified backups risk silent corruption during emergency recovery.
- **Realistic Impact:** Loss of defense-in-depth at socket binding layer and uncertain RTO/RPO under disaster recovery.
- **Externally Exploitable:** No (blocked today by UFW + `pg_hba.conf`).
- **Safe Verification Steps:** Inspect `postgresql.conf`, `pg_hba.conf`, `ss -tulpn`, and `ls -la backups/physical/`.
- **Recommended Fix:** Set `listen_addresses = '127.0.0.1'` in `postgresql.conf` (and reload PostgreSQL during maintenance), and institute an automated quarterly restore drill verifying both `pg_dump` + WAL PITR and encrypted `uploads/` tarballs into an isolated staging DB/VM.
- **Regression Test:** `ss -tlpn | grep 5432` confirms binding on `127.0.0.1:5432` only; quarterly restore drill log signed off.

---

### `RT-E-02` — Isolate Node.js & Headless WhatsApp Chromium From Privileged `sudo`/`postgres`/`lxd` Account
- **Severity:** **Low** | **Confidence:** **Confirmed** | **Urgency:** **Planned hardening (30–60 days)**
- **Affected Component:** Linux user `officemgt` (`groups=sudo,lxd,postgres`), PM2 `office-api-a/b` (`5002`/`5003`), `whatsapp-worker` (`4010`), PostgreSQL 16
- **Redacted Exact Evidence:** All web services (`server/index.js`, `whatsapp-worker/server.js`, headless Chrome, `deployWebhook.js`, backups, and `secrets/`) execute under the single interactive account `officemgt`, which also owns `sudo`, `lxd` (root-equivalent container group), and `postgres` group memberships.
- **Attacker Prerequisites:** Any remote code execution in Node.js, Puppeteer/Chromium, or an npm dependency.
- **Attack Scenario:** Instead of containment within a service sandbox, application-tier compromise immediately inherits `officemgt` home directory, `.env.production`, `backups/`, `lxd`, and `sudo` escalation paths.
- **Realistic Impact:** Total vertical escalation from application RCE to infrastructure/DB takeover.
- **Externally Exploitable:** No (post-exploitation blast-radius reduction).
- **Safe Verification Steps:** Inspect `id officemgt` and `ps -eo user:14,pid,comm` read-only.
- **Recommended Fix:** Run Node API and WhatsApp worker under dedicated unprivileged systemd service users (`office-api`, `wa-worker`) with `ProtectSystem=strict`, `NoNewPrivileges=true`, zero `sudo`/`lxd`/`postgres` group memberships, and isolated `secrets/` read-only ACLs.
- **Regression Test:** `id <service_user>` confirms absence from `sudo`/`lxd`/`postgres`/`adm`; `systemctl show` confirms systemd sandboxing active.

---

### `RT-E-03` — Enforce CI Supply-Chain Gates, Action SHA Pinning & Dependabot SLA
- **Severity:** **Low** | **Confidence:** **Confirmed** | **Urgency:** **Planned hardening (30 days)**
- **Affected Component:** `.github/workflows/deploy.yml`, `.github/workflows/secrets-scan.yml`, `.github/dependabot.yml`
- **Redacted Exact Evidence:** `.github/workflows/deploy.yml` installs server packages with `npm ci --omit=dev --no-audit`, references GitHub Actions by floating major tags (`actions/checkout@v5`, `actions/setup-node@v5`, `actions/download-artifact@v4`), and `gh pr list` shows **13 open Dependabot PRs** dating back to 2026-10-19 (`#32`–`#67`).
- **Attacker Prerequisites:** Upstream GitHub Action tag hijack or known CVE exploitation window due to unmerged dependency PRs.
- **Attack Scenario:** Compromised floating `@v5` GitHub Action or unpatched `npm` advisory silently enters production during automated main-branch deployments because `npm audit` is omitted and Dependabot PRs accumulate unmerged.
- **Realistic Impact:** Elevated CI/CD supply-chain risk and prolonged CVE exposure windows.
- **Externally Exploitable:** No.
- **Safe Verification Steps:** Inspect `.github/workflows/deploy.yml` and run `gh pr list`.
- **Recommended Fix:** Pin third-party GitHub Actions to verified 40-char commit SHAs, add a blocking `npm audit --omit=dev --audit-level=high` job (once existing alerts are triaged), establish a weekly Dependabot review SLA, and verify/mirror SheetJS `xlsx` tarballs internally.
- **Regression Test:** CI lint step fails on non-SHA-pinned `uses:` references or unacknowledged High/Critical production `npm audit` findings.
