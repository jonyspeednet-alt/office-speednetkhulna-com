# TOOLS.md - Quick Reference & Operational Knowledge

## SSH / Server Access

### plink (PuTTY) — Primary Remote Execution
```powershell
# plink path (C:\Program Files\PuTTY\plink.exe)
& "C:\Program Files\PuTTY\plink.exe" -batch -ssh -P ${SSH_PORT} -pw "${SSH_PASS}" -hostkey "ssh-ed25519 255 SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU" ${SSH_USER}@${PROD_IP} "COMMAND"

# Alternative: plink via Git Bash path
/c/Program\ Files/PuTTY/plink -batch -ssh -P ${SSH_PORT} -pw "${SSH_PASS}" -hostkey "ssh-ed25519 255 SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU" ${SSH_USER}@${PROD_IP} "COMMAND"
```

### SSH with Key
```powershell
ssh -p ${SSH_PORT} -i secrets/ssh_key ${SSH_USER}@${PROD_IP} "COMMAND"
```

### plink Gotchas
- **`--%` (PowerShell stop-parsing symbol)** — Must come before `-ssh` to prevent PowerShell from interpreting `#`, `"`, `$` inside the command
- **plink strips embedded quotes** in remote commands → Use `echo <base64> | base64 -d | bash` for complex scripts
- **`node <script-in-/tmp>` can't `require('pg')`** — Module resolution is relative to the script file, not cwd. Put temp scripts inside the app dir (then delete)
- **Host key MUST be pinned** — Without it, plink prompts interactively and hangs

## DB Access

### PostgreSQL via plink (remote)
```powershell
& "C:\Program Files\PuTTY\plink.exe" -batch -ssh -P ${SSH_PORT} -pw "${SSH_PASS}" -hostkey "ssh-ed25519 255 SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU" ${SSH_USER}@${PROD_IP} "PGPASSWORD='${DB_PASS}' psql -h localhost -U ${DB_USER} -d ${DB_NAME} -c \"SQL\""
```

### PostgreSQL via tunnel (local)
```powershell
# Tunnel on port 5433 (via plink)
& "C:\Program Files\PuTTY\plink.exe" -batch -ssh -P ${SSH_PORT} -pw "${SSH_PASS}" -hostkey "ssh-ed25519 255 SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU" -L 5433:localhost:5432 ${SSH_USER}@${PROD_IP} -N

# Then connect locally
psql -h 127.0.0.1 -p 5433 -U ${DB_USER} -d ${DB_NAME}
```

## Deploy

### Standard Deploy (Office App)
```bat
deploy_all_full.bat
```

### Static Site Deploy (speednetkhulna.com)
```powershell
.\ops\deploy_speednetkhulna.ps1 -Push
.\ops\deploy_speednetkhulna.ps1 -Pull
.\ops\deploy_speednetkhulna.ps1 -Status
```

### Deploy Flow (Office App)
1. Build frontend (`client/dist`)
2. SCP frontend dist + .htaccess → server
3. SCP backend bundle → server
4. Extract backend under `/home/${SSH_USER}/office_app/server`
5. `npm install` (backend)
6. Reload PM2 (sequential: office-api-a → health check → office-api-b → health check)
7. Health check (10 retries)

### CI/CD (GitHub Actions)
- **Trigger:** Push to `main` or PR to `main`
- **Pipeline:** Lint → Build → Deploy via SSH/SCP
- **Deploy:** `.github/workflows/deploy.yml`
- **Rolling reload:** office-api-a → check :5000 → office-api-b → check :5001

## Server Paths

| Purpose | Path |
|---|---|
| App root | `/home/${SSH_USER}/office_app` |
| Backend entry | `/home/${SSH_USER}/office_app/server/index.js` |
| Backend path | `/home/${SSH_USER}/office_app/server` |
| Frontend build | `/home/${SSH_USER}/office_app/client/dist` |
| Static site | `/home/${SSH_USER}/public_html` |
| Partner portal | `/home/${SSH_USER}/partner.speednetkhulna.com` |
| PM2 logs | `/home/${SSH_USER}/.pm2/logs/office-api-error.log` |
| App logs | `/home/${SSH_USER}/office_app/logs/` |
| PID files | `/home/${SSH_USER}/office_app/run/*.pid` |
| Env (prod) | `secrets/.env.production` |

## Local Project Paths

| Purpose | Path |
|---|---|
| Project root | `C:\Users\SN - IT\Documents\project\office` |
| Backend source | `server/` |
| Frontend source | `client/` |
| Partner frontend | `client-partner/` |
| Ops scripts | `ops/` |
| Credentials | `secrets/ACCESS_CREDENTIALS.md` |
| Deploy config | `ops/deploy.env` |
| SSH key | `secrets/ssh_key` |
| plink | `C:\Program Files\PuTTY\plink.exe` |
| pscp | `C:\Program Files\PuTTY\pscp.exe` |

## Health Checks

```bash
# Backend health
curl -sS -m 10 http://127.0.0.1:5000/api/health/ready
curl -sS -m 10 http://127.0.0.1:5000/api/health/live
curl -sS http://127.0.0.1:5000/api/health

# Public health check
curl -sk https://office.speednetkhulna.com/api/health/ready
```

