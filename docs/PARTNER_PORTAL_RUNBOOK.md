# Partner Portal — Runbook (office + partner)

> Reseller self-service portal **partner.speednetkhulna.com** was migrated from standalone PHP
> into the Node/React office app on **2026-07-01**. This is the single reference for how it is
> built, deployed, accessed, and verified — so nobody has to re-derive it.
>
> 🔐 **Credentials & ready-to-paste commands** (SSH password etc.) live in the gitignored file
> **`secrets/PARTNER_OPS.md`**. This doc (in `docs/`, committed) intentionally contains **no secrets**.

---

## 1. What it is now

| Domain | Stack | Served how |
|---|---|---|
| office.speednetkhulna.com | Node/Express + React + PostgreSQL | nginx 127.0.0.1:8080 reverse-proxy → dual Node (PM2 5002/5003), SPA + `/api/*` on the same app |
| **partner.speednetkhulna.com** | **same** (was PHP) | **same pattern, its own SPA build** |

- **One backend, one DB.** Both domains hit the same Express app (`office_app/server`, PM2 apps
  `office-api-a`/`office-api-b`) and the same DB `${DB_NAME}`.
- **Two SPAs.** office = `client/`, partner = `client-partner/`. Apache serves each SPA from its
  own subdomain docroot; only `/api/*` is proxied to Node.
- Reseller auth is a **separate realm** from employees: own login against the `resellers` table,
  own cookie `partner_token`. Employee auth (`users` table, `token` cookie) is untouched.
- Login is open to all **active partner types** (distribution, channel, and MAC). Distribution
  users get bandwidth/billing pages; channel/MAC users get commission/profit-share summaries.

---

## 2. File map (local repo → server)

Backend (shared app at `/home/officemgt/office_app/server`):

| Local | Purpose |
|---|---|
| `server/middleware/partnerAuth.js` | reseller JWT guard (`requirePartner`), `partner_token` cookie |
| `server/controllers/partner/authController.js` | login / logout / me |
| `server/controllers/partner/dashboardController.js` | distribution dashboard + billing detail endpoints |
| `server/controllers/partner/commissionController.js` | channel/MAC own-account commission summary, finalized history, and payment history (read-only) |
| `server/controllers/partner/requestController.js` | bandwidth requests (list/create/edit) |
| `server/controllers/partner/invoiceController.js` | payments list + invoice |
| `server/controllers/partner/settingsController.js` | password, avatar upload, avatar serve |
| `server/routes/partnerRoutes.js` | mounts everything under `/api/partner` |
| `server/routes/index.js` (edited) | adds `router.use('/partner', …)` |
| `server/index.js` (edited) | host-based static fallback + `/uploads` static |

Partner API access is category-scoped after `requirePartner` loads the authenticated reseller:

- All active types can log in and change their password/profile image.
- Distribution partners use bandwidth billing, requests, payments, and invoices.
- Channel and MAC partners use commission/profit-share summary, finalized commission history,
  and commission payment history. These endpoints use the reseller ID from the authenticated
  session and do not accept a client-supplied reseller ID.
- Channel/MAC accounts get 403 from distribution-only billing/request routes; distribution
  accounts get 403 from commission routes.

Frontend (partner docroot `/home/officemgt/partner.speednetkhulna.com`):

| Local | Server |
|---|---|
| `client-partner/dist/index.html` | `index.html` |
| `client-partner/dist/assets/*` | `assets/` |
| `ops/proxy.php` | `proxy.php` |
| `ops/partner_spa.htaccess` | `.htaccess` |
| `client-partner/package.json` | standalone Vite build manifest for the Partner SPA |

The old PHP files were moved to `/home/officemgt/partner.speednetkhulna.com/_old_php/` (kept as
reference; safe to delete once parity is confirmed in production).

Reuse (do NOT reimplement billing): `server/controllers/reseller/{service.js,utils.js,billing.js,
invoice.js}` + DB function `fn_reseller_previous_due()`. The partner dashboard uses the same
`calculateMonthlyBillBreakdown()` and the same due formula as admin `getMonthlySummary`, so numbers
match the admin view.

---

## 3. Access (how)

