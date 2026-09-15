# Security Audit — office.speednetkhulna.com

> Owner নির্দেশে ফাইল-by-ফাইল security analysis। একটা শেষ করে পরেরটা।
> Continue করতে বললে "পরের ব্যাচ" থেকে শুরু হবে। Progress নিচে টিক দেওয়া থাকে।

## Progress Tracker

- [x] Batch-1: Root config + server entry + auth core (এই রিপোর্ট)
  - `.gitignore`, `server/index.js`, `server/middleware/index.js`, `server/middleware/auth.js`,
    `server/middleware/checkPermission.js`, `server/middleware/uploadMiddleware.js`,
    `server/config/env.js`, `server/config/cors.js`, `server/utilities/authSecret.js`,
    `server/utilities/db.js`, `server/utilities/permissionRegistry.js`,
    `server/utilities/envLoader.js`, `server/utilities/auditLogger.js` (partial, 1-120),
    `server/controllers/authController.js`, `server/routes/auth.js`
- [x] Batch-2: `server/routes/index.js`, `server/utilities/*` বাকি, `middleware/partnerAuth` + `reconciliationLock` + `publicRoutes`/`partnerRoutes`/`resellerRoutes` (এই রিপোর্ট)
  - `server/routes/index.js`, `server/routes/publicRoutes.js`, `server/routes/partnerRoutes.js`, `server/routes/resellerRoutes.js`,
    `server/middleware/partnerAuth.js`, `server/middleware/reconciliationLock.js`,
    `server/utilities/apiResponse.js`, `server/utilities/errorLogger.js`, `server/utilities/auditLogger.js` (full 1-407),
    `server/utilities/smsService.js`, `server/utilities/xlsxGuard.js`, `server/utilities/reportGenerator.js`,
    `server/utilities/resellerFinancialAudit.js`, `server/utilities/whatsappWorkerQueue.js`,
    `server/utilities/billingReconciliation.js` (partial), `server/utilities/leaveUtils.js`,
    `server/utilities/channelProductHelpers.js`, `server/utilities/partnerAdvanceManager.js`,
    `server/controllers/publicController.js`, `server/controllers/partner/authController.js`, `server/controllers/reseller/sheets.js` (partial)
- [x] Batch-3: Employee + Leave + RBAC + Profile/Sidebar (এই রিপোর্ট)
  - `server/routes/employeeRoutes.js`, `server/controllers/employeeController.js`,
    `server/routes/leaveRoutes.js`, `server/controllers/leaveController.js`,
    `server/routes/leaveSubmissionRoutes.js`, `server/controllers/leaveSubmissionController.js`,
    `server/routes/roleRoutes.js`, `server/controllers/roleController.js`,
    `server/routes/permissionRoutes.js`, `server/controllers/permissionController.js`,
    `server/routes/menuRoutes.js`, `server/controllers/menuController.js`,
    `server/routes/sidebarRoutes.js`, `server/controllers/sidebarController.js`,
    `server/routes/profileRoutes.js`, `server/controllers/profileController.js`
- [x] Batch-4: Reseller + Channel Partner — billing/financial surface (এই রিপোর্ট)
  - `server/controllers/reseller/billing.js`, `update.js`, `profile.js`, `invoice.js`,
    `server/controllers/channelPartnerController.js`, `channelProductController.js`,
    `server/routes/channelPartnerRoutes.js`, `channelPartnerBillingRoutes.js` (dead code),
    `server/controllers/reseller/service.js` (partial indirect), `server/routes/resellerRoutes.js` (re-checked)
- [x] Batch-5: Support + WhatsApp + Mikrotik + PartnerOnboarding (এই রিপোর্ট)
  - `server/routes/supportRoutes.js`, `server/controllers/supportController.js` (678 lines),
    `server/routes/whatsappRoutes.js`, `server/controllers/whatsappController.js`,
    `server/routes/whatsappWorkerRoutes.js`, `server/controllers/whatsappWorkerController.js`,
    `server/services/mikrotikSupportService.js`, `server/services/routerosApiClient.js` (23 lines),
    `server/controllers/partnerOnboardingController.js` (partial 1-80)
- [x] Batch-6: Audit/Assets/Procurement/OfficeWork/Reports/Dashboards/Misc (এই রিপোর্ট)
  - `server/controllers/auditLogController.js`, `auditVerificationController.js`, `systemLogController.js`,
    `server/routes/auditLogRoutes.js`, `assetManagementController.js` (partial 1-80), `assetManagementRoutes.js`,
    `procurementController.js`, `officeWorkController.js` (partial 1-60),
    `internetRegistrationController.js` (partial), `phoneDirectoryController.js`, `approvalController.js`,
    `reportController.js`, `entitlementController.js`, `calendarController.js`, `noticeController.js`,
    `myLeavesController.js`, `adminDashboardController.js`, `userDashboardController.js`,
    `terminationLetterController.js`, `internetRegistrationRoutes.js`, `phoneDirectoryRoutes.js`, `approvalRoutes.js`
- [x] Batch-7: Edge/ops — proxy, deploy webhook, htaccess, wrapper, worker, public site (এই রিপোর্ট)
  - `ops/proxy.php` (306 lines), `ops/deploy_webhook.php`, `ops/office_spa.htaccess`, `ops/partner_spa.htaccess`,
    `ops/install_crontab.sh`, `ops/api_wrapper.sh`, `ecosystem.config.js`,
    `whatsapp-worker/server.js`, `speednetkhulna.com/proxy.php` (legacy), `speednetkhulna.com/desk_data.php`
