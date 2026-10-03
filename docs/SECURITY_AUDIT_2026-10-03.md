# Site Security Audit + Deploy & Runbook Report
**Site:** Office Management System — SpeedNet Khulna (`office.speednetkhulna.com`)
**Date:** 2026-10-03 | **Method:** 5 parallel audit agents (auth / injection / infra / frontend-session / secrets-ops), repo read-only + live HTTP header checks
**Note on secrets:** এই file-এ কোনো real IP, password, token বা key নেই — সব `${PLACEHOLDER}` আকারে। Real value শুধু gitignored `secrets/` + server env-এ থাকে।

---

## PART A — Security Audit: কী কী security maintain করা হয়েছে

### A1. ইতিমধ্যে protected আছে (verified)

| # | Domain | Protection | Evidence |
|---|---|---|---|
| 1 | SQL injection | সব query parameterized (`$1…`); LIKE-এ `escapeLike` + `ESCAPE '\\'`; ORDER BY static literal; pagination clamp (10–200); date/enum/regex whitelist | `server/controllers/supportController.js:105,140-152,209`, `auditLogController.js:25`, `employeeController.js:175,199` |
| 2 | XSS | Public approval letter-এ সব field `escapeHtml`; CSP `default-src 'none'`; `dangerouslySetInnerHTML` শুধু static CSS-এ | `server/controllers/approvalController.js:119-126,295-297` |
| 3 | File upload | memoryStorage, 5MB/1file, denylist mime, sharp→WebP convert, random filename (path traversal অসম্ভব); `/uploads` nosniff + non-image attachment | `server/middleware/uploadMiddleware.js:20-46`, `server/middleware/index.js:58-67` |
| 4 | Login enumeration | user-not-found ও wrong-password — একই `401 "Invalid login credentials"` | `server/controllers/authController.js:65,117` |
| 5 | Password storage | bcrypt(10) + plaintext-fallback guard (শুধু non-hash row) + success-এ auto-upgrade to hash | `server/controllers/authController.js:99-109` |
| 6 | Session invalidation | `token_version` bump on password-change + logout; middleware mismatch check | `authController.js:268,372`, `middleware/auth.js:224-230` |
| 7 | Cookie | httpOnly + SameSite=Strict + prod Secure + `path:/`; Bearer header removed (cookie-only); legacy token purge | `authController.js:153`, `client/src/config/axiosConfig.js:19,30-32` |
| 8 | Login lockout (2026-10-03 fix) | per-account 5/15min + per-IP coarse 60/15min; success count হয় না; frontend countdown + admin unlock | `server/routes/auth.js:40-106`, `client/src/pages/Login.jsx:61` |
| 9 | Permissions | login + middleware একই `getEffectivePermissions` source; canonical↔legacy alias resolve | `permissionRegistry.js:219-233` |
| 10 | CORS | exact allowlist, কোনো wildcard/subdomain-regex নেই, `credentials:true` | `server/config/cors.js:39-53` |
| 11 | Headers | helmet (CSP/HSTS/X-Frame/nosniff); `/api` no-store | `server/middleware/index.js:17-33,79-84` |
| 12 | Audit logging | password/token/secret/phone redact + truncate; GET skip (log flood রোধ) | `server/utilities/auditLogger.js:8-45` |
| 13 | Secrets hygiene | `secrets/` untracked + history clean; CI secrets-scan + pre-commit hook installed; `ecosystem.config.js`-এ secret নেই | `git ls-files secrets` খালি; `.github/workflows/secrets-scan.yml` |
| 14 | Resilience | PM2 2 instance + autorestart + 512M cap; 10s watchdog + synthetic monitor; daily encrypted backup + runbook | `ecosystem.config.js`, `server/scripts/office_health_watchdog.sh`, `docs/DB_BACKUP_RESTORE.md` |
| 15 | Recovery surface | Forgot-password self-service disabled → reset-token abuse surface শূন্য; build-এ sourcemap off; client-এ hardcoded secret নেই | `ForgotPassword.jsx`, `vite.config.js:27` |

### A2. Gaps — severity অনুযায়ী

#### 🔴 Critical (এই সপ্তাহে)

| # | Gap | আক্রমণ-চিত্র | Fix |
|---|---|---|---|
| C1 | **Live site HTTP-only** — 443 closed, কোনো redirect/HSTS নেই (verified: TCP 443 timeout, `curl https` exit 7) | ISP/LAN-এ session cookie + password + NID/bKash sniff; carrier JS injection | Domain + Let's Encrypt + `80→301→443` + HSTS |
| C2 | **Bare-IP origin** — traffic সরাসরি `${PROD_IP}`-তে; DNS এখনো OLD server-এ | ভবিষ্যৎ WAF/CDN bypass করে IP-তে direct hit; IP বদল না করা পর্যন্ত hide অসম্ভব | TLS + firewall → DNS cutover (OLD read-only window, TTL 300) → old IP retire |
| C3 | **Laptop root-এ credential PII** (`user_phone_login_credentials.txt`, `user_phone_list.txt` disk-এ, untracked হলেও) | Laptop/backup leak = সরাসরি credential exposure | `secrets/`-এ সরাও বা secure-delete; `.gitignore`-এ explicit line |