- **Server:** SSH `officemgt@[REDACTED]` port **${SSH_PORT}**. Password → `secrets/ACCESS_CREDENTIALS.md`.
- **Tools:** bundled `ops/plink.exe` (SSH) and `ops/pscp.exe` (SCP) — no install needed on Windows.
  OpenSSH `ssh` does NOT work here (the repo `secrets/ssh_key` is an unsupported format; server uses
  password auth).
- **Host key (not secret):** always pass `-hostkey SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU -batch`
  to plink/pscp so they never hang on the interactive "cache host key?" prompt.
- **App root:** `/home/officemgt/office_app` · **Partner docroot:** `/home/officemgt/partner.speednetkhulna.com`

Exact copy-paste commands (with the password filled in) are in **`secrets/PARTNER_OPS.md`**.

---

## 4. Database access

DB is **localhost-only on the server** (port 5432 is firewalled from outside — you cannot connect
from a laptop directly). Two ways in:

1. **On the server:** `PGPASSWORD=${DB_PASS} psql -h localhost -U ${DB_USER} -d ${DB_NAME}`
2. **From local dev:** double-click `run-local.bat` — plink SSH tunnel `127.0.0.1:5433 → server
   localhost:5432`; then the app's `secrets/.env.local` (`MAIN_DB_*` on 5433) is used.

Reseller logins use `resellers.password` (bcrypt; default on creation = `contact_no`). All 29
resellers currently have bcrypt passwords.

---

## 5. Deploy / redeploy

**Frontend change** (partner SPA):
1. `cd client-partner && npm run build`
2. pscp `dist/index.html` → docroot, `dist/assets/*` → docroot `assets/`
   (asset filenames are hashed each build — clear the remote `assets/` first, see secrets/PARTNER_OPS.md).

**Backend change** (`server/**`):
1. pscp the changed files under `/home/officemgt/office_app/server/**` (new dirs need `mkdir -p` first;
   note `pscp -r dir/.` is unreliable — upload files individually).
2. `node --check` each file on the server, and load-test the graph:
   `NODE_ENV=production node -e "require('./routes/index.js'); console.log('OK'); process.exit(0)"`
3. Reload: `pm2 reload ecosystem.config.js --only office-api-a,office-api-b --update-env`
4. Health gate: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5000/api/health` (expect 200)

Full `deploy_all_full.sh` (in `ops/`) only handles the **office** SPA + backend — it does NOT touch
the partner docroot. Partner frontend must be pushed separately (step above).

---

## 6. Verify it's working

```bash
# public routing (run on server or anywhere):
curl -sk https://partner.speednetkhulna.com/                 # → SPA HTML
curl -sk https://partner.speednetkhulna.com/api/partner/me   # → 401 JSON (route live)
```

End-to-end data test (server-side, no data mutation) — mint a partner token for a real reseller and
call the dashboard. **Must run with `NODE_ENV=production`** or the JWT secret won't match the live
process (dev loads a different secret). The exact script is in `secrets/PARTNER_OPS.md`.

---

## 7. Gotchas (bit us once — don't repeat)

- **`NODE_ENV=production`** is required for any local `node` script that must share the running app's
  JWT secret (`config/env` picks the env file by NODE_ENV; dev secret ≠ prod secret).
- **Avatars go through the API:** stored path is `/api/partner/avatar/<file>` and served by
  `settingsController.serveAvatar`, NOT a static `/uploads` URL — because Apache only proxies `/api/*`
  to Node. Files live in `server/uploads/partner/`.
- **plink/pscp hang** without `-hostkey … -batch` (interactive host-key prompt). Always pass both.
- **`pscp -r dir/.`** silently uploads nothing sometimes — upload files individually or tar+extract.
- office startup (`reseller/dbSetup.js`) DROPs `resellers.previous_month_due` /
  `current_projected_bill`. The partner code never uses them (computes via `fn_reseller_previous_due`
  + `monthly_bills`), so it's safe whether or not those columns exist.
- **Channel vs distribution partners:** active accounts for all partner types can log in. Channel/MAC
  commission views are read-only; channel-user management and commission/payment modifications are
  still handled in the office app.

---

## 8. Rollback

- Backend: `pm2 reload …` after restoring previous `server/**` files (git has history).
- Frontend: the old PHP site is intact in `/home/officemgt/partner.speednetkhulna.com/_old_php/`;
  moving those back + removing the SPA `.htaccess`/`index.html` restores the PHP portal.