- [x] Batch-8: `client/src` frontend — auth flow, token storage, XSS (এই রিপোর্ট)
  - `services/authService.js`, `config/axiosConfig.js`, `components/PrivateRoute.jsx`,
    `pages/Profile.jsx` (dangerouslySetInnerHTML site), `components/EmployeeQRModal.jsx` (document.write),
    `components/ResellerProfile/Modals/ImportModal.jsx` (client xlsx guard), grep: dangerouslySetInnerHTML/document.write/eval/localStorage-token/VITE_*
- [x] Batch-9: Root one-off scripts + secrets hygiene + CI guards (এই রিপোর্ট)
  - 37 one-off files (`tmp_*`, `check_*`, `test_*`, `clean_*`, `fix_*`, `gen_local.js` …),
    `git check-ignore` + `git ls-files` verify, `.github/workflows/secrets-scan.yml`, `.github/hooks/pre-commit`,
    `secrets/.env.production` JWT presence check (length only, value never printed)
- [ ] Final: সব finding re-verify + fix plan (এখনো বাকি — Owner চাইলে শুরু করব)

## Batch-1 Findings (2026-09-15)

### 🔴 HIGH

1. **Logout-এ token invalidate হয় না (authController.js:353-370)**
   - `logout` শুধু cookie clear করে, `token_version` bump করে না।
   - JWT 7 দিন valid থাকে — চুরি যাওয়া token logout-এর পরও 7 দিন চলবে।
   - Fix: logout-এ `token_version = token_version + 1` (অথবা logout-all-devices অপশন)।

2. **Login response body-তে JWT token ফেরত (authController.js:184, 306)**
   - httpOnly cookie-তে shift করার কমেন্ট আছে, কিন্তু body-তেও `token` পাঠানো হয়।
   - যেকোনো XSS থাকলে JS দিয়ে token চুরি সম্ভব — httpOnly-এর সুবিধা নষ্ট।
   - Fix: body থেকে `token` সরিয়ে cookie-only করা (migration শেষ হলে)।

3. **Local disk-এ plaintext credential ফাইল**
   - Root-এ `user_phone_login_credentials.txt` + `user_phone_list.txt` (77 users-এর phone)।
   - git-এ tracked না (git ls-files-এ নেই, `*.txt` gitignore-এ) — কিন্তু disk-এ plaintext।
   - Fix: ফাইল দুটো মুছে `secrets/`-এ (gitignored) রাখা বা password manager-এ সরানো।

### 🟡 MEDIUM

4. **Password policy দুর্বল (authController.js:211)** — minimum 4 chars। Fix: minimum 8 + complexity।
5. **Global error handler internal message ফাঁস করে (server/index.js:232-237)**
   - `fail(res, err.message...)` — stack/DB message client-এ যেতে পারে।
   - Fix: production-এ generic message, detail শুধু log-এ।
6. **`auth.js`-এ disabled user check নেই** — `SELECT ... WHERE u.id=$1`-এ status/active filter নেই।
   - Verify needed: `users` table-এ status column আছে কিনা; থাকলে deactivated user-ও token পাবে।
7. **Degraded-auth fallback-এ stale permission (middleware/auth.js:257-272)**
   - DB down থাকলে 10-min cache / token-claim দিয়ে auth চলতে থাকে — revoke বিলম্বিত হয়।
   - Tradeoff হিসেবে acceptable, কিন্তু высок-privilege action (billing/finalize) degraded mode-এ block করা উচিত।
8. **DB SSL `rejectUnauthorized:false` (utilities/db.js:41-44)** — internet-এর উপর DB হলে MITM risk।
   - Fix: proper CA cert দিয়ে `rejectUnauthorized:true`।
9. **Master Admin hardcoded bypass `SN-01` (permissionRegistry.js:95,110-113)**
   - ওই employee_id কখনো reassign হলে full bypass। Fix: role-based + audit alert।
10. **`Admin` role = full `all_access` (permissionRegistry.js:143-147)** — Super Admin-এর সমান।
    Least-privilege ভঙ্গ; Fix: Admin-এর scope সীমিত করা।
11. **Rate limit শুধু `/login`-এ (routes/auth.js:20-28)** — `/refresh`, `/change-password`-এ নেই।
    + in-memory store, PM2 2 instance → effective limit 2x। Fix: সব auth route-এ limiter + shared store (Redis/DB)।
12. **Upload fileFilter শুধু MIME দেখে (uploadMiddleware.js:23-27)** — client-controlled header spoof সম্ভব।
    Mitigation: sharp দিয়ে webp re-encode করা হয় (ভালো), কিন্তু route-level auth আছে কিনা Batch-3-এ verify করতে হবে।
13. **Audit IP spoofable (auditLogger.js:70-76)** — `X-Forwarded-For`-এর প্রথম অংশ নেয়।
    Fix: `req.ip` (trust proxy loopback) ব্যবহার করা।
14. **JWT secret-এর strength check নেই (authSecret.js:1-3, config/env.js:10)**
    শুধু exists check; short/weak secret হলে brute-force। Fix: startup-এ minimum 32 bytes check + exit।