#### 🟠 High (এই মাসে)

| # | Gap | আক্রমণ-চিত্র | Fix |
|---|---|---|---|
| H1 | Edge-এ WAF/rate-limit শূন্য (nginx-এ `limit_req/conn` নেই) | 10k rps flood → PG queue → Node OOM → restart loop, মিনিটে down | nginx `limit_req` (login 5r/m, api 50r/s burst) + Cloudflare proxy |
| H2 | Single-box SPOF (Node+PG+nginx+backup এক VPS-এ) | Disk/power/DC issue → watchdog-সহ সব মরে; RTO ঘণ্টা | Standby replica বা cold-standby runbook + quarterly restore drill (date log সহ) |
| H3 | Login/refresh body-তে raw JWT (7d) + endless refresh, absolute lifetime নেই | XSS/log থেকে token চুরি → 7 দিন valid, refresh-এ অনির্দিষ্টকাল | Body-token শুধু native-client flag-এ; access 15–60min + rotating refresh + absolute max |
| H4 | JWT secret strength/algorithm check নেই | দুর্বল secret = নিজে JWT sign | Startup-এ 32-byte entropy enforce + `algorithms:["HS256"]` pin (3 verify site) |
| H5 | Root `.env`-এ live SSH/SMS keys + `secrets/`-এ keystore/old-server env | Stale-key drift + deploy tarball blast radius | Root `.env` → `secrets/` consolidate; ssh_key→`~/.ssh`; old_server_* archive/delete |
| H6 | Secret rotation story নেই | Leak হলে forced-logout ছাড়া উপায় নেই | `JWT_SECRET_NEW` dual-accept window + runbook |

#### 🟡 Medium (এই quarter-এ)

| # | Gap | Fix |
|---|---|---|
| M1 | Hot-cache (60s) deactivate/demote bypass; version-less পুরনো JWT check skip | Hot path-এ `status==='active'` assert; missing version → reject |
| M2 | Login/audit-verify 500-এ `error.message` leak (table/column নাম) | Prod-এ generic message, detail শুধু errorLogger-এ |
| M3 | change-password-এ limiter/complexity নেই | 5/15min limiter + blacklist + new≠current |
| M4 | `localStorage.user` XSS-readable (permission/id সহ); XSS হলেই cookie auto-attach-এ session ride | user-এ শুধু displayName+role; state-changing route-এ CSRF/re-auth |
| M5 | Idle timeout নেই (shared PC risk) | 10–15 min inactivity → auto-logout + multi-tab sync |
| M6 | Deactivated-account distinct 403 (limited oracle) | Login-এ generic 401 |
| M7 | 3 controller-এ `escapeLike`/clamp বাকি; upload denylist (allowlist না); seal path-এ basename নেই; invoice email-এ নাম unescaped | এক batch-এ fix (সব Low) |
| M8 | DB SSL permissive + prod DB_HOST unverified | localhost confirm; remote হলে proper CA |
| M9 | Worker `--no-sandbox` + QR stdout print | non-root user + prod-এ QR console off |
| M10 | Restore-tested date নেই; local backup tar-এ secrets plaintext | Quarterly throwaway-DB restore + date log; tar age/gpg বা `chmod 700` |

#### ⚪ Low
Logout-এ expired token kill হয় না • per-account key alias-ভেদে বদলায় • unlock fallback-key shape • password memory-তে থাকে • MFA/captcha নেই (admin TOTP + risk-based captcha) • watchdog webhook `curl -k` • `Server: nginx` banner + partner header gap।

### A3. Attack-scenario verdict

| Attack | আজকের অবস্থা |
|---|---|
| Passive sniff (WiFi/ISP) | 🔴 সফল — সব credential/session plaintext |
| Credential stuffing (distributed IP) | 🟡 আংশিক ঠেকবে (per-account 5/15min), MFA/captcha নেই |
| Insider same-WiFi lock abuse | 🟢 fixed (শুধু ঐ account lock — verified PASS) |
| L7 flood 10k rps | 🔴 মিনিটে down, recovery manual |
| L3/L4 volumetric flood | 🔴 blackout, mitigation নেই |
| SQLi / stored XSS / malicious upload | 🟢 code-level ঠেকানো (Low hygiene বাকি) |
| Laptop/backup leak | 🟡 root credential txt + plaintext tar weakest link |