## Process Management

```bash
# PM2 status
pm2 status

# PM2 logs
pm2 logs office-api-a --lines 100
pm2 logs office-api-b --lines 100

# PM2 reload (sequential in deploy)
pm2 reload ecosystem.config.js --only office-api-a,office-api-b --update-env

# Manual restart (kill PID → wrapper auto-restarts)
kill -TERM $(cat /home/${SSH_USER}/office_app/run/office-api-a.pid)

# View PID
cat /home/${SSH_USER}/office_app/run/office-api-a.pid
```

## Local Dev

```bat
# One-click start (starts tunnel + backend + frontend, auto-fixes missing server deps)
run-local.bat
```

### Local Dev Architecture
- **plink SSH tunnel** → port 5433 (DB)
- **Backend** → Express on port 5000 (connects to DB via tunnel on 5433)
- **Frontend** → Vite on port 5173 (proxies API to :5000)
- **DB port local:** 5433 (tunneled), remote: 5432
- **Login dev credentials:** `SNKHL-6XF8` / `123456`
- **Critical:** Server uses `node index.js` (NOT `node dev.js` — dev.js SSH2 auth fails on Windows)

## Environment Loading

1. `secrets/.env.[mode]` (production or local)
2. `.env.[mode]` at project root
3. `secrets/.env`
4. `.env` at project root

Mode: `APP_ENV` or `NODE_ENV` → `production` = production, else = local

**Production env loading:** PM2 runs with cwd=`/home/${SSH_USER}/office_app`, NODE_ENV=production → `secrets/.env.production` এর JWT_SECRET ব্যবহার হয় (server/.env ও root .env নয়!)

## API Quick Reference

| Method | Path | Auth |
|---|---|---|
| POST | `/api/auth/login` | Public |
| POST | `/api/auth/logout` | Auth |
| POST | `/api/auth/refresh` | Auth |
| GET | `/api/health/ready` | Public |
| GET | `/api/health/live` | Public |
| GET | `/api/employees` | Auth |
| GET | `/api/resellers` | Auth |
| PUT | `/api/resellers/resellers/:id` | Auth + Perm |
| GET | `/api/channel-partners` | Auth |

**Total:** 23 services, ~127 endpoints (65 GET, 37 POST, 14 PUT, 7 DELETE, 4 PATCH)

## Code Patterns

### DB Query
```javascript
const pool = require('../utilities/db');
const result = await pool.query('SELECT * FROM users WHERE id = $1', [userId]);
```

### API Response
```javascript
const { success, fail, notFound, unauthorized, serverError } = require('../utilities/apiResponse');
success(res, data);                    // { success: true, data }
fail(res, 'Error message');            // { success: false, message }
```

### Transaction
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

### Permission Check
```javascript
const { requirePermission, requireRole, requireAnyPermission } = require('../middleware/checkPermission');
router.get('/', auth, requirePermission('p_reseller_list'), handler);
```

## Frontend Quick Reference

### Key Libraries
- React 18 + Vite 5 + Bootstrap 5 + React Query + Axios
- Chart.js, html2canvas, sortablejs, react-hot-toast, sweetalert2

### Key Formatters
- `money(v)` → `X,XXX.XX ৳`
- `bw(v)` → `X,XXX Mbps`
- `fmtDate(v)` → `DD Mon YYYY`
- `toDhakaDateInputValue(v)` → `YYYY-MM-DD` (Asia/Dhaka)

### Axios Config
- Base URL: `VITE_API_URL` or same-origin
- Timeout: 30s
- withCredentials: true
- Auto Bearer token from localStorage
- Retry: 502/503/504, max 2, exponential backoff
- Auto-logout on 401

## Security

- **Credentials:** Always in `secrets/ACCESS_CREDENTIALS.md` — never ask user
- **Master Admin:** `SN-01` (hardcoded in permissionRegistry.js) — bypasses all permission checks
- **JWT:** 7-day expiry, httpOnly cookie
- **Auth cache:** In-memory Map, 10min TTL
- **Degraded auth:** Builds user from JWT when DB unreachable

## Troubleshooting

### Deploy fails with "npm install" error
- Check Node version on server: `node -v` (should be v24.13.1)
- Check if package-lock.json exists on server

### PM2 apps keep crashing
- Check logs: `pm2 logs office-api-a --lines 200`
- Check if DB is reachable: `curl -sS http://127.0.0.1:5000/api/health/live`
- Restart wrapper: `kill -TERM $(cat /home/${SSH_USER}/office_app/run/office-api-a.pid)`

### 502 on partner portal
- Both backends down → check PM2 status
- Rolling reload in deploy should prevent this (sequential restart)

### plink hangs
- Missing host key → add `-hostkey "ssh-ed25519 255 SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU"`
- Interactive prompt → ensure `-batch` flag is present

### Local tunnel won't connect
- Check plink exists: `ops/plink.exe`
- Check port 5433 is not in use: `netstat -ano | findstr 5433`
- Check .env has correct tunnel credentials