### 🟢 LOW / INFO (ভালো দিক + ছোট নোট)

- CORS exact-allowlist, no wildcard — **excellent** (config/cors.js:39-44)।
- `trust proxy: loopback` — সঠিক (server/index.js:62-63)।
- Helmet CSP + HSTS, API no-store cache, uploads nosniff+attachment (middleware/index.js) — ভালো।
  - Note: CSP-তে `unsafe-inline`/`unsafe-eval` আছে (React-এর জন্য) — XSS হলে পুরো সুরক্ষা দেবে না; body-token (H2) সরালে risk কমবে।
  - Note: body limit 20mb বড় — file upload multer 5MB cap দিয়ে covered, কিন্তু JSON 20mb DoS surface; কমিয়ে 1-2mb করা যায়।
- `/uploads` static দুই জায়গায় mount (server/index.js:146 + middleware/index.js:58) — index.js-এরটায় nosniff/attachment নেই; একটা রাখা উচিত (hardened version)।
- Health endpoint-এ pid/port/db-name/pool count (server/index.js:109-142) — info disclosure (low); prod-এ minimal রাখা।
- Login identifier normalization + generic "Invalid login credentials" — **ভালো** (user enumeration রোধ)।
- Plaintext password auto-upgrade to bcrypt — **ভালো** (authController.js:93-99)।
- `token_version` on password change — **ভালো**।
- Auth cache max 1000 + TTL — DoS-safe।
- `.gitignore` সঠিকভাবে `.env`, `secrets/`, `*.sql`, `tmp_*/check_*/test_*` ignore করে; secret tracked নেই (verified `git ls-files`)।

## Batch-2 Findings (2026-09-15)

### 🔴 HIGH

15. **Reseller `partner-sheets/webhook` no rate-limit (routes/index.js:8 / resellerRoutes.js:8 / sheets.js)**
    - `POST /api/resellers/partner-sheets/webhook` — DB query-র আগেই `router.use(authMiddleware)`-এর **আগে** mount, তাই public।
    - Auth শুধু `X-Webhook-Token` header; no rate-limit → brute-force token guessing + DB write (`partner_sheet_snapshots` upsert)।
    - Fix: webhook-এ strict rate-limit (e.g. 10/min) + audit log + token rotation guidance।

### 🟡 MEDIUM

16. **Partner auth `SameSite=lax` vs office `strict` (middleware/partnerAuth.js:17)**
    - Office cookie `SameSite=strict`, partner `lax` — cross-site POST থেকে partner session CSRF-প্রবণ।
    - Fix: `lax` ঠিক আছে UX-এর জন্য, কিন্তু state-changing routes-এ CSRF token / Origin check যোগ করা।

17. **SMS `logSms` silent catch (utilities/smsService.js:68-75)**
    - `catch {}` — DB fail হলে চুপচাপ গিলে ফেলে, audit trail হারায়।
    - Fix: at least `console.error` + retry।

18. **`reportGenerator.js` file write path**
    - `reconciliation_${resellerId}_${month}.pdf` → `server/reports/` — `resellerId` numeric, month `YYYY-MM-DD` থেকে, traversal নেই, কিন্তু directory `recursive:true` দিয়ে তৈরি হয়। Low risk, কিন্তু `reports/` public কিনা verify করতে হবে (info disclosure)।

19. **`auditLogger.js` GET-success skip (auditLogger.js:189)**
    - Successful GET/HEAD log করা হয় না — data exfiltration (IDOR দিয়ে) ধরা পড়বে না।
    - Tradeoff: volume বাঁচায়; high-sensitivity GET (audit-logs, reports) ইতিমধ্যে skip আলাদা handle — ঠিক আছে কিন্তু সচেতন থাকা দরকার।

20. **Public employee profile cache without auth (controllers/publicController.js)**
    - `GET /api/public/employees/:employee_id` — no auth, rate-limit 30/min/IP + 5-min cache। ID enumeration সম্ভব (`SN-XX` brute force), কিন্তু data public-approved (name/designation/joining_date) — PII minimal; phone/email expose করে না — **ভালো**।
    - Note: `employee_id` regex `^[A-Z0-9\-]+$` + `UPPER()` — injection নেই।

21. **Partner login generic error (partner/authController.js:46-48)** — **ভালো** (enumeration রোধ), rate-limit 5/15min আছে — Batch-1-এর login-এর সাথে consistent।

22. **`xlsxGuard.js` — prototype pollution + row cap mitigation (xlsxGuard.js) — ভালো**
    - 5000 row cap, extension+MIME allowlist, `__proto__` strip — known SheetJS CVEs (CVE-2023-30533) mitigate করে।

23. **`whatsappWorkerQueue.js` — retry storm fixed (whatsappWorkerQueue.js:121-151)**
    - `MAX_JOB_ATTEMPTS=5`, `reclaimStaleJobs` — ভালো। আগের infinite retry bug fix হয়েছে।

24. **`reconciliationLock.js` fail-closed (reconciliationLock.js:52-62)** — **excellent** — lock check error হলে write block করে।

25. **Reseller routes permission granularity (routes/resellerRoutes.js)**
    - `resellers/:id/rate-change` শুধু `reseller.profile` চায়; `financial-audit-logs` multiple perms allow — IDOR risk low কারণ controller-এ `resellerId` validate + permission check আছে, কিন্তু Batch-4-এ প্রতিটা controller-এ IDOR verify করতে হবে।

