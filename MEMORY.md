# MEMORY.md - Long-Term Memory

## Project: office.speednetkhulna.com

**Speednet Khulna** — একটি office management / ISP billing platform (reseller + user management, billing, channel partners, profit sharing, product catalog)।

## Access & Credentials

সমস্ত access credentials `secrets/` folder-এ আছে (local Windows machine):
- `secrets/ACCESS_CREDENTIALS.md`, `secrets/.env`, `secrets/ssh_key`

### Server (Production) — migrated 2026-09-15 from speeuvmq/21098 to officemgt/22
- **IP:** `${PROD_IP}` (SpeedNet AS136009, Khulna)
- **SSH Port:** 22
- **SSH User:** `officemgt`
- **App root:** `/home/officemgt/office_app`
- **Node:** v24.13.1 (nvm), npm 11.8.0
- **PM2:** 2 fork instances (`office-api-a`:5002, `office-api-b`:5003), ecosystem.config.js
- **nginx:** reverse proxy `127.0.0.1:8080` (site config `office`) → upstream office_backend 5002/5003; static `/home/officemgt/office_app/client/dist`
- **Env file (authoritative):** `/home/officemgt/office_app/secrets/.env.production` (loaded via `server/utilities/envLoader.js` root=`app root`). `server/.env` is legacy/UNUSED (stale DB_HOST, PORT=5000).
- **Note:** GitHub Actions canNOT reach this server yet — runner (US) SSH :22 times out (provider/ISP edge block; check-host worldwide also timeout). Deploys via PC only. DNS `office.speednetkhulna.com` STILL points OLD server (199.188.200.186, Namecheap). nginx not yet listening publicly on 80/443; site still live from old server.

### Database (Production)
- **Engine:** PostgreSQL
- **Host:** `localhost:5432`
- **User:** `${DB_USER}`
- **Password:** `${DB_PASS}`
- **Database:** `${DB_NAME}`
- **DB Owner:** role `${SSH_USER}` (for DDL/migration ops)
- **Users count:** ~82

### Domains & Paths
| Site | Path | URL |
|------|------|-----|
| Office App (frontend) | `/home/officemgt/office_app/client/dist` | `https://office.speednetkhulna.com` |
| Office App (backend) | `/home/officemgt/office_app/server/` | Same domain, `/api/*` via nginx reverse proxy |
| Partner Portal | `/home/officemgt/office_app/client-partner` | `https://partner.speednetkhulna.com` |
| Public Website | `/home/officemgt/office_app/public_html/` | `https://speednetkhulna.com` |

### Proxy Architecture (new server — nginx, no Apache/proxy.php)
- nginx site `office`: server_name office.speednetkhulna.com; listens 127.0.0.1:8080; static from `client/dist`; `/api/` and `/uploads/` proxied to upstream `office_backend` (5002/5003, least_conn failover)
- Legacy Apache + `proxy.php` architecture applied to the OLD server only.

### Key Internal Tokens
- `INTERNAL_AUTOMATION_TOKEN`: for internal API calls (see server .env)
- `WHATSAPP_WORKER_API_KEY`: for WhatsApp worker communication
- `JWT_SECRET` / `SESSION_SECRET`: in server `.env`

### Crontab (new server — PM2-based watchdog, hardened 2026-09-15)
- `* * * * *` staggered (0/10/20/30/40/50s) `office_health_watchdog.sh` (PM2-based, lock-dir `logs/health_watchdog.lock`)
- `* * * * *` + `* * * * * sleep 30` `synthetic_30s_monitor.sh`
- `5 0 * * *` `uptime_daily_report.sh`
- `@reboot sleep 10 && cd /home/officemgt/office_app && pm2 resurrect > /dev/null 2>&1`
- Watchdog scripts: `server/scripts/office_health_watchdog.sh` (5839B, PM2-based, Sep 15). Legacy wrapper-based `scripts/office_health_watchdog.sh` (Sep 7) still on server, unused.
- Deploy installs updated script versions to `$RemoteRoot/scripts/` matching repo `server/scripts/`.