---

## PART B — Server-এ আমরা কীভাবে deploy করি

### B1. Deploy পদ্ধতি (standard: `ops/deploy_all_full`)
- **Entry:** `ops/deploy_all_full.bat` → `ops/deploy_all_full.ps1` (~900 lines, PS 5.1-safe ASCII-only) — `.sh` variant-ও আছে।
- **Transport:** PuTTY `pscp`/`plink` (host key pinned), config `ops/deploy.env` (gitignored): `SSH_SERVER`, `SSH_PORT`, `SSH_PASSWORD`, `SSH_HOSTKEY`।
- **বর্তমান সীমা:** GitHub Actions runner prod SSH-তে পৌঁছাতে পারে না (provider/ISP edge block) — deploy **শুধু office PC থেকে**। GitHub workflow build পর্যন্ত যায়, deploy step blocked।
- **14 steps সংক্ষেপে:**
  1. `[0]` Deploy context (target `${SSH_USER}@${PROD_IP}`) + `[1]` pre-deploy health gate (`:5002/api/health`) + remote env safety gate + WhatsApp preflight
  2. `[2]` Frontend build (`npm run build` → `client/dist`)
  3. `[3]` Backend tar (node_modules/`.env`/`.wwebjs_*` বাদে, `whatsapp-worker/` সহ)
  4. `[4–8]` Remote preflight → frontend upload+atomic swap → backend extract → `/uploads/health-check.txt` marker
  5. `[9]` `npm install` (+ Linux Chrome/chromium libs for WhatsApp, প্রয়োজনে)
  6. `[10]` **PM2 rolling reload** — `office-api-a` → health check → `office-api-b` → health check (একসাথে down নয়)
  7. `[11]` Watchdog + synthetic monitor + crontab rewrite (health/watchdog/backup/reboot সব)
  8. `[12]` Post-deploy health gate — `:5002` + `:5003` + nginx `:8080` তিনটাই 200 হতে হবে, নইলে fail
  9. `[13–14]` Baseline snapshot + cleanup। Failure-এ auto-rollback path আছে।
- **Quirk:** `Invoke-Remote` multi-line command inline argv-তে না পাঠিয়ে temp file + `plink -m` ব্যবহার করে (2026-09-28 fix) — PowerShell quoting-mangle এড়াতে।

### B2. Server-এ site কীভাবে চলে (runtime architecture)

```
Internet → nginx 127.0.0.1:8080 → upstream office_backend (least_conn)
   ├─ office-api-a :5002 (PM2 fork, server/index.js)
   ├─ office-api-b :5003 (PM2 fork, server/index.js)
   ├─ static client/dist (office SPA) / client-partner/dist (partner., host-based)
   └─ /uploads → alias $APP_ROOT/uploads
PostgreSQL localhost:5432 ← pool (max 10/prod, keepalive 30s)
whatsapp-worker :4010 (loopback only, API-key auth) + Chrome/puppeteer
```

- **App root:** `/home/${SSH_USER}/office_app` — `server/`, `client/dist/`, `uploads/`, `secrets/.env.production` (authoritative env; `server/.env` legacy/unused)।
- **PM2 (`ecosystem.config.js`):** 3 fork app — `office-api-a:5002`, `office-api-b:5003` (512M cap, autorestart, exp backoff, max 50 restarts), `whatsapp-worker:4010` (256M)। `@reboot pm2 resurrect`।
- **Cron (deploy-managed, `# BEGIN/END office-deploy` block):** watchdog 10s staggered, synthetic monitor 30s, daily uptime report 00:05, DB backup 02:30, files backup 02:45, `@reboot` resurrect।
- **Watchdog (`server/scripts/office_health_watchdog.sh`):** per-port `/api/health/ready` probe, fail×2 → restart, lock-dir anti-flap, alert throttle 120s।
- **Health endpoints:** `/api/health/live` (liveness, public) + `/api/health/ready` (DB probe + 45s grace DEGRADED window) + `/api/health` (minimal public)।
- **Backups:** `office_pg_backup.sh` (`pg_dump -Fc -Z9` + `pg_restore --list` check, ~71MB) ও `office_files_backup.sh` (uploads + WA session + secrets env, ~92MB) → rclone `mega-crypt:` encrypted overlay, retention 30d। Restore runbook: `docs/DB_BACKUP_RESTORE.md`।
- **Env loading (`server/utilities/envLoader.js`):** `secrets/.env.[mode]` > root `.env.[mode]` > `secrets/.env` > root `.env`; `TRUST_PROXY` default `loopback`; `TZ=Asia/Dhaka` pinned।
- **Local dev (`run-local.bat`):** plink DB tunnel `:5433` → `node server/index.js` (`:5000`, `dev.js` নয়) → `vite --host` (`:5173`, API proxy → `:5000`)।