26. **Partner/public rateLimiter memory-only (publicRoutes.js, partnerRoutes.js)**
    - In-memory Map, PM2 2 instance → effective 2x limit। Acceptable for public, কিন্তু Batch-1 finding #11-এর মতো shared store হলে ভালো।

### 🟢 GOOD (Batch-2 positive)

- `partnerAuth` — `status !== active` হলে 403, token type check (`type === partner`), separate cookie `partner_token` — realm isolation ভালো।
- `partnerAuth` token reuse of office secret ঠিক আছে, কারণ `type` field দিয়ে cross-realm reject করা হয়।
- `resellerFinancialAudit` — sensitive keys `[REDACTED]`, IP via `req.ip` fallback (XFF second) — Batch-1 #13-এর fix pattern follow করে।
- `billingReconciliation` — `approved` reconciliation re-initiate block (B3 fix), `FOR UPDATE` lock — ভালো।
- `channelProductHelpers` + `partnerAdvanceManager` — সব query parameterized, input validate (`advanceAmount>0`, `validTypes` allowlist)।

## Batch-3 Findings (2026-09-15)

### 🔴 HIGH — নেই (এই ব্যাচে critical bypass পাওয়া যায়নি)

### 🟡 MEDIUM

27. **Employee upload — raw diskStorage, no re-encode (routes/employeeRoutes.js:12-52)**
    - `uploadMiddleware.js` (memory+sharp webp re-encode) নয়, `diskStorage` সরাসরি disk-এ লেখে। MIME শুধু client header, magic-byte check নেই।
    - Mitigation: extension allowlist থেকে (`extByMime`) — ভালো, কিন্তু GIF polyglot / double-extension bypass সম্ভব। Static mount `nosniff+attachment` backstop আছে, তবে হার্ডেন করতে `uploadMiddleware` pattern (memory+sharp) reused করা উচিত।
    - `GET /employees` auth-only, কোনো per-permission gate নেই — সব authenticated user 500 জন পর্যন্ত dump পায় (phone/email সহ)। `getEmployees` PII masking করে (NID/address null for non-managers) — ভালো, কিন্তু phone/email এখনো open। Intentional হলে OK, নইলে `employees.view` gate যোগ করুন।

28. **Profile IDOR — `GET /api/profile/:id` any user any profile (controllers/profileController.js:35, routes/profileRoutes.js:10)**
    - শুধু `auth` — কোনো `requirePermission` নেই। যেকোনো Staff অন্যের পুরো profile + leave history দেখতে পারে। NID/address masking আছে `employeeController.getEmployeeById`-এ, কিন্তু `profileController` তা করে না — পুরো `SELECT *` row ফেরত দেয় (NID, address সহ — শুধু password delete)।
    - Fix: `profileController` ও `employeeController` এর মতো NID/address masking + `isOwnProfile || users.edit.any` check।

29. **Leave quota bypass — holiday monthly cap শুধু advisory (leaveSubmissionController.js:130-132)**
    - `if ((usedMonth+reqDays) > allowedThisMonth) console.warn — Allowing` — monthly accumulation cap enforce হয় না, শুধু yearly 12-day cap enforce হয়। Business logic hole, security না হলেও abuse vector।

30. **Leave overlap query race (leaveSubmissionController.js:68-76)**
    - Overlap check SELECT + পরে INSERT — concurrent double-submit এ TOCTOU race, দুটো overlap leave ঢুকতে পারে। Fix: DB exclusion constraint বা `SELECT ... FOR UPDATE` on user range।

31. **Permission update — `user_id` unvalidated (permissionController.js:21)**
    - `user_id` integer কিনা check নেই, parameterized তাই injection নেই, কিন্তু non-existent user-এ silent success। `roleController.assignRoleToUser` এ 404 fix করা হয়েছে, এখানে নেই।

### 🟢 LOW / GOOD

- `employeeController` privilege separation **excellent**: self vs manager, role/status/employee_id শুধু `users.manage`, non-manager অন্যের password set করতে পারে না, `token_version` bump on password change।
- `addEmployee` always bcrypt (S2), duplicate employee_id 409, `MIN_PASSWORD_LEN` check।
- `toggleEmployeeStatus` self-toggle block + 403 unless `users.manage`।
- `getEmployeeById` vs `getEmployees` — উভয়ে NID/address masking consistent (profileController বাদে)।
- `leaveController` — `status` allowlist (`Approved/Rejected/Pending`), all queries parameterized, `group_id` branching parametrized, no SQLi।
- `roleController` — duplicate name check, assigned-role delete block, `syncRolePermissions` parameterized `jsonb_each`, transaction BEGIN/COMMIT।
- `menuController` — input validation (menu_name length, sort_order numeric, parent_id/id numeric), super-admin-only, all parameterized।
- `sidebarController` — Cache-Control no-store, permission filter per menu, HR legacy links filtered — ভালো।

## Batch-4 Findings (2026-09-15)

### 🔴 HIGH — নেই (critical SQLi/auth bypass নেই — সব query parameterized)

### 🟡 MEDIUM