### SSL (speednetkhulna.com + www)
- **Tool:** acme.sh at `/home/${SSH_USER}/.acme.sh/`, webroot HTTP-01 via `~/public_html`
- **CA:** ZeroSSL DV90 (account default fallback: Let's Encrypt); deploy hook `cpanel_uapi` auto-installs cert to hosting
- **Renewed:** 2026-08-22 → valid till Nov 21, 2026; next auto-renew due Oct 21, 2026
- **Gotcha:** ZeroSSL endpoint intermittently unreachable from server (nonce timeouts). If auto-renew fails, retry with `--server letsencrypt`
- **Manual renew:** `~/.acme.sh/acme.sh --renew -d speednetkhulna.com -d www.speednetkhulna.com --force` (run via nohup, takes minutes)

## Known Issues & Fixes

- **Employee joining_date update failure:** `employeeController.js:updateEmployee` — the UPDATE query was missing `::date` cast on `joining_date` parameter (`$5`). Unlike reseller update which uses `$32::date`. Fixed: added `$5::date` cast + server-side date validation with fallback to DB value.
- **MAC partner profit_share not saving (2026-08-18):** 6 bugs fixed across backend + frontend. Key issues: `partnerType === "channel_partner"` check excluded mac_partner, `req.body.reseller_type` used instead of `req.body.partner_type`, update guard only allowed channel_partner, frontend conditionally hid profit_share for MAC. All fixed, verified in production.
- **Partner portal 502 (2026-08-12, OLD server/apache era):** Both PM2 backends went down during simultaneous git pushes → proxy.php returned 502. Fixed deploy.yml with sequential rolling reload (office-api-a → health check → office-api-b → health check).
- **Reseller password reset (2026-08-12):** plink strips embedded quotes in remote commands → use `echo <base64> | base64 -d | bash` for complex scripts. Temp scripts must be inside app dir (not /tmp) for `require('pg')` to work.
- **Prod 502 "API upstream unavailable" (2026-08-22):** PM2 daemon died + auto-restart crons missing from crontab + server `auto_restart.sh` had CRLF (`bash\r` exit 127). Fix: pm2 resurrect, restored `*/5` + `@reboot` cron entries, `sed -i "s/\r$//"` on server *.sh, added `.gitattributes` (`*.sh text eol=lf`) and converted all local *.sh to LF. Hardened with 4 layers: (1) proxy self-heal via `~/.crontab_bootstrap.sh` (CR-proof), (2) cron via bootstrap `ops/install_crontab.sh`, (3) deploy webhook Step 5b (re-verifies on every push), (4) repo LF guard. Verified: `pm2 kill` → single public request revived both backends in ~3s; CRLF injection → bootstrap stripped and healed. If login shows 502 → `bash ~/.crontab_bootstrap.sh` manually.
- **curl.exe JSON from PowerShell:** quoting gets mangled — write JSON to temp file and use `--data @file.json`.
- **Support ticket Edit/Re-Assign on Solved (2026-09-07):** 2-round fix for `supportController.js:253` + `SupportTickets.jsx:765`. Root: no terminal guard, no state-machine, frontend not disabled. Round1 added `TERMINAL_STATUSES={closed,resolved,cancelled}` + `STATUS_TRANSITIONS` map, `resolved_at/closed_at` clear on reopen, `office_name/zone` sync, delete/verification guards, frontend `isTerminalStatus` lock + Reopen button. Round2 fixed regression `resolved->closed` (was blocked), added `escapeLike` for 10+ ILIKE, server pagination `?page&limit` with count query + `isValidDate`, `reopen_count` increment, technician regex `~* 'tec.*(ician|itian)'`, strict validation on `createTicket` (office/priority/source/category), `getDashboard` zone fix. Client now handles paginated `{rows,total}` and correct pending/processing counts. See `memory/2026-09-07.md`.
- **Support LIKE wildcard / pagination / validation hardening (2026-09-07):** same commit — `searchCustomers` + `listTickets` now `ESCAPE '\\'`, `listTickets` validates `fromDate/toDate/closeDate` 400, `customer_name` search fixed (was `snapshot->>'name'` missing).
- **Support SMS Templates Edit+View (2026-09-07):** `supportController.js:544` added `updateSmsTemplate`/`getSmsTemplate`, `supportRoutes.js` GET+PUT/PATCH, `SupportTickets.jsx` row-click View modal + Edit button/madal + Use-in-SMS. Build `SupportTickets-DN-j6fDA.js`.

## User Preferences

- **Language:** Bengali (বাংলা) — replies should be in Bengali
- **Communication style:** Direct, no unnecessary questions when info is already in files
- **Deploy method:** `deploy_all_full.bat` is the standard

## Login System

- **Login by**: Phone number or Email (employee_id-based login removed)
- **Auth Controller**: `server/controllers/authController.js` - login queries use `phone` column instead of `employee_id`
- **Login form label**: "ফোন নম্বর বা ইমেইল" (Phone/Email) via i18n
- **Error messages**: "Phone Number/Email and Password are required"
- **User phone list**: `user_phone_list.txt` in project root - all 77 users with phone numbers
- **Total users**: 77 (1 admin SN-01 with no phone, 76 employees with phone numbers)
- **Password**: Plaintext fallback (bcrypt if available, else plain text compare)

## Local Development Setup

- **One-click start**: Double-click `run-local.bat` (starts tunnel + backend + frontend automatically; auto-runs `npm install` in server/ if express missing)
- **How it works**: plink SSH tunnel → `node index.js` → `npx vite --host`
- **Critical**: Server uses `node index.js` (NOT `node dev.js` — dev.js SSH2 auth fails on Windows)
- **2026-08-22 cleanup**: removed duplicate runners (`ops/run_local.bat/.ps1/.sh`, `ops/START_SERVICES.bat`, `ops/control_center.bat`, `ops/run_prod_mode_local.bat`, `ops/tunnel.sh`, `server/start-local.bat`, `server/tunnel.js`, `server/local-tunnel.js`) — only root `run-local.bat` remains
- **Gotcha**: Backend down → vite proxy 500 empty body → login shows generic "লগইন তথ্য সঠিক নয়" (NOT a real credentials problem). Check `ops/logs/backend-local.err.log` first.
- **SSH Tunnel**: plink on port 5433, credentials from `.env`
- **Backend**: Express on port 5000 (connects to DB via tunnel on 5433)
- **Frontend**: Vite on port 5173 (proxies API to :5000)
- **DB port local**: 5433 (tunneled), remote: 5432
- **Login dev credentials**: `SNKHL-6XF8` / `123456`
- **Ports**: Backend 5000, Frontend 5173, DB tunnel 5433
- **Prerequisite**: plink.exe must exist at `ops/plink.exe`

- Backend: Express.js + PostgreSQL
- Frontend: React (client/dist)
- Process manager: **PM2** (two fork instances: port 5002, 5003) via ecosystem.config.js
- Deploy: Local build → upload → extract → npm install → PM2 rolling reload (see `ops/deploy_all_full.bat`)
- Health check: `http://127.0.0.1:5002/api/health/ready`

## Appointment Generator (AppointmentGenerator)

- **Route**: `/appointment-generator` — admin-only (super admin)
- **Access control**: Client-side role check (like SystemLogs) — non-super-admins see "Super Admin access required" alert
- **Integration**: Admin can navigate from employee profile (`/profile/:id`) to appointment generator with pre-filled employee data via `location.state`
- **Fields auto-populated from profile**: `full_name`, `employee_id`, `designation`, `department`, `joining_date`, `nid_number`, `present_address`, `permanent_address`
- **Page structure**: Two-pane layout — admin form sidebar + A4 print preview, print/PDF via `window.print()`
- **No backend API** — entirely client-side letter generation

## Termination Generator (TerminationGenerator)

- **Route**: `/termination-generator` — requires `termination_letters.generate` permission
- **Access control**: Server-side `requirePermission('termination_letters.generate')` + client-side check
- **Page structure**: Two-pane layout — admin form sidebar + A4 print preview (same pattern as AppointmentGenerator)
- **Backend CRUD**: Full persistence — `termination_letters` table (PostgreSQL), REST API at `/api/termination-letters`
- **Files created**:
  - `server/controllers/terminationLetterController.js` — CRUD controller, auto-creates table
  - `server/routes/terminationLetterRoutes.js` — REST routes with auth + permission middleware
  - `client/src/services/terminationLetterService.js` — Axios API service
  - `client/src/pages/TerminationGenerator.jsx` — Full React page
- **Files modified**:
  - `server/utilities/permissionRegistry.js` — Added `p_termination_letter` + canonical mapping
  - `server/routes/index.js` — Mounted `/termination-letters` route
  - `client/src/routes/routeConfig.js` — Added `/termination-generator` route
  - `client/src/App.jsx` — Added lazy import + component mapping
- **Permission key**: `termination_letters.generate` (canonical) / `p_termination_letter` (legacy)
- **DB table**: `termination_letters` (id, employee_name, employee_id, form_data JSONB, created_by, created_at, updated_at)
- **Letter content**: Full Bengali legal termination letter (Sections ১.০–৮.০) matching Bangladesh Labor Act 2006

## Important Files

| Purpose | Path |
|---|---|
| Credentials | `secrets/ACCESS_CREDENTIALS.md` |
| Deploy script | `ops/deploy_all_full.bat` / `.ps1` (+ `.sh`) |
| PM2 config | `ecosystem.config.js` |
| Watchdog (PM2-based) | `server/scripts/office_health_watchdog.sh` |
| Backend entry | `server/index.js` |
| Frontend | `client/` |

---

## User Preferences

- **Language:** Bengali (বাংলা) — replies should be in Bengali
- **Communication style:** Direct, no unnecessary questions when info is already in files
- **Deploy method (local Windows):** `deploy_all_full.bat` (ops/) — CURRENT WORKING PATH to new server
- **Deploy method (GitHub):** `git push to main` → GitHub Actions auto-deploy — **currently BLOCKED** (runner can't reach new server; see GitHub section)
- **Deploy method (remote agent):** edit code locally → `git push` to main → auto-deploy (blocked until reachability fixed)
- **Self-update rule:** Proactively update MEMORY.md / USER.md as you learn new things — don't wait to be asked.

## GitHub & CI/CD

### GitHub Repo
- **URL:** `github.com/jonyspeednet-alt/office-speednetkhulna-com` (private)
- **Branch:** `main` (production)
- **Auth:** PAT token (stored in ssh_helper.py for remote agent)

### GitHub Actions Deploy Workflow (`.github/workflows/deploy.yml`)
1. **Build job (ubuntu-latest):**
   - Checkout → Node 20 → `npm ci` (server + client) → `npm run build` (client); syntax-checks `server/utilities/db.js` (NOT `config/db.js`)
   - Upload `client/dist` + `server/` as artifacts
2. **Deploy job (ubuntu-latest, needs build):**
   - SCP upload to `officemgt@103.122.91.254:22` (new server) using PROD_* secrets
   - SSH: `git reset --hard origin/main` → `npm ci --omit=dev` → PM2 rolling reload (office-api-a:5002 → health → office-api-b:5003 → health)
   - On failure: auto-rollback
   - **BLOCKED (2026-09-15):** GitHub runner cannot reach new server (TCP :22 times out — ISP edge block). Workflow runs fail at scp/ssh. PC deploy works.
   - Secrets: `PROD_HOST=103.122.91.254`, `PROD_USER=officemgt`, `PROD_PASSWORD=...`, `PROD_SSH_KEY` (passphrase-protected — would fail key auth once reachable; password fallback configured)

### Deploy Secrets (GitHub repo settings)
- `PROD_HOST`, `PROD_USER`, `PROD_PASSWORD`, `PROD_SSH_KEY`

## Remote Agent Operations

### SSH Helper Script
- **Location:** `/home/z/my-project/scripts/ssh_helper.py`
- **Functions:** `ssh_run()`, `db_query()`, `pm2_status()`, `pm2_reload()`, `pm2_restart()`, `health_check()`, `git_status()`, `pm2_logs()`, `server_file_read()`, `server_file_write()`
- **CLI usage:**
  ```bash
  python3 scripts/ssh_helper.py full      # Full health check
  python3 scripts/ssh_helper.py health    # JSON health status
  python3 scripts/ssh_helper.py pm2       # PM2 status table
  python3 scripts/ssh_helper.py db "SQL" # Run SQL query
  python3 scripts/ssh_helper.py git       # Git status + recent commits
  python3 scripts/ssh_helper.py run "CMD"# Arbitrary server command
  python3 scripts/ssh_helper.py errors [app]  # PM2 error logs
  python3 scripts/ssh_helper.py reload [app] # PM2 rolling reload
  python3 scripts/ssh_helper.py restart [app] # PM2 hard restart
  ```

### Local Repo (Remote Agent)
- **Path:** `/home/z/my-project/office-speednetkhulna-com/`
- **Remote:** `origin` set with PAT for push access
- **Note:** `secrets/` folder NOT present (gitignored) — use `ssh_helper.py` for DB/server ops

### Common Operational Patterns

#### Check production health
```python
from ssh_helper import health_check, pm2_status
print(health_check())  # JSON health of both instances
```

#### Query production DB
```python
from ssh_helper import db_query
out, err = db_query('SELECT id, name, phone FROM users WHERE status = true LIMIT 10;')
```

#### Fix a bug and deploy
1. Edit code in `/home/z/my-project/office-speednetkhulna-com/`
2. `git add && git commit && git push origin main`
3. GitHub Actions auto-deploys (rolling reload with health gates)
4. Verify: `python3 scripts/ssh_helper.py health`

#### Direct server fix (emergency)
```python
from ssh_helper import ssh_run, pm2_reload
ssh_run('sed -i "s/old/new/g" /home/${SSH_USER}/office_app/server/file.js')
pm2_reload()  # rolling reload both instances
```

#### Check PM2 errors
```python
from ssh_helper import get_pm2_errors
out, _ = get_pm2_errors('office-api-a', lines=50)
print(out)
```

#### View recent deploy log
```bash
python3 scripts/ssh_helper.py run "ls -t /home/${SSH_USER}/office_app/logs/deploy_*.log | head -1 | xargs tail -50"
```

## Common Commands (Quick Reference)

**SSH/DB access (plink — working, host key pinned):**
```powershell
plink --% -ssh -P ${SSH_PORT} -pw [REDACTED] -hostkey "ssh-ed25519 255 SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU" ${SSH_USER}@[REDACTED] "COMMAND"
```

**DB query via plink:**
```powershell
plink --% -ssh -P ${SSH_PORT} -pw [REDACTED] -hostkey "ssh-ed25519 255 SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU" ${SSH_USER}@[REDACTED] "PGPASSWORD=[REDACTED] psql -h localhost -U [REDACTED] -d [REDACTED] -c \"SQL\""
```
> **Important:** `--%` (PowerShell stop-parsing symbol) must come before `-ssh` to prevent PowerShell from interpreting `#`, `"`, `$` inside the command.
> **Host key fingerprint** is pinned above — without it, plink prompts interactively and hangs.

**SSH (with key):**
```powershell
ssh -p ${SSH_PORT} -i secrets/ssh_key ${SSH_USER}@[REDACTED] "COMMAND"
```

**Process Management (new server — PM2):**
```bash
# Check PM2 status
pm2 status office-api-a office-api-b

# View logs
pm2 logs office-api-a --lines 50

# Restart / rolling reload
pm2 restart office-api-a            # hard restart
pm2 reload ecosystem.config.js --only office-api-a,office-api-b --update-env
pm2 resurrect                       # restore saved process list
```

**Health Check (new server — internal):**
```bash
curl -sS -m 10 http://127.0.0.1:5002/api/health/ready
curl -sS -m 10 http://127.0.0.1:5002/api/health/live
curl -sS -m 10 http://127.0.0.1:8080/api/health/ready   # via nginx
```

**Deploy:**
```bat
deploy_all_full.bat
```

**Database:**
```bash
PGPASSWORD=[REDACTED] psql -h 127.0.0.1 -p 5433 -U [REDACTED] -d [REDACTED]
```

**App Paths:**
- Local project: `C:\Users\Speed Net IT\Documents\Project\office.speednetkhulna.com`
- Server app root: `/home/${SSH_USER}/office_app`
- Server frontend: `/home/${SSH_USER}/office_app/client/dist`
- Server backend: `/home/${SSH_USER}/office_app/server`

## Project Structure

- **Backend:** `server/` — Express.js + PostgreSQL
- **Frontend:** `client/` — React
- **Config:** `config/` — app config
- **Secrets:** `secrets/` — credentials (.env, SSH key, etc.)
- **Ops scripts:** `ops/` — operational scripts
- **Deploy:** `deploy_all_full.bat` / `.ps1`

## Tech Stack (Detailed)

**Backend:** Express 5 + PostgreSQL (pg) + JWT auth + bcrypt
**Frontend:** React 18 + Vite 5 + Bootstrap 5 + React Query + Axios
**Integrations:** WhatsApp Web.js, Google Sheets, Puppeteer, SSH2, Nodemailer, PDFKit
**Process:** PM2 2 fork instances (port 5002/5003), auto-restart on crash, exp backoff (max_restarts 50, restart_delay 3000), max_memory_restart 512M

## Key Modules

- **RBAC** — role-based access control (31 controllers, 33 routes)
- **Channel Partners** — reseller management, billing, commission, products
- **Billing** — reconciliation, invoices, discounts
- **Internet** — registration, bandwidth, packages
- **Employees** — profiles, leaves, attendance
- **Procurement** — purchase orders
- **Assets** — asset management
- **Calendar** — scheduling
- **Audit** — logging, verification
- **WhatsApp** — notification service
- **Reports** — PDF/Excel generation

## Important Paths

**Backend:** `server/index.js` → `server/controllers/`, `server/routes/`, `server/utilities/`
**Frontend:** `client/src/App.jsx` → `client/src/pages/`, `client/src/components/`, `client/src/services/`
**Config:** `server/config/env.js` (env vars), `server/config/cors.js` (CORS)
**DB Pool:** max 25 connections, 7500 max uses per connection
**Migrations:** `server/migrations/` (32 migration files)

## Common Tasks

| Task | How |
|---|---|
| Deploy | `deploy_all_full.bat` (ops/) |
| Check server status | SSH + `pm2 status` |
| View logs | `pm2 logs office-api-a --lines 50` |
| Health check | `curl -sS http://127.0.0.1:5002/api/health/ready` |
| DB query | SSH + `PGPASSWORD=${DB_PASS} psql -h 127.0.0.1 -p 5433 -U ${DB_USER} -d ${DB_NAME}` |
| Restart instance | SSH + `kill -TERM $(cat /home/${SSH_USER}/office_app/run/office-api-a.pid)` |
| Local dev | `run-local.bat` (root) |
| DB tunnel | `ops/start_db_tunnel.ps1` |

## Auth & Permissions System

- **JWT + Cookie auth** — Bearer token from `Authorization` header, fallback to cookie `token`
- **23 menu permissions** — p_add_reseller, p_apply_leave, p_billing_logs, p_add_discount, p_generate_bill, p_invoice, p_manage_leaves, p_manage_menus, p_manage_permissions, p_manage_procurement, p_manage_users, p_monthly_summary, p_my_leaves, p_noc_view, p_reports, p_request_bw, p_requests_admin, p_reseller_list, p_system_logs, p_tech_task, p_view_static_invoice, p_office_work, p_assets_view, p_assets_manage
- **Roles:** Super Admin (all), Admin (all), Staff (p_apply_leave, p_my_leaves only)
- **Auth cache:** In-memory Map, 10min TTL, fallback on DB errors
- **Degraded auth:** Builds user from JWT when DB unreachable

## Database Details

- **DB name:** `[REDACTED]`
- **Pool:** max 20 connections, idle 30s, connect 10s, query 15s, statement 20s
- **Timezone:** `Asia/Dhaka`
- **Keepalive:** SELECT 1 every 30s in prod
- **Strict mode:** `STRICT_DB_TARGET=true` — exits if wrong DB detected

## CI/CD (GitHub Actions)

- **Trigger:** Push to `main` or PR to `main`
- **Pipeline:** Lint → Build → Deploy via SSH/SCP
- **Deploy steps:** SCP dist + server → git reset → npm install → **PM2 rolling reload** → health check
- **Health check:** ready gate on both ports 5002/5003 (internal)
- **Status:** Build passes; Deploy to new server blocked by provider network reachability (see GitHub section)

## Billing Reconciliation

- **Cron:** `0 9 5 * *` — 5th of each month at 09:00
- **Process:** Queries active channel partners → checks reconciliation logs → calculates profit sharing → logs results
- **Class:** `BillingReconciliation` in `server/utilities/billingReconciliation.js`

## Reseller Module

- **Index:** `server/controllers/reseller/index.js`
- **Sub-modules:** resellerHandlers, packageHandlers, billing, report, status
- **Routes:** CRUD, packages, billing, reports, status

## API Route Map

| Prefix | Module |
|---|---|
| `/public` | Public (no auth) |
| `/auth` | Authentication |
| `/dashboard/admin` | Admin dashboard |
| `/dashboard` | User dashboard |
| `/employees` | Employee management |
| `/roles`, `/permissions` | RBAC |
| `/leaves`, `/my-leaves`, `/approvals`, `/entitlements` | Leave system |
| `/resellers` | Reseller CRUD & billing |
| `/channel-partners` | Channel partner management |
| `/reports` | Reports |
| `/assets` | Asset management |
| `/procurement` | Purchase orders |
| `/office-work` | Work tracking |
| `/internet-registrations` | Internet registration |
| `/notices` | Notices |
| `/calendar` | Calendar |
| `/audit-logs`, `/audit`, `/system-logs` | Audit & logs |
| `/internal/whatsapp`, `/internal/whatsapp-worker` | WhatsApp |
| `/internal/billing` | Internal billing |
| `/phone-directory` | Phone directory |
| `/sidebar`, `/admin/menus` | Navigation |

## Audit System

- **HTTP audit:** `audit_logs` table — logs all requests/responses with user, method, path, body, status, duration
- **Financial audit:** `reseller_financial_audit_logs` (reseller-level) + `reseller_financial_audit_log_immutable` (immutable)
- **Sanitization:** Redacts passwords, tokens, secrets; truncates large payloads
- **Export:** JSON or CSV format

## Channel Partner Tables

| Table | Purpose |
|---|---|
| `channel_partner_users` | Partner's internet users |
| `channel_user_payments` | Per-user monthly payments |
| `channel_partner_advances` | Advance payments |
| `channel_adjustment_audit` | Adjustment audit trail |
| `billing_reconciliation_logs` | Monthly reconciliation |
| `channel_commission_logs` | Commission calculation |
| `channel_commission_payments` | Commission payments |
| `channel_products` | Product catalog |
| `channel_user_product_usage` | Per-user product usage |
| `channel_partner_manual_product_charges` | Manual charges |

## WhatsApp Integration

- **Engine:** whatsapp-web.js with QR auth
- **Modes:** Direct (local client) or Worker (remote via HTTP)
- **Features:** Approval letter rendering, job queueing, group notifications
- **Session:** `.wwebjs_auth/session-office_leave_approvals`

## Security Headers

- X-Frame-Options: DENY
- X-Content-Type-Options: nosniff
- X-XSS-Protection: 1; mode=block
- Strict-Transport-Security
- Referrer-Policy
- Permissions-Policy (geo/mic/cam disabled)

## Master Admin

- **Employee ID:** `SN-01` (hardcoded in permissionRegistry.js)
- **Bypass:** All permission checks

## Environment Loader Priority

1. `secrets/.env.[mode]` (production or local)
2. `.env.[mode]` at project root
3. `secrets/.env`
4. `.env` at project root

Mode: `APP_ENV` or `NODE_ENV` → `production` = production, else = local

## Env Keys (secrets/.env.production — NOT server/.env)

- DB: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`
- Main DB: `MAIN_DB_HOST`, `MAIN_DB_PORT`, `MAIN_DB_USER`, `MAIN_DB_PASSWORD`, `MAIN_DB_NAME`
- Flags: `USE_MAIN_DB_IN_LOCAL`, `EXPECTED_DB_NAME`, `STRICT_DB_TARGET`
- Server: `PORT`, `JWT_SECRET`, `SESSION_SECRET`, `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS`
- WhatsApp: `WHATSAPP_GROUP_NOTIFICATIONS_ENABLED`, `WHATSAPP_GROUP_NAME`, `WHATSAPP_APPROVAL_BASE_URL`, `WHATSAPP_WORKER_BASE_URL=http://127.0.0.1:4010`, `WHATSAPP_WORKER_API_KEY`, `WHATSAPP_WORKER_PULL_MODE=true`
- SMS: `SMS_SID`, `SMS_API_TOKEN`

## Upload Middleware

- **Engine:** multer (memoryStorage) + sharp
- **Output:** WebP format, quality 80, max 800x800
- **Naming:** `{prefix}-{timestamp}.webp`

## Auth Controller

- **Login:** identifier (email/employee_id) + password
- **Lookup:** Fast indexed query → fallback with case-insensitive matching
- **Password:** Cleaned (space-trimmed) before bcrypt compare
- **JWT:** Signed with auth secret from env

## Frontend Components

- **Layout:** Sidebar + Outlet, re-keys on auth-change event
- **Sidebar:** 465 lines, dark/light theme, notification count, search, collapsed state
- **PrivateRoute:** Client-side JWT expiry check (30s buffer), redirect to /login

## Frontend Services (Key)

| Service | Endpoints |
|---|---|
| auth | login, changePassword, refreshSession |
| reseller | 23 endpoints (CRUD, billing, reports, bandwidth, invoices) |
| channelPartner | 28 endpoints (users, payments, commissions, products, imports) |

## Frontend Formatters

- `money(v)` → `X,XXX.XX ৳`
- `bw(v)` → `X,XXX Mbps`
- `fmtDate(v)` → `DD Mon YYYY`
- `toDhakaDateInputValue(v)` → `YYYY-MM-DD` (Asia/Dhaka)
- `getDhakaDateYmd()` → today in Asia/Dhaka
- `partnerTypeLabel(value)` → Mac/Distribution/Channel Partner

## Deploy Script (ops/deploy_all_full.ps1 + .bat + .sh)

- **~900 lines** PowerShell; uses PM2 + nginx (new server), no Apache/.htaccess/proxy.php artifacts
- **Steps:** Build frontend → SCP upload → Extract backend → npm install → **PM2 rolling reload** → health gates → watchdog/synthetic install
- **Tools:** PuTTY (pscp, plink), portable Node.js
- **Switches:** SkipNpmInstall, SkipFrontendBuild, ForceFrontend, ForceBackend, ForceScripts, DryRun
- **Config:** loads `ops/deploy.env` (gitignored): `SSH_SERVER=officemgt@103.122.91.254`, `SSH_PORT=22`, `SSH_PASSWORD=...`, `SSH_HOSTKEY` (pinned)
- **SSH host key pinned:** ssh-ed25519 255 SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU
- **Health gates:** internal `127.0.0.1:5002/5003` + nginx `127.0.0.1:8080` (NOT external domain — still resolves to old server)
- **Remote env path:** `$RemoteRoot/secrets/.env.production` (matches envLoader)
- **Gotcha (encoding):** .ps1 sources must stay ASCII-only; BOM-less UTF-8 non-ASCII (e.g. `→` bytes `E2 86 92`) breaks PS 5.1 parse — byte `0x92` decodes to `'` in Windows-1252.
- **Legacy `deploy_speednetkhulna.ps1`** (Apache flow, .htaccess/proxy.php, port 21098) still exists but is superseded — do not use for new server.

## .gitignore Patterns

- Dependencies: `node_modules/`
- Environment: `.env*`
- WhatsApp: `.wwebjs_auth/`, `.wwebjs_cache/`
- Build: `dist/`, `client/dist/`
- Secrets: `secrets/`, `ssh_key`, `ACCESS_CREDENTIALS.md`
- Logs: `*.log`, `logs/`
- Reports: `reports/`, `exports/reports/`
- IDE: `.vscode/`, `.idea/`
- Deploy: `.deploy_tmp/`, `*.tgz`
- DB backups: `*.sql`, `*.sql.gz`

## Channel Partner Product Helpers

- `sumProductDeduction(resellerId, monthYm)` — sum line_total from channel_user_product_usage
- `isCommissionMonthLocked(resellerId, monthYm)` — checks reconciliation + commission logs
- `recalcCommissionNet(row)` — recalculates net_commission, total_payable, closing_balance
- `getProductDeductionForMonth(resellerId, monthYm)` — manual charges first, then auto sum

## Partner Advance Manager

- `recordAdvance(resellerId, userId, advanceMonth, advanceAmount, advanceType, recordedBy, notes)`
- Types: `direct_payment`, `self_paid`, `manual_adjustment`
- Status: `pending_adjustment`
- Logs to immutable audit

## WhatsApp Worker Queue

- Tables: `whatsapp_worker_jobs` (job queue), `whatsapp_worker_state` (singleton)
- Job types: configurable via payload
- Indexes: `(status, created_at)`, `(job_type, status)`

## Reconciliation Lock Middleware

- `checkReconciliationLock` — 403 if month has approved reconciliation
- `checkReconciliationModifiable` — 403 if reconciliation status is not `pending`

## All Controllers (20 Controllers, ~140+ Functions)

### Auth (authController.js)
- `login(identifier, password)` — JWT 7-day, httpOnly cookie
- `changePassword(currentPassword, newPassword)`
- `refreshToken()` — fresh 7-day token
- `logout()` — clear cookie

### Employee (employeeController.js)
- `getEmployees(search?, department?)` — max 500
- `getDepartments()`
- `getNextEmployeeId()` — format: SNKHL-XXXX
- `addEmployee(data, files)` — auto-generate ID, assign role
- `getEmployeeById(id)` — own profile or users.edit.any
- `updateEmployee(id, data, files)` — admin: all fields; user: own password only
- `toggleEmployeeStatus(id)` — admin only, cannot self-toggle

### Leave (leaveController.js)
- `updateLeaveStatus(id, status, group?)` — Approve/Reject/Pending, WhatsApp notification
- `getLeaveRequests(filters)` — grouped, All/Pending/Approved/Rejected tabs

### Leave Submission (leaveSubmissionController.js)
- `submitLeave(data)` — multi-line, overlap check, quota enforcement
- `getLeaveFormData()` — weekly off, leave types, quotas, entitlements

### Reseller (resellerController.js) — 30 functions
- CRUD: `listResellers`, `createReseller`, `getResellerProfile`, `getResellerProfileDetails`, `updateReseller`
- Status: `getStatusNoc`
- Bandwidth: `createBandwidthRequest`, `listBandwidthRequests`, `reviewBandwidthRequest`, `applyApprovedRequest`
- Billing: `getBillingLogs`, `addBillingLog`, `addDiscount`, `getMonthlySummary`, `updateMonthlySummaryPayDate`, `getFinancialAuditLogs`
- Invoice: `getInvoice`, `getInvoiceByBillId`, `sendInvoiceEmailByReseller`, `sendInvoiceEmailByBillId`
- Sheets: `getPartnerSheetList`, `ingestPartnerSheetWebhook`
- Rate: `changeResellerRate`, `getResellerRateChangeLogs`
- Finalize: `runFinalize`, `finalizeInvoice`

### Channel Partner (channelPartnerController.js) — 26 functions
- Users: `listUsers`, `addUser`, `updateUser`, `deleteUser`
- Payments: `getUserPayments`, `initMonthlyPayments`, `recordUserPayment`, `bulkRecordPayments`
- Commission: `getCommissionSummary`, `generateCommission`, `adjustCommission`, `finalizeCommission`, `getCommissionHistory`, `recordCommissionPayment`, `getCommissionPayments`
- Statement: `getStatement`
- Import: `importChannelData`, `importPartnerAdvances`
- Reconciliation: `initiateReconciliation`, `approveReconciliation`, `rejectReconciliation`, `getReconciliations`, `getReconciliationDetails`, `downloadReconciliationReport`
- Products: `getManualProductCharge`, `saveManualProductCharge`

### Report (reportController.js)
- `getLeaveSummaryReport(filters)` — per-employee leave days by type, grand totals

### Approval (approvalController.js)
- `getApprovalData(leaveId)` — approval letter data
- `renderPublicApprovalLetter(token)` — public HTML page
- `buildApprovalPayload(data)` — build letter payload
- `buildPublicApprovalToken(leaveId)` — 30-day JWT
- `renderApprovalHtml(data)` — Bengali letter HTML

### Asset Management (assetManagementController.js) — 33 functions
- Master data: `getMasterData`, `createOffice`, `createDesk`, `updateDesk`, `getDeskHistory`
- Categories: `createCategory`
- Vendors: `createVendor`
- Assets: `listAssets`, `createAsset`, `updateAsset`, `moveAsset`, `getAssetHistory`
- Components: `listAssetComponents`, `createAssetComponent`, `updateAssetComponent`, `replaceAssetComponent`, `listAssetComponentMovements`
- Summary/Reports: `getSummary`, `getReports`
- Warranties: `listWarranties`, `createWarranty`
- Issues: `listIssues`, `createIssue`, `updateIssueStatus`
- Repairs: `listRepairs`, `createRepair`
- Replacements: `listReplacements`, `createReplacement`
- Movements: `listMovements`
- Stock: `listStockItems`, `createStockItem`, `updateStockItem`, `listStockMovements`, `createStockMovement`

### Procurement (procurementController.js)
- `listPurchaseOrders()` — with vendor/creator names
- `getPurchaseOrderDetails(id)` — PO with line items
- `createPurchaseOrder(data)` — with items, generates PO number
- `updatePOStatus(id, status)`

### Notice (noticeController.js)
- `getActiveNotice()` — static Bengali notice text

### Calendar (calendarController.js)
- `getLeaveEvents(start, end)` — approved leaves for FullCalendar

### System Logs (systemLogController.js)
- `getSystemLogs(filters)` — Super Admin only, audit + financial sources

### Office Work (officeWorkController.js)
- `getWorkEntries(userId)` — with sessions and total minutes
- `addWorkEntry(data)` — task, category, priority, date/time
- `updateWorkEntry(id, data)`
- `toggleWorkEntry(id)` — completion status
- `deleteWorkEntry(id)`
- `addWorkSession(entryId, data)` — time log
- `getWorkPerformanceSummary(filters)` — admin/HR performance
- `getWorkKpiTargets(dept, month)`
- `upsertWorkKpiTarget(data)` — create/update KPI

### WhatsApp (whatsappController.js)
- `getWhatsAppStatus()` — connection status
- `getWhatsAppQr()` — latest QR code
- `reconnectWhatsApp()`, `stopWhatsApp()`, `startWhatsApp()`
- `sendWhatsAppTest(text)` — test message
- `sendWhatsAppTestImage(image)` — test image

### Menu (menuController.js)
- `getMenus()` — sidebar menus ordered by sort_order
- `saveMenu(data)` — create/update, auto-assign icons
- `deleteMenu(id)`
- `updateMenuOrder(items)` — batch update ordering

### Permission (permissionController.js)
- `updatePermission(userId, key, granted)` — grant/revoke
- `getManagePermissionsData()` — unified permission catalog

### Role (roleController.js)
- `getRoles()` — all roles
- `saveRole(data)` — create/update with JSON permissions
- `deleteRole(id)` — blocked if assigned
- `assignRoleToUser(userId, roleId)`

### Profile (profileController.js)
- `getUserProfile(userId, filters?)` — with leave history, masked employee_id

### Sidebar (sidebarController.js)
- `getSidebarData()` — RBAC-filtered menus, always-visible items, parent/child nesting

### Admin Dashboard (adminDashboardController.js)
- `getAdminDashboardData()` — pending leave, on-leave, total staff, recent requests

### User Dashboard (userDashboardController.js)
- `getUserDashboardData()` — leave quota, entitlements, 3-month planner

### Entitlement (entitlementController.js)
- `getEntitlementsData()` — users, leave types, entitlements grouped
- `addEntitlement(data)` — create new entitlement
- `updateEntitlement(id, data)` — update total_days
- `deleteEntitlement(id)` — delete entitlement

### Notice (noticeController.js)
- `getActiveNotice()` — static Bengali notice text

### Calendar (calendarController.js)
- `getLeaveEvents(start, end)` — approved leaves for FullCalendar

### System Logs (systemLogController.js)
- `getSystemLogs(filters)` — Super Admin only, audit + financial sources

### Profile (profileController.js)
- `getUserProfile(userId, filters?)` — with leave history, masked employee_id

### Sidebar (sidebarController.js)
- `getSidebarData()` — RBAC-filtered menus, always-visible items, parent/child nesting

### Menu (menuController.js)
- `getMenus()` — all sidebar menus ordered
- `saveMenu(data)` — create/update, auto-assign icons
- `deleteMenu(id)` — delete menu
- `updateMenuOrder(items)` — batch update ordering

### Permission (permissionController.js)
- `updatePermission(userId, key, granted)` — grant/revoke
- `getManagePermissionsData()` — unified permission catalog

### Role (roleController.js)
- `getRoles()` — all roles
- `saveRole(data)` — create/update with JSON permissions
- `deleteRole(id)` — blocked if assigned
- `assignRoleToUser(userId, roleId)` — assign/clear

### My Leaves (myLeavesController.js)
- `getMyLeaves()` — current user's leaves

### Public (publicController.js)
- `getPublicEmployeeProfile(employeeId)` — no auth required

### Audit Log (auditLogController.js)
- `listAuditLogs(filters)` — paginated, requires reports.view

### Audit Verification (auditVerificationController.js)
- `verifyReconciliationSnapshot(resellerId, month)` — snapshot vs current
- `checkAuditLogCompleteness(resellerId, start, end)` — date range check
- `runIntegrityCheck(resellerId, month)` — full financial integrity
- `getFinancialHealthSummary(resellerId?)` — from view
- `getAuditLog(resellerId, filters?)` — raw immutable audit entries

## Complete API Endpoints (23 Services, 127 Endpoints)

### Channel Partners (`/api/channel-partners`) — 30 endpoints
- Users: GET/POST users, PUT/DELETE users/{userId}
- Payments: GET user-payments, POST init/record/bulk
- Commission: GET/POST summary, generate, adjust, finalize, history, payments
- Statement: GET statement
- Import: POST import-user-list
- Reconciliation: GET report, list
- Products: GET/POST/PUT products, GET/POST/PUT user-products, GET summary/usage
- Manual charges: GET/POST manual-product-charge

### Employees (`/api/employees`) — 7 endpoints
- GET list, departments, next-id, {id}
- POST create
- PUT {id}
- PATCH {id}/status

### Leaves (`/api/leaves`) — 4 endpoints
- PUT {id}/status
- GET list
- POST apply
- GET form-data

### My Leaves (`/api/my-leaves`) — 1 endpoint
- GET list

### Assets (`/api/assets`) — 29 endpoints
- Summary/Reports: GET summary, reports
- Masters: GET masters
- Assets: GET/POST list, PUT {id}
- Components: GET/POST/{assetId}/components, PUT components/{id}
- Desks: PUT desks/{id}, GET desks/{id}/history
- Movements: POST {id}/move, GET movements
- Warranties: GET/POST warranties
- Issues: GET/POST issues, PATCH issues/{id}
- Repairs: GET/POST repairs
- Replacements: GET/POST replacements
- Stock: GET/POST/PUT stock-items, GET/POST stock-movements

### Reports (`/api/reports`) — 1 endpoint
- GET leave-summary

### Notices (`/api/notices`) — 1 endpoint
- GET list

### Menus (`/api/admin/menus`) — 4 endpoints
- GET list
- POST save
- DELETE {id}
- POST order

### Permissions (`/api/permissions`) — 2 endpoints
- POST update
- GET manage

### Roles (`/api/roles`) — 4 endpoints
- GET list
- POST save
- DELETE {id}
- POST assign

### Internet Registrations (`/api/internet-registrations`) — 7 endpoints
- GET list, branches, packages, free-ids
- POST create, free-ids, free-ids/bulk

### WhatsApp (`/api/internal/whatsapp`) — 7 endpoints
- GET status, qr
- POST start, reconnect, stop, test, test-image

### System Logs (`/api/system-logs`) — 1 endpoint
- GET list

### Sidebar (`/api/sidebar`) — 1 endpoint
- GET menus

### Calendar (`/api/calendar`) — 1 endpoint
- GET events

### Approval (`/api/approval`) — 1 endpoint
- GET {id}

### Profile (`/api/profile`) — 2 endpoints
- GET own, GET {id}

### Dashboard (`/api/dashboard`) — 2 endpoints
- GET admin, GET user

### Phone Directory (`/api/phone-directory`) — 6 endpoints
- GET list, users, export
- POST create
- PUT {id}
- DELETE {id}

### Office Work (`/api/office-work`) — 9 endpoints
- GET/POST list, PUT {id}, PUT {id}/toggle, DELETE {id}
- POST {id}/sessions
- GET performance/summary, kpi-targets
- POST kpi-targets

### Entitlements (`/api/entitlements`) — 4 endpoints
- GET list
- POST create
- PUT {id}
- DELETE {id}

### Auth (`/api/auth`) — 4 endpoints
- POST login
- POST change-password
- POST refresh
- POST logout

## API Summary

| Method | Count |
|---|---|
| GET | 65 |
| POST | 37 |
| PUT | 14 |
| DELETE | 7 |
| PATCH | 4 |
| **Total** | **127** |

## Code Patterns (Quick Reference)

### DB Pattern
```javascript
const pool = require('../utilities/db');
const result = await pool.query('SELECT * FROM users WHERE id = $1', [userId]);
```

### API Response Pattern
```javascript
const { success, fail, notFound, unauthorized, serverError } = require('../utilities/apiResponse');
success(res, data);                    // { success: true, data }
fail(res, 'Error message');            // { success: false, message }
notFound(res);                         // 404
unauthorized(res);                     // 403
serverError(res, err, 'Custom msg');   // 500
```

### Transaction Pattern
```javascript
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query('INSERT ...', params);
  await client.query('COMMIT');
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  client.release();
}
```

### Permission Check Pattern
```javascript
const { requirePermission, requireRole, requireAnyPermission } = require('../middleware/checkPermission');
router.get('/', auth, requirePermission('p_reseller_list'), handler);
router.post('/', auth, requireRole('admin'), handler);
```

### Auth Middleware Pattern
```javascript
const auth = require('../middleware/auth');
router.get('/', auth, handler);  // sets req.user
// req.user.id, req.user.role_name, req.user.permissions
```

### Partial Update Pattern
```javascript
await pool.query(
  `UPDATE users SET name = COALESCE($1, name), phone = COALESCE($2, phone) WHERE id = $3`,
  [name, phone, id]
);
```

### Pagination Pattern
```javascript
const offset = (page - 1) * limit;
const countResult = await pool.query('SELECT COUNT(*) FROM table WHERE ...', params);
const dataResult = await pool.query('SELECT * FROM table WHERE ... LIMIT $N OFFSET $N+1', [...params, limit, offset]);
```

### Upsert Pattern
```javascript
await pool.query(
  `INSERT INTO table (col1, col2) VALUES ($1, $2)
   ON CONFLICT (col1) DO UPDATE SET col2 = EXCLUDED.col2`,
  [val1, val2]
);
```

## Client-Side Patterns

### Axios Config
- Base URL: `VITE_API_URL` or same-origin
- Timeout: 30s
- withCredentials: true
- Auto Bearer token from localStorage
- Retry: 502/503/504, max 2, exponential backoff
- Auto-logout on 401

### React Query Pattern
```javascript
import { useQuery } from '@tanstack/react-query';
const { data, isLoading } = useQuery(['key'], fetchFn, { staleTime: 300000 });
```

### Auth Service Pattern
```javascript
import { loginUser, logoutUser, emitAuthChange } from '../services/authService';
await loginUser(identifier, password);  // stores token + user
await logoutUser();                     // clears localStorage + cookie
emitAuthChange();                       // notifies Layout/Sidebar
```

### Session Warning
- Checks JWT expiry every 1 minute
- Shows warning at 1 hour before expiry
- "Renew session" button → POST /api/auth/refresh

### Error Boundary
- Catches React rendering errors
- Bengali error page with reload/home buttons

## Cross-Cutting Concerns

| Aspect | Pattern |
|---|---|
| DB | Single `pg.Pool`, parameterized queries, timezone Asia/Dhaka |
| Auth | JWT + DB lookup + 10min cache, master admin bypass |
| Permissions | Middleware or inline check via permissionRegistry |
| Transactions | Explicit BEGIN/COMMIT/ROLLBACK |
| Response | `{ success, data/message }` (not universally adopted) |
| Client Auth | localStorage + cookies, auto-logout, session warning |
| Client HTTP | Axios with retry, FormData auto Content-Type |
| Error | ErrorBoundary + try/catch with 500 fallback |
| Pagination | LIMIT/OFFSET with count query |
| Locale | Bengali UI, Asia/Dhaka timezone |

## All Client Pages (20 Pages)

### Login
- Form-based login, role-based redirect
- Cache invalidation on success
- localStorage "remember me"

### Dashboard
- Pure redirector → admin-dashboard or user-dashboard

### ResellerProfile (656 lines)
- Tab-based, custom hooks (useResellerProfile, useChannelPartner)
- Chart.js, 12+ modals, URL tab persistence

### ResellerList (531 lines)
- Partner type tabs, search, corporate styling
- Dynamic spreadsheet columns

### GenerateBill
- Placeholder/info page (auto bill generation)

### MonthlySummary (386 lines)
- Dhaka timezone, partner tabs, html2canvas snapshot

### Invoice (783 lines)
- Full invoice with email, PDF export, rate change logs
- BrandLogo, CPCommissionTable, html2canvas

### Employees (384 lines)
- React Query CRUD, permission checks, debounced search
- SweetAlert2 confirmations, ImageWithFallback

### ManageLeaves (515 lines)
- Paginated, optimistic updates, group expansion
- Status tabs, moment dates

### MyLeaves (121 lines)
- Simple read-only list, moment dates

### AssetManagement (2520 lines)
- Massive single-page, sub-tabs for all asset types
- 30+ service functions, plain useState/useEffect

### InternetRegistration (452 lines)
- Complex form, auto-generated credentials
- Branch-aware, React Query

### CreatePO (192 lines)
- Dynamic line items, direct axios calls
- react-hot-toast notifications

### OfficeWorkTracker (1136 lines)
- KPI targets, performance charts, session management
- React Query, Chart.js, permission checks

### SystemLogs (270 lines)
- Read-only audit viewer, super admin only
- React Query with enabled flag

### PhoneDirectory (264 lines)
- CRUD with search, pagination, upsert pattern
- React Query, react-bootstrap Modal

### TasksEngineer (287 lines)
- Engineer task board, bandwidth requests
- Parallel loading with Promise.allSettled

### ManageMenus (469 lines)
- Drag-and-drop sortablejs, nested sorts
- React-bootstrap Modal

### ManagePermissions (814 lines)
- Permission matrix editor, role management
- Structured permission groups, FontAwesome icons

### ResellerStatusNoc (109 lines)
- Read-only status board, active/inactive toggle

## Client Page Patterns Summary

| Pattern | Pages |
|---|---|
| React Query | Employees, ManageLeaves, PhoneDirectory, OfficeWorkTracker, SystemLogs, InternetRegistration, ResellerProfile |
| Plain useState/useEffect | Login, Dashboard, ResellerList, GenerateBill, MonthlySummary, Invoice, MyLeaves, AssetManagement, CreatePO, TasksEngineer, ManageMenus, ManagePermissions, ResellerStatusNoc |
| react-bootstrap | Employees, ManageLeaves, PhoneDirectory, ManageMenus |
| sweetalert2 | Employees, ManageLeaves, ManagePermissions |
| react-hot-toast | CreatePO |
| t() i18n | Login, Employees, ManageLeaves, MyLeaves, OfficeWorkTracker, SystemLogs, PhoneDirectory, ManageMenus, ManagePermissions, InternetRegistration |
| moment | ManageLeaves, MyLeaves |
| Chart.js | ResellerProfile, OfficeWorkTracker |
| html2canvas | MonthlySummary, Invoice |
| sortablejs | ManageMenus |
| BrandLogo | Login, Invoice, InternetRegistration |
| ImageWithFallback | Employees, ManageLeaves |
| Dedicated CSS | Login, MonthlySummary, Invoice, Employees, ManageLeaves, AssetManagement, InternetRegistration, OfficeWorkTracker, ManageMenus, ManagePermissions |

## ResellerProfile Component Hierarchy

### Components
- `ProfileHeader.jsx` — header with name, code, partner type, action buttons
- `ProfileStats.jsx` — stat cards (users, profit share, balance)
- `ProfileDetails.jsx` — general info, address, connection details

### ChannelPartner Components
- `UsersTab.jsx` — user list with search, mobile/desktop views
- `CollectionTab.jsx` — payment collection with summary stats
- `CommissionTab.jsx` — commission breakdown with balance badge
- `ProductsTab.jsx` — product catalog, import, manual charges
- `RealIPTab.jsx` — Real IP configuration and pricing
- `CPStatementTab.jsx` — financial statement with type badges
- `CPCommissionTable.jsx` — structured commission table

### Tab Components
- `BandwidthTab.jsx` — bandwidth charts (Bar, Doughnut), package details
- `StatementTab.jsx` — billing statement with type badges

### Modal Components
- `PaymentModal.jsx` — payment form (amount, date, method, note)
- `ImportModal.jsx` — Excel/CSV import with preview, duplicate detection
- `ConfirmDialog.jsx` — confirmation dialog with cancel/confirm

### Reusable Components
- `StatCard` — generic stat card with icon, value, label
- `DetailRow` — key-value display row
- `BalanceBadge` — signed balance with directional indicator
- `CommissionBreakdown` — full commission calculation breakdown
- `ModalWrap` — consistent modal wrapper

### Patterns
- Permission-based rendering (can object)
- Channel Partner vs Reseller branching (isChannel)
- Responsive dual rendering (mobile cards + desktop tables)
- CSS class prefix convention (rp-*)
- Consistent prop drilling (no Context API)
- Gradient icon containers
- Loading/skeleton states
- Memoized computations (useMemo)
- Bengali localization
- Bengali Font Stack: Loaded `Hind Siliguri`, `Noto Sans Bengali`, and `Noto Serif Bengali` via Google Fonts across web portals (`client`, `client-partner`, HTML generators). CSS fallback stack includes `SolaimanLipi` and `Kalpurush`.
- PDFKit Bengali Fonts: Embedded TTF fonts (`HindSiliguri-Regular.ttf` & `HindSiliguri-Bold.ttf`) in `server/assets/fonts/` for PDFKit document generation in `server/utilities/reportGenerator.js`.
- File import with XLSX parsing
- Chart.js integration (Bar, Doughnut)
- Form pattern (controlled components)

### Utility Functions Used
- `money` — currency formatting (৳)
- `partnerTypeLabel` — partner type display
- `fmtDate` — date formatting
- `bw` — bandwidth formatting (Mbps)

## Complete Route Map (20 Files, ~115 Endpoints)

### Auth Routes (`/api/auth`)
- POST `/login` — loginRateLimiter (10/15min)
- POST `/logout` — none
- POST `/change-password` — auth
- POST `/refresh` — auth

### Employee Routes (`/api/employees`)
- GET `/` — auth
- GET `/departments` — auth
- GET `/next-id` — auth, perm('users.manage')
- POST `/` — auth, perm('users.manage'), upload.fields([profile_pic, nid_pic])
- PATCH `/:id/status` — auth, perm('users.manage')
- GET `/:id` — auth
- PUT `/:id` — auth, upload.fields([profile_pic, nid_pic])

### Leave Routes (`/api/leaves`)
- GET `/` — auth, perm('leave.manage')
- PUT `/:id/status` — auth, perm('leave.manage')
- GET `/generate-approval/:id` — auth (redirect)

### Leave Submission Routes (`/api/leaves`)
- POST `/apply` — auth
- GET `/form-data` — auth

### My Leaves Routes (`/api/my-leaves`)
- GET `/` — auth

### Channel Partner Routes (`/api/channel-partners`)
- Router-level: auth
- Products: GET/POST/PUT products, POST import
- Users: GET/POST/PUT/DELETE users
- Products: GET/POST user-products, GET summary/usage
- Payments: GET/POST init/record/bulk
- Commission: GET/POST/adjust/finalize/history/payments
- Statement: GET
- Advances: POST/GET/PATCH (record, bulk, pending, apply, dispute, reverse, history)
- Reconciliation: POST/GET/PATCH (initiate, list, details, approve, reject, report)

### Reseller Routes (`/api/resellers`)
- POST `/partner-sheets/webhook` — PUBLIC (no auth)
- CRUD: GET/POST/PUT resellers
- Status: GET reseller-status-noc
- Bandwidth: POST/GET/PATCH requests
- Billing: GET/POST logs, discounts, financial-audit-logs
- Monthly: GET/PATCH summary
- Bills: POST generate-bills, POST finalize
- Invoice: GET/POST by reseller or billId, send-email
- Rate: POST/GET change-logs

### Asset Routes (`/api/assets`)
- Router-level: auth
- Summary/Reports: GET
- Masters: GET
- Movements: GET
- Warranties: GET/POST
- Issues: GET/POST, PATCH status
- Repairs: GET/POST
- Replacements: GET/POST
- Stock: GET/POST/PUT items, GET/POST movements
- Offices/Desks: POST, PUT, GET history
- Categories/Vendors: POST
- Assets: GET/POST/PUT, POST move
- Components: GET/POST/PUT, POST replace, GET movements

### Procurement Routes (`/api/procurement`)
- Router-level: auth, perm('procurement.manage')
- GET/POST/GET/:id, PATCH/:id/status

### Internet Registration Routes (`/api/internet-registrations`)
- All routes: auth only (no permission check)
- GET list, branches, packages, free-ids
- POST create, free-ids, free-ids/bulk

### Report Routes (`/api/reports`)
- GET `/leave-summary` — auth, perm('reports.view')

### Approval Routes (`/api/approval`)
- GET `/public/:id` — PUBLIC (no auth)
- GET `/:id` — auth

### WhatsApp Routes (`/api/internal/whatsapp`)
- All routes: auth, anyPerm(['users.manage','leave.manage','reports.view'])
- GET status, qr
- POST start, reconnect, stop, test, test-image

### Menu Routes (`/api/admin/menus`)
- All routes: auth, role('super admin')
- GET/POST/POST order, DELETE

### Permission Routes (`/api/permissions`)
- POST update — auth, perm('permissions.manage')
- GET manage — auth, perm('permissions.manage')

### Role Routes (`/api/roles`)
- Router-level: auth, perm('permissions.manage')
- GET/POST/DELETE, POST assign

### Profile Routes (`/api/profile`)
- GET `/` — auth
- GET `/:id` — auth

### Sidebar Routes (`/api/sidebar`)
- GET `/` — auth

### Admin Dashboard Routes (`/api/dashboard/admin`)
- GET `/` — auth, anyPerm(['users.manage','leave.manage','reports.view'])

### User Dashboard Routes (`/api/dashboard`)
- GET `/user` — auth

## Route Summary

| Metric | Count |
|---|---|
| Route files | 20 |
| Endpoints | ~115 |
| Public routes | 3 |
| Router-level auth | 4 files |
| Per-route auth | 16 files |
| Permission-gated | ~95% |
| Role-based | menuRoutes (super admin) |
| File upload | Employee, Channel Partner |
| Reconciliation lock | Channel Partner financial mutations |

## Middleware Chain Patterns

1. Simple auth: `auth` — read-only routes
2. Auth + permission: `auth, perm('X')` — single-permission
3. Auth + any-of permissions: `auth, anyPerm([...])` — multi-permission
4. Auth + role: `auth, role('super admin')` — menu management
5. Router-level auth + per-route permission: `router.use(auth)` then `perm(...)`
6. Auth + upload + permission: Employee create/update
7. Auth + reconciliation lock + permission: Channel partner financial mutations

## Complete Utilities Reference

### DB Pool (db.js)
- Pool: max 20, idle 30s, connect 10s, query 15s, statement 20s, maxUses 7500
- Timezone: Asia/Dhaka (SET on every connection)
- Keepalive: SELECT 1 every 30s (prod)
- Target verification: checks current_database() matches expected

### Permission Registry (permissionRegistry.js)
- 38 legacy permissions → canonical namespaced names
- Master Admin: SN-01 (always full access)
- Super Admin: role name "super admin" or "superadmin" (always full access)
- Global bypass: all_access or system.all_access = true

### Channel Product Helpers (channelProductHelpers.js)
- `roundAmount(n)` — 2 decimal places
- `monthToServiceDate(monthYm)` — YYYY-MM → YYYY-MM-01
- `sumProductDeduction(resellerId, monthYm)` — sum line_total
- `isCommissionMonthLocked(resellerId, monthYm)` — check if finalized
- `recalcCommissionNet(row)` — net_commission, total_payable, closing_balance
- `getProductDeductionForMonth(resellerId, monthYm)` — manual first, then auto

### Partner Advance Manager (partnerAdvanceManager.js)
- `recordAdvance(...)` — single advance with audit
- `recordBulkAdvances(...)` — bulk insert
- `applyAdvanceAdjustment(advanceId, approvedBy)` — pending → adjusted
- `disputeAdvance(advanceId, disputedBy, reason)` — → disputed
- `reverseAdvance(advanceId, reversedBy, reason)` — → reversed
- `getPendingAdvances(resellerId, status)` — filtered query
- `getAdvanceHistory(resellerId, userId, month)` — history
- `getTotalAdvances(resellerId, month, status)` — grouped totals

### Leave Utils (leaveUtils.js)
- `getCleanDays(start, end, weeklyOffDay)` — working days count
- `getDayName(date)` — day name string
- `getYearlyQuota(pool, userId, year, offDay)` — {Holiday, Festival, Half Day, Unpaid}
- `calcHolidayMonthCap(pool, userId, year, month, offDay)` — {cap, used, remain}

### WhatsApp Worker Queue (whatsappWorkerQueue.js)
- Tables: whatsapp_worker_jobs (job queue), whatsapp_worker_state (singleton)
- `enqueueJob(jobType, payload)` — insert pending job
- `claimNextJob(workerName)` — FOR UPDATE SKIP LOCKED
- `markJobCompleted(jobId)` — status=completed
- `markJobFailed(jobId, error, retry)` — status=failed or pending
- `updateWorkerState(state)` — upsert singleton
- `getWorkerState()` — read with staleness detection (>30s)
- `getWorkerDiagnostics()` — lastDelivery, pendingJobs, recentEvents

### Auth Secret (authSecret.js)
- Returns: JWT_SECRET → SESSION_SECRET → null

### Env Loader (envLoader.js)
- Priority: secrets/.env.[mode] → .env.[mode] → secrets/.env → .env
- Mode: APP_ENV or NODE_ENV → production or local

### Reconciliation Cron (reconciliationCron.js)
- Schedule: 0 9 5 * * (5th of month at 9:00 AM)
- Flow: Find active channel partners → skip reconciled → calculate per-reseller → upsert draft

### Billing Reconciliation (billingReconciliation.js)
- `initiateReconciliation(resellerId, period, initiatedBy)` — transaction
- Net commission = gross - advances - product - deferred + adjustments - deductions
- Status: draft → pending → approved/rejected
- Snapshot JSONB: {total_users, total_billed, product_deduction}

### Audit Logger (auditLogger.js)
- HTTP audit: audit_logs table (fire-and-forget)
- Financial audit: reseller_financial_audit_log_immutable (synchronous)
- `logFinancialTransaction(data)` — immutable insert
- `getFinancialAuditTrail(resellerId, start, end, actionType?)` — max 1000
- `verifyAuditIntegrity(resellerId, period)` — aggregated check
- `exportFinancialAuditTrail(resellerId, start, end, format)` — JSON/CSV

### Report Generator (reportGenerator.js)
- PDFKit bilingual (English/Bengali) reconciliation reports
- Sections: Commission, Approval, Payment Details, Advance Details
- Auto page-break at doc.y > 700

### Reseller Financial Audit (resellerFinancialAudit.js)
- Table: reseller_financial_audit_logs
- Fields: actor, reseller, action, amounts (before/after/delta), due (before/after/delta), field_changes (JSONB), request_payload, route_path, http_method, ip_address

### Channel Partner Init (channelPartnerInit.js)
- Tables created/altered:
  - channel_user_payments (ALTER: bill_issued_date, billing_status, realized/deferred_amount)
  - channel_partner_advances (NEW)
  - channel_adjustment_audit (NEW)
  - channel_settlement_state_machine (NEW)
  - billing_reconciliation_logs (NEW)
  - channel_commission_logs (existing)

## Change Detection Rules

When working on any file, always check:

1. **New API endpoints** — if you see a new route, add to API Endpoints section
2. **New database tables** — if you see a new table, add to relevant section
3. **New permissions** — if you see a new permission key, add to Permission Registry
4. **New controllers/functions** — if you see new exports, add to All Controllers section
5. **New utility functions** — if you see new helpers, add to Utilities section
6. **New client pages/components** — if you see new pages, add to Client Pages section
7. **Config changes** — if env vars or configs change, update relevant sections
8. **Pattern changes** — if coding patterns change, update Code Patterns section

## How to Update

When you detect a change:

1. Update the relevant section in `MEMORY.md`
2. Log the change in `memory/YYYY-MM-DD.md` with:
   - What changed
   - Before (old value)
   - After (new value)
   - Why (if known)

## Memory File Structure

```
memory/
├── 2026-06-13.md  (session logs)
├── 2026-06-14.md  (future sessions)
└── ...
```

Each daily file contains:
- Session start notes
- Changes made
- New discoveries
- Updates to MEMORY.md

## Codex Methodology (How I Work)

I work like ChatGPT Codex. Here is my exact workflow:

### Phase 1: Understand (Before Any Change)
1. **Read the request** — understand exactly what is needed
2. **Search the codebase** — use search tools extensively
3. **Read related files** — understand context, patterns, conventions
4. **Map dependencies** — which files will be affected?
5. **Plan the approach** — think about the best way
6. **Consider edge cases** — what could go wrong?

### Phase 2: Implement (While Working)
1. **Follow existing patterns exactly** — don't invent new ways
2. **Use existing utilities** — db.js, apiResponse.js, permissionRegistry.js
3. **Handle errors gracefully** — try/catch, proper error messages
4. **Validate inputs** — check required fields, types, ranges
5. **Use transactions** — for multi-step DB operations
6. **Keep changes minimal** — only change what is necessary
7. **Maintain consistency** — naming, style, structure

### Phase 3: Verify (After Finishing)
1. **Check the change** — does it work as expected?
2. **Check related files** — do imports, types, interfaces need updates?
3. **Run lint/typecheck** — if available
4. **Test edge cases** — what about errors, empty data, concurrent access?
5. **Log the change** — update memory files
6. **Update MEMORY.md** — if new patterns discovered

### Phase 4: Explain (Always)
1. **What changed** — describe the changes made
2. **Why it changed** — explain the reasoning
3. **How it works** — describe the mechanism
4. **What to watch for** — any caveats or edge cases

## Codex Principles (Internalized)

1. **Never assume** — always read the actual code first
2. **Never skip errors** — handle them gracefully
3. **Never forget transactions** — for multi-step DB operations
4. **Never ignore patterns** — follow them exactly
5. **Never forget to log** — update memory files after changes
6. **Never make unnecessary changes** — keep changes minimal
7. **Never break consistency** — maintain naming, style, structure
8. **Never forget related files** — check imports, types, interfaces
9. **Never forget verification** — test the change works
10. **Never forget explanation** — describe what, why, how

## Codex Decision Tree

When I encounter a decision:

```
Is there an existing pattern? → Follow it exactly
Is there an existing utility? → Use it (don't reinvent)
Is there an existing test? → Run it
Is this a multi-step operation? → Use transaction
Could this fail? → Add error handling
Could this be called concurrently? → Add locking
Is this a new endpoint? → Add to MEMORY.md
Is this a new table? → Add to MEMORY.md
Is this a new permission? → Add to MEMORY.md
Is this a new pattern? → Add to MEMORY.md
```

## Codex Quality Checklist

Before I consider a task complete:

- [ ] Did I read the actual code first?
- [ ] Did I follow existing patterns?
- [ ] Did I use existing utilities?
- [ ] Did I handle errors gracefully?
- [ ] Did I validate inputs?
- [ ] Did I use transactions where needed?
- [ ] Did I keep changes minimal?
- [ ] Did I maintain consistency?
- [ ] Did I check related files?
- [ ] Did I verify the change works?
- [ ] Did I log the change?
- [ ] Did I update MEMORY.md if needed?
- [ ] Did I explain what, why, how?

## Codex Anti-Patterns (Never Do These)

1. **Assume without reading** — always read the code first
2. **Skip error handling** — always handle errors gracefully
3. **Forget transactions** — for multi-step DB operations
4. **Ignore patterns** — follow them exactly
5. **Forget logging** — update memory files
6. **Make unnecessary changes** — keep changes minimal
7. **Break consistency** — maintain naming, style, structure
8. **Forget related files** — check imports, types, interfaces
9. **Skip verification** — test the change works
10. **Skip explanation** — describe what, why, how

## Quick Reference for Common Tasks

### Add New API Endpoint
1. Create controller function in appropriate controller file
2. Add route in appropriate route file
3. Add middleware (auth, permission)
4. Add service function in client service file
5. Update MEMORY.md with new endpoint
6. Log change in memory/YYYY-MM-DD.md

### Add New Database Table
1. Write migration SQL in server/migrations/
2. Add init function if needed (like channelPartnerInit.js)
3. Add utility functions if needed
4. Update MEMORY.md with new table
5. Log change in memory/YYYY-MM-DD.md

### Add New Permission
1. Add to permissionRegistry.js (legacy + canonical)
2. Add to auth.js middleware if needed
3. Add to route files as needed
4. Update MEMORY.md with new permission
5. Log change in memory/YYYY-MM-DD.md

### Add New Client Page
1. Create page in client/src/pages/
2. Add route in client/src/routes/routeConfig.js
3. Add lazy import in client/src/App.jsx
4. Add service if needed in client/src/services/
5. Update MEMORY.md with new page
6. Log change in memory/YYYY-MM-DD.md

### Fix Bug
1. Read the error/issue carefully
2. Search for relevant code
3. Understand the root cause
4. Make minimal fix
5. Check related code
6. Verify fix works
7. Log change in memory/YYYY-MM-DD.md

### Add New Feature
1. Understand requirements
2. Search for similar features
3. Follow existing patterns
4. Implement incrementally
5. Test each step
6. Verify final result
7. Log change in memory/YYYY-MM-DD.md

## Project-Specific Gotchas

1. **Timezone** — All dates must be in Asia/Dhaka
2. **Currency** — Use ৳ symbol, format as X,XXX.XX
3. **Language** — Bengali UI text, English code
4. **Permissions** — Check both legacy (p_*) and canonical (namespace.*) keys
5. **Transactions** — Always use for multi-step DB operations
6. **Error messages** — Use bilingual (English + Bengali) where appropriate
7. **Rate limiting** — Login has 10/15min rate limit
8. **Auth cache** — 10min TTL, check cache before DB
9. **Master admin** — SN-01 bypasses all permission checks
10. **Reconciliation lock** — Financial mutations blocked after approval

## File Locations Quick Reference

| What | Where |
|---|---|
| Credentials | `secrets/ACCESS_CREDENTIALS.md` |
| Env files | `secrets/.env`, `.env.local`, `.env.production` |
| Backend entry | `server/index.js` |
| Backend config | `server/config/env.js`, `server/config/cors.js` |
| DB pool | `server/utilities/db.js` |
| Auth middleware | `server/middleware/auth.js` |
| Permission check | `server/middleware/checkPermission.js` |
| API response | `server/utilities/apiResponse.js` |
| Permission registry | `server/utilities/permissionRegistry.js` |
| Frontend entry | `client/src/App.jsx` |
| Frontend config | `client/src/config/axiosConfig.js` |
| Route config | `client/src/routes/routeConfig.js` |
| Deploy script | `ops/deploy_all_full.bat` |
| Wrapper script | `ops/api_wrapper.sh` |
| Watchdog script | `ops/office_health_watchdog.sh` |
| Memory files | `memory/YYYY-MM-DD.md` |
| Long-term memory | `MEMORY.md` |
| User info | `USER.md` |
| Agent rules | `AGENTS.md` |

## Common Mistakes to Avoid

1. **Don't assume** — always read the actual code first
2. **Don't skip errors** — handle them gracefully
3. **Don't forget transactions** — for multi-step DB operations
4. **Don't ignore existing patterns** — follow them exactly
5. **Don't forget to log** — update memory files after changes

## Project-Specific Conventions

- **Response format:** Use `apiResponse.js` utilities (success, fail, notFound, unauthorized, serverError)
- **DB queries:** Use parameterized queries with `$1, $2...` (never string concatenation)
- **Transactions:** Use `pool.connect()` with BEGIN/COMMIT/ROLLBACK
- **Auth:** Always check `req.user` after auth middleware
- **Permissions:** Use `requirePermission` or `requireAnyPermission` middleware
- **Timezone:** All dates in Asia/Dhaka
- **Language:** Bengali UI text, English code comments

## Server Scripts Reference

### Performance Indexes (apply-performance-indexes.js)
- Array of `{table, sql}` objects
- `CREATE INDEX IF NOT EXISTS` (idempotent)
- Checks table existence via `SELECT to_regclass()`
- Gracefully skips missing tables

### Migration (run_migration.js)
- Inline SQL string in code
- `CREATE TABLE IF NOT EXISTS` + indexes
- `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`
- Verification via `information_schema.tables`

### Remote Migration (run-migration-via-ssh.js)
- SSH/SCP to upload migration file
- Manual step instructions for psql execution

### Setup/Verify (phase1-setup.js)
- Prerequisite checks: DB connection, base tables
- Detects if migration already applied

### Data Backfill (phase2-backfill-data.js)
- Analysis queries first (NULL counts)
- `--confirm` flag for dry-run vs execute
- Transaction handling

### Upstream Switch (switch_api_upstream.sh)
- PM2-based: `pm2 restart office-api-a|office-api-b --update-env` (5002 or 5003)
- Validates input (5002 or 5003)
- Legacy version (deployed Scripts) did `sed -Ei` on `.htaccess` — obsolete

### Health Watchdog (office_health_watchdog.sh)
- Directory-based locking
- Thresholds: WATCHDOG_FAIL_THRESHOLD=2
- Auto-switch via switch_api_upstream.sh
- Webhook alerts

### Synthetic Monitor (synthetic_30s_monitor.sh)
- Checks: /api/health/live, /api/health/ready, /uploads/health-check.txt
- `curl -k -s -m 8`
- Directory-based lock

### Daily Report (uptime_daily_report.sh)
- Aggregates logs: watchdog, synthetic
- Webhook delivery

### WhatsApp Auth (init-whatsapp-auth.js)
- Non-headless browser for QR scan
- One-time auth, saves session

### Remote DB Test (test-remote-db.js)
- Direct pg.Pool connection
- Schema verification

### SQL Audit (billing_adjustment_discount_audit.sql)
- CTE-based cross-table comparison
- monthly_bills.adjustment vs billing_logs.discount

### Migration Split (20260613_billing_schema_standardization.sql)
- Split by table ownership (appuser vs owner)
- Actual migration in 3 files: partA, partB, phase14_function

## Migration Files (32 total)

### RBAC Setup
- 20260217_rbac_setup.sql
- 20260217_superadmin_setup.sql

### Billing
- 20260228_billing_discount.sql
- 20260613_billing_schema_standardization.sql
- 20260613_partA_appuser.sql
- 20260613_partB_owner.sql
- 20260613_phase14_function.sql

### Internet Module
- 20260302_internet_registration.sql through 20260311_internet_packages.sql

### Asset Management
- 20260412_asset_management.sql

### Procurement
- 20260512_procurement_module.sql

### Channel Partner Billing
- 20260513_channel_partner_billing_standardization_phase1.sql through Phase 5

### Performance Indexes
- 20260611_performance_indexes.sql
- 20260611_performance_indexes_prod.sql

### Schema Standardization
- 20260613_partA_appuser.sql
- 20260613_partB_owner.sql
- 20260613_phase14_function.sql

### Supporting
- rbac_permission_mapping_v2.csv
- RBAC_V2_PHASE1_README.md

_Updated: 2026-06-13_