### B3. Site চালানোর জন্য server-এ কী কী লাগে (requirements)

| Layer | Requirement |
|---|---|
| OS/user | Linux, user `${SSH_USER}`, app root `/home/${SSH_USER}/office_app` |
| Runtime | Node v24 (nvm) + npm; PM2 global + `pm2 save`/`resurrect` |
| Web | nginx (sites `office` :8080 + partner `:8081`), `server_tokens off`, `/uploads` alias, `index.html` no-store |
| DB | PostgreSQL localhost:5432, db `${DB_NAME}`, owner role `${SSH_USER}`; `token_version` column + perf indexes (migrations) |
| Env files | `secrets/.env.production` (DB_*, JWT/SESSION_SECRET, CORS origins, SMS/Maxim/WhatsApp keys); `whatsapp-worker/.env` (`MAIN_PORTAL_BASE_URL=http://127.0.0.1:8080`) |
| Browser automation | Google Chrome stable + shared libs (WhatsApp worker, `PUPPETEER_SKIP_DOWNLOAD=1` on install) |
| Network | 22 (deploy PC থেকে), 80/443 (public — **এখনো খোলা হয়নি, DNS old server-এ**); 5002/5003/4010 loopback-only |
| TLS (TODO-Critical) | ACME/Let's Encrypt cert + auto-renew + HSTS — এখনো বসানো হয়নি |
| Ops | crontab block, rclone + `mega-crypt` remote, log dir `logs/` + `backups/` |
| DNS (TODO) | `office.` + `partner.` → new server cutover (TTL 300 আগে কমিয়ে), old server read-only window |

---

## PART C — Roadmap (অগ্রাধিকার)

**Week (P0):** C1+C2+C3 — TLS চালু + DNS cutover + credential txt সরানো; deploy-পরবর্তী live lockout test।
**Month (P1):** H1–H6 — Cloudflare + nginx `limit_req`, token lifetime/secret hardening, env consolidation।
**Quarter (P2):** M1–M10 + Low batch — cache/version strictness, idle timeout, CSRF, upload allowlist, restore drill (date log), admin MFA।

## PART D — Deploy-পরবর্তী verify checklist
- [ ] `curl -I http://` → 301→https; `https://` → HSTS present; cookie = `HttpOnly; Secure; SameSite`
- [ ] A 5×ভুল → A 429 + countdown; B same WiFi → login OK; `/auth/unlock-login` works
- [ ] `dist/*.map` absent; `localStorage` keys শুধু user/expiresAt/rememberedPhone
- [ ] Throwaway-DB restore + row-count `docs/DB_BACKUP_RESTORE.md`-এ date সহ log
- [ ] `git status` clean (কোনো `tmp_*/check_*` বা credential file staged নয়) + pre-commit hook pass

## PART E — Fix log (2026-10-03, code-level, uncommitted)
Audit-এর code-fixable item agingulo same-day implement + verify করা হয়েছে (14 files):
M2 (500 error leak→generic), M3 (pw-change limiter+new≠current), M7 batch (escapeLike×3, clamp, date/limit validation, seal basename, invoice escape, upload allowlist, nid_pic encode), H4 (HS256 pin×3), M1 (hot-cache status assert), G10 (expired-token logout), Login pw-clear, axios log remove।
Verify: 10× node --check OK, 8 module load OK, esbuild×2 OK, behavior BATCH2_PASS, secret-scan 0।
Deferred (সিদ্ধান্ত লাগবে): G6 strict version reject, H3 body-token gating, M6 403→401।
Infra (HTTPS/DNS/WAF/Redis/captcha) + deploy এখনো বাকি — PART C দেখুন।

## PART F — Attack-table round (2026-10-03, code-level, uncommitted)
- SQLi/XSS/upload: LIKE sweep-এ বাকি 3 raw spot fix (asset/channel/leave — escapeLike+ESCAPE); sweep এখন 0 match।
- Credential-stuffing: login audit coverage confirm — প্রতিটা login attempt audit_logs-এ (IP+UA+redacted body) → forensics ready।
- L7 flood: `ops/nginx/edge-rate-limit.conf` staged (office-NAT-safe); apply cutover-এ।
- Passive-sniff/bare-IP: `ops/nginx/office-tls.conf` + `docs/TLS_DNS_CUTOVER_RUNBOOK.md` (DNS verified old-IP, split-brain guard সহ)।
- Laptop-leak: `.gitignore` explicit lines; root txt move করা হয়নি (owner usage + move-এ risk কমে না)।
Verify: 3× node --check OK, load OK, secret-scan 0। Server-side apply + deploy বাকি।