32. **`addBillingLog` idempotency race (reseller/billing.js:41-49)** — SELECT then INSERT without lock/unique constraint. Concurrent retry একই `idempotency_key` দিয়ে duplicate billing row তৈরি করতে পারে। Fix: `billing_logs.idempotency_key` এ UNIQUE constraint + `ON CONFLICT DO NOTHING`।

33. **`getBillingLogs` / `getFinancialAuditLogs` unbounded pagination (billing.js:129-152, 317-367)** — `limit` param directly `parseInt(limit)` without cap (e.g. `?limit=1000000`) → full table scan + DoS. Fix: `Math.min(limit, 200)` cap; same for `offset`.

34. **`channelPartnerBillingRoutes.js` dead file but `requirePermission` is NO-OP (channelPartnerBillingRoutes.js:21-25)** — `requirePermission` always `next()`, never checks `req.user.permissions`. File `routes/index.js`-এ mount-ই হয় না (dead code) — বর্তমানে exploit নেই, কিন্তু ভবিষ্যতে কেউ mount করলে full auth bypass হবে। Fix: file delete বা real `checkPermission` import।

35. **`checkReconciliationLock` order — permission check after lock (channelPartnerRoutes.js:73-78, 122-133)** — auth আছে, কিন্তু `canFinancials` lock-এর পরে. Unprivileged user lock status probe করতে পারে (approved month জানা). Fix: `canFinancials` আগে, lock পরে। Impact low।

36. **Invoice email spam / no rate-limit (reseller/invoice.js:329-493, resellerRoutes.js:35-37)** — `POST /invoice/by-bill/:billId/send-email` শুধু `billing.invoice.*` permission, no rate-limit → spam / email bombing + SMTP cost. Fix: per-IP/per-bill limit (e.g. 3/min) + audit log।

37. **Bulk advances `recordBulkAdvances` — array size uncapped (channelPartnerRoutes.js:232-262 + partner routes)** — `advances` array length check শুধু `length===0`, max নেই → 10k-item payload → DB transaction DoS। Fix: max 200 cap।

### 🟢 GOOD

- সব reseller/channel SQL parameterized — injection নেই (LIKE search `ILIKE $X` with `%search%` param)।
- `finalizeResellerBill` + `BillingReconciliation.initiate` — `SELECT ... FOR UPDATE` serialize, duplicate-bill check, parameterized।
- `updateReseller` hash-replay reject (`^\$2[aby]\$` → 400), `parseAmount` sanitization, `COALESCE` partial update।
- `channelPartner` user/product imports — `xlsxGuard.openFirstSheet` + `sanitizeRows` + 5000 row cap reused।
- `invoice.js` SMTP creds env-only, `getDhakaMonthYm` timezone-safe, `fn_reseller_previous_due()` single source।
- `getMonthlySummary` chunked concurrency (5 at a time) — pool exhaustion fix।

## Batch-5 Findings (2026-09-15)

### 🔴 HIGH — নেই (critical bypass নেই)

### 🟡 MEDIUM

38. **SMS portal no rate-limit (supportController.js:656-668, routes/supportRoutes.js:29)** — `POST /api/support/send-sms` শুধু `support.ticket.create` permission, no rate-limit. Attacker (compromised support account) দ্রুত bulk SMS পাঠিয়ে cost bomb + customer spam. `sendSmsPortal` + `updateTicket` auto-SMS উভয়ই uncapped। Fix: 10/min per user + daily cap।

39. **Mikrotik sync SSRF surface (mikrotikSupportService.js:67-78, routerosApiClient.js)** — `device.baseUrl` / `device.host` env/enc-file থেকে — trusted admin input হলেও validation নেই (private IP range, e.g. `http://169.254.169.254/`). `getDevices()` শুধু `host` truthy check করে, URL validate করে না। Fix: allowlist `10./192.168./172.16.` private ranges + deny cloud metadata IP `169.254.169.254`, validate URL scheme `https`।

40. **PartnerOnboarding upload originalname in filename (partnerOnboardingController.js:19-23)** — `String(file.originalname).replace(/[^a-zA-Z0-9._-]/g,'_')` sanitized কিন্তু `..` → `__` হয়ে যায়, traversal নেই — OK. কিন্তু multer `fileFilter` শুধু `mimetype.startsWith('image/')` — magic-byte check নেই। Mitigation: `uploads/partner_onboarding` not served as executable (need verify mount), + safePhotoAbsPath `basename` + `resolve` check আছে — **good**।

### 🟢 GOOD

- Support routes সব `auth` + `requirePermission`/`requireAnyPermission` — missing auth নেই।
- `supportController` — `escapeLike` + `ESCAPE '\\'` সব ILIKE-এ, all queries parameterized, `isValidDate` 400, `limit` capped 200, `allowedStatuses`/`ALLOWED_*` allowlist, `status` transition map + terminal guard `FOR UPDATE` — **excellent hardening**।
- TicketNo `SUP-YYYYMMDD-XXXX` — `support_ticket_counters` atomic per-day `INSERT ... ON CONFLICT DO UPDATE SET last_seq+1` with `FOR UPDATE` implicit — race-free.
- `assigned_to` FK scope `active` + tech regex `~* 'tec.*(ician|itian|nician)'` — privilege escalation নেই।
- WhatsApp worker `requireWorkerApiKey` — `crypto.timingSafeEqual` on SHA256 digests, length-constant, 503 when not configured — **excellent**.
- Mikrotik device config `aes-256-gcm` encrypted `secrets/mikrotik_support_devices.enc.json`, key `SHA256(JWT_SECRET)` — at-rest protection ভালো।

## Batch-6 Findings (2026-09-15)

### 🔴 HIGH — নেই

### 🟡 MEDIUM

41. **PO status arbitrary value (procurementController.js:134-157)** — `updatePOStatus` শুধু `status` truthy check, allowlist নেই। Attacker `status='paid'` বা যেকোনো string সেট করতে পারে → financial workflow bypass। Fix: `['pending','approved','rejected','ordered','received','cancelled']` allowlist।

42. **Phone directory search wildcard (phoneDirectoryController.js:16-22)** — `search` সরাসরি `%search%` param — parameterized তাই SQLi নেই, কিন্তু `%`/`_` escape নেই → wildcard abuse (slow full scan)। Fix: `escapeLike` + `ESCAPE '\\'`। Minor।

43. **Phone directory pagination uncapped (phoneDirectoryController.js:8-10)** — `page`/`limit` raw `parseInt`, no cap/negative check (`?limit=999999` / `?page=-5` → full dump)। Fix: cap 100 + `Math.max(1,…)`।

44. **`getUsersForDropdown` unrestricted join (phoneDirectoryController.js:173)** — `users` full list (`id, full_name, designation, employee_id`) শুধু `users.manage` gate — route ঠিক আছে, কিন্তু `addPhone/updatePhone` এ `assign_to` FK validate নেই → orphan `assign_to` ID insert সম্ভব। Fix: `SELECT id FROM users WHERE id=$1` check।

### 🟢 GOOD

- `auditLogController` + `systemLogController` — limit capped 200, parameterized, `auditLogRoutes` super-admin + permission double-gate, `systemLog` error stack শুধু super-admin দেখে — **ভালো**।
- `auditVerificationController` — সব DB function call (`verify_reconciliation_snapshot`, `full_financial_integrity_check`) parameterized; `getAuditLog` limit `parseInt` + param — OK।
- `assetManagementRoutes` — read `assets.view|manage`, write `assets.manage` — consistent; controller-এও `requireAssetAccess` defense-in-depth।
- `procurementController` — transaction BEGIN/COMMIT, `created_by = req.user.id`, server-side `totalAmount`, `poNumber = PO-Date.now()` unique।
- `phoneDirectoryRoutes` — read `phone_directory.view|users.manage`, write `users.manage` — consistent।
- `approvalController.getApprovalData` — owner vs `leave.approvals.view` check; **public letter** `purpose` + `approval_letter_id` binding + 30d expiry signed JWT — **excellent**।
- `reportController`, `calendarController`, `myLeaves`, `userDashboard`, `adminDashboard` — সব parameterized + permission check (`reports.view`, `leave.manage` scope, legacy-admin guard)।
- `terminationLetterController` — `created_by = req.user.id` scope (own letters only) — IDOR-safe।

## Batch-7 Findings (2026-09-15)

### 🔴 HIGH

45. **Legacy `speednetkhulna.com/proxy.php` public API proxy without hardening (speednetkhulna.com/proxy.php)**
    - `ops/proxy.php` (hardened, `..`/control-char reject, XFF strip, fixed 127.0.0.1 upstreams) vs এই legacy copy: path validation নেই, সব header blind forward (XFF spoof), single backend `:5000` only, `CURLOPT_FOLLOWLOCATION=true` (redirect to internal?), `display_errors=1` + `curl_error()` detail client-এ।
    - কোন domain root-এ live আছে verify করতে হবে; live হলে `ops/proxy.php` দিয়ে replace করুন বা delete।

### 🟡 MEDIUM

46. **`desk_data.php` generic error হলেও `email` expose (speednetkhulna.com/desk_data.php)** — prepared statement + `htmlspecialchars` ভালো, DB creds env/outside-docroot — ভালো। কিন্তু `id` enumeration করে যেকোনো desk-এর `email` পাওয়া যায় — public QR use-case হলে acceptable, নইলে rate-limit/captcha।

47. **Deploy webhook no rate-limit (ops/deploy_webhook.php:40-54)** — `X-Deploy-Token` `hash_equals` + POST-only + lock 120s — ভালো। কিন্তু failed-attempt rate-limit নেই → token brute-force। Fix: fail2ban / 5-fail lockout, secret rotation schedule।

48. **whatsapp-worker body limit 20mb (whatsapp-worker/server.js:90)** — worker loopback-bind + API-key, কিন্তু 20mb JSON DoS surface। Fix: 1mb cap।

### 🟢 GOOD

- `ops/proxy.php` — `..`/control-char reject, XFF/XFH strip + REMOTE_ADDR assert, fixed localhost upstreams (SSRF নেই), `FOLLOWLOCATION=false`, hop-by-hop strip, self-heal lock 30s + `escapeshellarg` — **excellent**।
- `deploy_webhook.php` — secret env/file outside docroot, POST+header-only (query-string না), `hash_equals`, concurrent-deploy lock, output কখনো HTTP-তে echo না (server-side log only) — **excellent**।
- `.htaccess` (both) — HTTPS force, `-Indexes`, `ServerSignature Off`, `X-Powered-By` unset, HSTS+CSP+nosniff+SAMEORIGIN, html no-store, `/api/*` → proxy — **excellent**।
- `ecosystem.config.js` — fork 2 instance, `max_memory_restart 512M`, `STRICT_DB_TARGET=true`, TZ pin — ভালো।
- `api_wrapper.sh` — `.env` source করে (`set -a`) — file permission 600 রাখা দরকার (verify)।
- `whatsapp-worker` — API-key ছাড়া prod boot refuse, loopback bind default, CORS exact-match (startsWith না — I8 fix), timingSafeEqual — **excellent**।

## Batch-8 Findings (2026-09-15)

### 🔴 HIGH — নেই

### 🟡 MEDIUM

49. **ID-card print `document.write` + `innerHTML` XSS (EmployeeQRModal.jsx:64-106)** — ✅ FIXED: `escapeHtml()` helper for `employee.full_name` in `<title>`, `cloneNode(true)` + `appendChild` দিয়ে `${printContent.innerHTML}` replace করা হয়েছে। Client `vite build` PASS।

### 🟢 LOW / GOOD

- Token storage **excellent**: `authService` + `axiosConfig` + `PrivateRoute` — কোথাও `setItem("token")` নেই, শুধু migration cleanup `removeItem`; auth httpOnly cookie + `withCredentials:true`, Bearer header removed — XSS-এ token চুরি সম্ভব না।
- `dangerouslySetInnerHTML` 2 জায়গা — দুটোই static CSS string (Profile.jsx:760, CPCommissionInvoiceModal.jsx:57), user input নেই — safe।
- `eval(` grep — কোনো match নেই।
- `VITE_*` — শুধু `VITE_API_URL` (public base URL), কোনো secret নেই — safe।
- `ImportModal` client 5MB/5000-row guard + proto-strip, server `xlsxGuard` re-validate — defense-in-depth ভালো। তবে client `XLSX.read` vulnerable version-এ parse করে (ReDoS) — 5MB cap থাকায় blast radius সীমিত।
- `PrivateRoute` client-side gate শুধু UX — real auth server 401 → redirect। `expiresAt` localStorage spoof করলে শুধু নিজের UI, API data পাবে না — safe by design।
- 401 auto-redirect `_skipAuthRedirect` opt-out আছে — login-page loop safe।

## Batch-9 Findings (2026-09-15) — FINAL SWEEP

### 🔴 HIGH — 1টা (verify needed, server-side)

50. **`change_me_production_jwt` — placeholder না real secret? (tmp_gen_token_prod.js:2, tmp_test_ananna*.js, test_prod_sms2.js, gen_local.js)**
    - 7টা one-off script-এ hardcoded `secret='change_me_production_jwt'` দিয়ে Super Admin/HR JWT forge করা হয় (`jwt.sign({id:1, role:'Super Admin'...})`)।
    - Local `secrets/.env.production` ফাইলে JWT line পাওয়া যায়নি (file missing বা অন্য path) — তাই confirm করা যায়নি production secret আসলে কী।
    - **যদি** production `JWT_SECRET` এই string হয় →任何人 disk/server access পেলেই 7-day Super Admin token বানাতে পারবে (CRITICAL forgery)।
    - Fix/verify: server-এ `echo ${#JWT_SECRET}` (length only) + `grep change_me` — deploy script-এ (`deploy_all_full.ps1:267-268`) placeholder guard আছে, কিন্তু guard শুধু deploy-time; running server-এর secret verify করতে হবে। One-off `tmp_*` scripts server থেকে delete করুন।

### 🟡 MEDIUM

51. **One-off scripts-এ server path + test PII (tmp_test_api.js, tmp_demo_insert.js)** — `/home/speeuvmq/...` absolute path + fake NID/mobile (`1234567890`, `01744...`) — real secret নেই, কিন্তু server layout disclose করে। gitignored — safe, তবু cleanup 권장।

### 🟢 GOOD — hygiene verified

- `git check-ignore`: 37 one-off + `.env`/`deploy.env`/`user_phone*.txt`/`*.sql` সব ignored — **কোনোটা tracked না**।
- `git ls-files`: কোনো `.sql`/`.txt`/`.env` tracked নেই (শুধু public `.well-known/security.txt`, `robots.txt`)।
- `secrets-scan.yml` CI: tracked one-off paths + `PGPASSWORD`/`PRIVATE KEY` shapes block করে — **active**।
- `pre-commit` hook: staged secrets/internal patterns block — **exists** (install করা আছে কিনা `ls .git/hooks/` দিয়ে verify করবেন)।
- Deploy placeholder guard (`change_me` → `ERR:JWT_PLACEHOLDER`) — **exists**।

## Batch-10: Production Server Verify (2026-09-15, 103.122.91.254 / user `officemgt`)

এবারের deployment: `/home/officemgt/office_app` (আগের `speeuvmq` না — নতুন user)।

### Server Status
- PM2: `office-api-a` + `office-api-b` both **online** (26h uptime)।
- Health: `127.0.0.1:5002` → 200, `127.0.0.1:5003` → 200 (repo-র ecosystem-এ PORT 5000/5001 লেখা কিন্তু production `.env` override-এ 5002/5003 — deploy config mismatch, কাজ করছে কিন্তু নোট করুন)।
- `https://office.speednetkhulna.com/` → 200 (live)।
- App functional — আজই auth logs (10:45)।

### 🔴 HIGH — NEW (verify done, live exposure)

52. **PostgreSQL `0.0.0.0:5432` internet-exposed** — `ss -tln` দেখায় `5432 0.0.0.0:5432`, ufw **নেই**, এবং external `Test-NetConnection 103.122.91.254:5432` → **True** (internet থেকে reachable)। Browse port attack surface বাড়ান। Fix (Owner approval লাগবে):
    - `pg_hba.conf` + `listen_addresses='127.0.0.1'` (অথবা VPN IP) → Postgres restart।
    - অথবা ufw install: `sudo apt install ufw && sudo ufw allow OpenSSH && sudo ufw allow 80,443,5002,5003/tcp && sudo ufw enable` (5432 বাদ)।

### ✅ Resolved (server verify)

- **#50 JWT_SECRET** → `grep -c change_me` = **0**; length = **64** — production secret strong। `tmp_*`/`test_*`/`gen_local.js` old server path-এও নেই। **এখন ধরে নিতে হবে #50 মিটgat।**
- **#45 Legacy proxy** → `curl https://speednetkhulna.com/proxy.php` → **503** (dead, removed)। #45 resolved।

## Deploy Log (2026-09-15) — commit 2289ed6 push + server deploy

- Local: `git add -A` (57 files, scanned: নো secret shapes) → commit `2289ed6` → `git push origin main` OK।
- Server (103.122.91.254, user `officemgt`): no `.git` — `git archive HEAD` → SFTP upload → extract → code copy (server/ ops/ whatsapp-worker/ client/src/ client/public/ docs/ ecosystem.config.js)।
- `server/.env` + `secrets/` + `uploads/` + `logs/` **untouched** (verify করা হয়েছে tarball-এ নাই)।
- `npm ci --omit=dev` (359 packages) + `client/dist` rebuild + `pm2 reload`।
- **⚠️ Port mismatch caught & fixed:** repo `ecosystem.config.js` says PORT 5000/5001, কিন্তু এই server-এর nginx upstream `office_backend` → `127.0.0.1:5002`/`5003`। Reload-এ app 5000/5001-এ বসে nginx ভেঙেছিল (site 000)। Fix: server-এ ecosystem-এর PORT `5002`/`5003` করা হয়েছে → reload → 5002/5003 200 + external site 200।
- **যা memo রাখবেন:** এখান থেকে deploy করলে ecosystem.config.js-এর PORT server-wise edit লাগবে (repo-তে 5000/5001, nginx-এ 5002/5003)। Git-ভিত্তিক auto-deploy (deploy_webhook.php) এই server-এ set up নেই।

## Verify-pending (server-side, Owner-এর জন্য)

- [ ] Finding #50: production `JWT_SECRET` length + `change_me` check (server-এ)।
- [ ] Finding #45: legacy `speednetkhulna.com/proxy.php` live কিনা।
- [ ] Finding #6: `users.status` column + auth active check (DB schema)।
- [ ] `v_effective_user_permissions` deny-override (migrations review)।
- [ ] `.git/hooks/pre-commit` installed কিনা (`ls .git/hooks/`)।

## Scoreboard (মোট 51 findings, 9 batches)

| Severity | Count | IDs |
|---|---|---|
| 🔴 HIGH | 7 | #1 logout-invalidate, #2 body-token, #3 plaintext-creds, #15 webhook-nolimit, #45 legacy-proxy, #50 jwt-placeholder-verify, #52 pg-exposed |
| 🟡 MEDIUM | 41 | #4–#14, #16–#44, #46–#49, #51 |
| 🟢 GOOD | — | প্রতি ব্যাচে documented hardening |

## Fix Progress (2026-09-15)

| ID | Status | Changed |
|---|---|---|
| #1 logout-invalidate | ✅ FIXED | `server/controllers/authController.js:353` — logout now `async`, bumps `token_version` (COALESCE+1) so all outstanding JWTs die instantly, then clears cookie; DB fail-safe (continues anyway) |
| #2 body-token | ✅ FIXED | `authController.js` — `token` removed from login + refresh response bodies (client already cookie-only, verified `authService.js` doesn't read `response.data.token`) |
| #4 password-min (MEDIUM) | ✅ FIXED | `authController.js:211` min 4→8 + `client/src/pages/Profile.jsx:690` `minLength={4}`→`{8}` |
| #15 webhook-nolimit | ✅ FIXED | `server/routes/resellerRoutes.js:9` — `webhookLimiter` (10/min per IP); `server/controllers/reseller/sheets.js:114` — `crypto.timingSafeEqual` token check (constant-time, prevents token oracle) |
| #45 legacy-proxy | ⏳ verify needed | server-side `curl -sI https://speednetkhulna.com/proxy.php` |
| #50 jwt-placeholder | ⏳ verify needed | server-side `echo ${#JWT_SECRET}; grep -c change_me`; delete all `tmp_*`/`test_*` one-off scripts from server |
| #49 ID-card print XSS (MEDIUM) | ✅ FIXED | `client/src/components/EmployeeQRModal.jsx` — `escapeHtml()` for title, `cloneNode(true)` + `appendChild` replacing `innerHTML`; client build PASS |
| #1/#2/#4/#15 | ✅ syntax verified | `node --check` all 4 files — PASS (no lint/test configured in repo) |

> পরের ধাপ: Owner চাইলে #49 (XSS) patch + remaining verify items, তারপর MEDIUM batch-wise fix।
