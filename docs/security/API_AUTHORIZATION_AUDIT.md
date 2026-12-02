# API Authorization, Business Logic & File Exposure Audit (Phases 2–5 & 7)

**Scope:** All 465 route definitions across 51 Express route modules (`server/routes/*.js`), `/iclock/*` biometric push endpoints, Web SPA (`client`, `client-partner`), Mobile client (`technician-app`), WhatsApp Worker (`whatsapp-worker`), live non-PII RBAC state (`v_effective_user_permissions` in `office_db`), and package/CI-CD supply chain.

---

## 1. Authentication, Session & Password Architecture (Phase 2 Summary)

| Control | Implementation Status (Verified on `main` @ `54f022c`) | Verdict |
|---|---|---|
| **Password Storage** | `bcrypt` cost 10 enforced in login & password-change (`authController.js:219,271`, `partner/authController.js:75`). Live DB confirms **90/90** users and **39/39** resellers use `$2*` bcrypt hashes (`0` plaintext logins accepted). | **Strong** |
| **JWT Verification** | `HS256` explicitly pinned in `auth.js:148` & `partnerAuth.js:227`; `JWT_SECRET` & `SESSION_SECRET` are 128-char env secrets; `authController.js:253` uses 12h web session cookies by default or 7d persistent opt-in (`keepSignedIn`), with 30d hard `session_start` cap. | **Strong** |
| **Session Revocation** | `token_version` bumped on logout, password change, role save (`roleController.js:129`), and permission update (`permissionController.js:96`). `auth.js:185-202,241-250` checks `token_version` & `status` against PostgreSQL on every request (even cached `GET`s!). | **Strong** |
| **Brute-Force & Enumeration** | PostgreSQL `LoginRateStore` enforces **5 fails / 15 min per account** and **60 fails / 15 min per IP** (`routes/auth.js`, `partnerRoutes.js`); inactive accounts return identical generic `401` messages. | **Strong** |
| **CSRF / Cookie Flags** | Staff cookie `token` is `HttpOnly`, `SameSite=Strict` (`authController.js:200`), partner `partner_token` is `SameSite=Lax` (`partnerAuth.js:183`); **HOWEVER** `.env.production` sets **`COOKIE_SECURE=false`** and **`ALLOW_INSECURE_PARTNER_IP=true`**, dropping the `Secure` attribute on HTTP (`RT-A-03`). | **Weakened by HTTP** |
| **Password Recovery** | Online self-reset disabled (`ForgotPassword.jsx` directs staff to IT/Admin; partner portal has no reset form), preventing reset-token/OTP flaws. | **Low Attack Surface** |
| **Password Policy & MFA** | Min 8 chars only (`authController.js:225`, `partner/settingsController.js:35`), zero complexity/dictionary enforcement, and **no MFA** for Super Admin (`SN-01`), Admin, or Partners (`RT-C-02`). | **Gap** |
| **Privilege Baseline (Live DB)** | **74 active staff** (`8` `all_access` [1 Super Admin, 7 Admin]; `66` non-`all_access` [31 Tech, 20 Staff, 9 NOC, 5 Manager, 1 HR]; `0` legacy `role_id IS NULL`; `349` `user_permission_overrides`). | **Verified** |

---

## 2. Verification of the 8 Priority Source-Code Concerns

| # | Previously Reported Concern | Current Status on `main` (`54f022c`) & Live DB | Finding ID |
|---|---|---|---|
| 1 | Role permission assignment & `all_access` escalation | **Split:** `roleController.js` (`36f9548`) now blocks non-`all_access` actors from granting/editing `all_access` roles/holders. **Bypass remains open** in `POST /api/permissions/update` (`permissionController.js`), which lets any `permissions.manage` holder (**`1`** non-`all_access` active user) grant `all_access` -> `system.all_access`. | **`RT-B-01`** |
| 2 | Billing logs accessible via `reseller.list` | **REMEDIATED (`36f9548`):** `server/routes/resellerRoutes.js:51-52` removed `reseller.list`; `/billing-logs` requires `billing.logs.view` (`4` non-`all_access` users) and `/financial-audit-logs` requires `billing.logs.view \| audit.system_logs.view`. | **Fixed** |
| 3 | Invoice email sending using view perm & caller-supplied `to_email` | **CONFIRMED VULNERABLE:** `resellerRoutes.js:67,69` uses `billing.invoice.view` / `billing.invoice.static_view` (`3` non-`all_access` users); `invoice.js:435,507` sends to arbitrary `req.body.to_email` + 12MB image snapshot without DB email match or `reseller_financial_audit_logs` entry + 3 `nodemailer` CVEs. | **`RT-B-08`** |
| 4 | WhatsApp QR/session administration via broad permissions | **CONFIRMED VULNERABLE (CRITICAL EXPOSURE):** `whatsappRoutes.js:7-13` accepts `users.manage \| leave.manage \| reports.view` (`6` non-`all_access` users incl. HR). Worse, `supportRoutes.js:135-137` accepts `support.ticket.create \| update \| leave.manage` (**`54` of `74` active non-`all_access` users!**) to view/reconnect/disconnect **both `support` and `leave`** WhatsApp sessions. | **`RT-B-04`** |
| 5 | Internal support comments visible to technicians | **CONFIRMED VULNERABLE:** `supportController.js:576,1680,1771` returns `SELECT c.* FROM support_ticket_comments c` with **zero `is_internal = FALSE` filtering** for `isFieldTechnician` (`31` active Technicians; `51` non-`all_access` `support.ticket.view` users). | **`RT-B-05`** |
| 6 | Cross-office customer search | **CONFIRMED VULNERABLE:** `supportRoutes.js:75` omits `requireSupportOffice`; `supportController.js:56-71` filters only `isFieldTechnician`. All `20` non-tech non-`all_access` `support.ticket.view/create` users (across Corporate + `14` branch staff at Boyra/Gollamari/Sonadanga) can query all org-wide `network_customers`. | **`RT-B-06`** |
| 7 | Global SMS logs exposed via `support.ticket.view` | **CONFIRMED VULNERABLE:** `supportRoutes.js:134` (`GET /sms-logs`) executes `SELECT * FROM sms_logs` globally across all offices for all **`51` non-`all_access` `support.ticket.view` users** (incl. 31 Technicians); `POST /send-sms` (`support.ticket.create`, `20` non-`all_access` users) lacks rate limiting/office scope. | **`RT-B-07`** |
| 8 | Attendance permissions granting biometric device admin / door unlock | **CONFIRMED VULNERABLE:** `attendanceRoutes.js:10` gates `/remote-unlock` (`AC_UNCONDITIONAL_OPEN`), `/devices` CRUD, `/device-command` (`UNLOCK_DOOR`, `REBOOT`, `SYNC_USERS`), and `/adjust` via `requireAnyPermission(['p_manage_leaves'])` (**`6` non-`all_access` active users**). | **`RT-B-03`** |

---

## 3. Authenticated Vulnerabilities (Category B)

### `RT-B-01` — Vertical Privilege Escalation to `system.all_access` via `POST /api/permissions/update`
- **Severity:** **Critical** | **Confidence:** **Confirmed** | **Urgency:** **Immediate (0–24h)**
- **Affected Route & File:** `POST /api/permissions/update` (`server/routes/permissionRoutes.js`), `server/controllers/permissionController.js:20-99`
- **Redacted Exact Evidence:**
  - `permissionController.js:23-25` checks only `resolvePermission(req.user, 'permissions.manage')`.
  - Lines `32,37,43,85-95` map `column` (`"all_access"` or `"system.all_access"`) via `CANONICAL_TO_LEGACY`/`LEGACY_TO_CANONICAL`, insert into `user_permissions` & `user_permission_overrides(effect='allow')`, and bump `token_version`—with **no `actorHasAllAccess(req.user)` guard** and **no target-user Super-Admin/all-access protection** (contrast with hardened `roleController.js:4-41,87-91,143-157`).
  - Live `office_db` confirms **`1` active non-`all_access` user** holds `permissions.manage`.
- **Attacker Prerequisites:** Valid session for any user granted `permissions.manage` (or compromised account holding `permissions.manage`).
- **Attack Scenario:** Authenticated user submits `{ "user_id": <own_id>, "column": "all_access", "value": true }` to `POST /api/permissions/update`, re-logs in (`token_version` bumps), and immediately acquires `system.all_access` across all backend APIs and Super Admin dashboards (`adminDashboardController.js:15`), or denies permissions on existing Super Admin accounts.
- **Realistic Impact:** Complete application & tenant takeover (full financial tampering, user account creation/password resets, door unlock, customer/MikroTik/billing access).
- **Externally Exploitable:** Conditional (requires `permissions.manage` credential or hijacked cookie via `RT-A-03`).
- **Safe Verification Steps:** Create two synthetic test accounts (`perm_mgr` with `permissions.manage` without `all_access`, and `super_target` with `all_access`); verify whether `perm_mgr` receives `403` when requesting `all_access` grant or targeting `super_target`. (Code inspection already confirms `200 Success`.)
- **Recommended Fix:** Import `actorHasAllAccess`, `isSuperAdmin`, and target role-check helpers into `permissionController.js`: reject unless `actorHasAllAccess(req.user)` whenever (a) `column`/`legacyKey`/`canonicalKey` is `all_access` / `system.all_access` / `permissions.manage`, or (b) target `user_id` is `isSuperAdmin` or holds `all_access`; also forbid self-elevation (`Number(user_id) === req.user.id` when granting privileged keys) and write immutable audit logs.
- **Regression Test:** Automated integration test asserting non-`all_access` user with `permissions.manage` receives `403` on `POST /api/permissions/update` for `all_access`, `system.all_access`, or targeting any Super Admin / `all_access` user.

---

### `RT-B-02` — Raw SQL String Interpolation & Unhandled `TypeError` DoS in `GET /api/attendance/raw-logs`
- **Severity:** **High** | **Confidence:** **Confirmed** | **Urgency:** **Immediate (0–48h)**
- **Affected Route & File:** `GET /api/attendance/raw-logs`, `server/controllers/attendanceController.js:138,219`
- **Redacted Exact Evidence:**
  - Line `138`: `const { userId, date, department, deviceSn, search, page = 1, limit = 50 } = req.query;`
  - Line `219`: `${department ? \`AND u.department = '${department.replace(/'/g, "''")}'\` : ''}` interpolated directly into `summaryQuery` (`pool.query(summaryQuery, [targetDate])`).
  - Note `attendanceRoutes.js:10,26` gates `/raw-logs` via `p_manage_leaves` (`6` non-`all_access` active users).
- **Attacker Prerequisites:** Authenticated account with `p_manage_leaves` (`leave.manage`).
- **Attack Scenario:** Calling `?department[]=Engineering` passes an Array from Express query parser; calling `.replace(...)` on an Array throws an unhandled `TypeError` returning `500`. More fundamentally, ad-hoc manual quote escaping (`'...'`) bypasses PostgreSQL bind parameterization (`$N`), violating injection safety invariants if non-standard string/encoding settings ever shift.
- **Realistic Impact:** Route crash / availability degradation and latent SQL injection anti-pattern inside privileged attendance endpoint.
- **Externally Exploitable:** Conditional (requires `leave.manage` credential).
- **Safe Verification Steps:** Inspect line 219; in staging/test environment verify valid vs non-string `department` query input handling.
- **Recommended Fix:** Validate `typeof department === 'string'` and replace string interpolation with parameterized `$2` placeholder in `summaryQuery` (`summaryParams.push(department)`). Audit all other `controllers/` for any template-interpolated `req.query`/`req.body` strings.
- **Regression Test:** Unit/integration test passing SQL metacharacters and query arrays (`?department[]=x`) to `GET /api/attendance/raw-logs`, asserting clean `200`/`400` and literal parameterized query binding.

---

### `RT-B-03` — Physical Door Unlock & Biometric Terminal Administration Over-Scoped Behind `p_manage_leaves`
- **Severity:** **High** | **Confidence:** **Confirmed** | **Urgency:** **Immediate (0–48h)**
- **Affected Routes & File:** `POST /api/attendance/remote-unlock`, `/devices*`, `POST /api/attendance/device-command`, `/daily-summary`, `/monthly-matrix`, `/raw-logs`, `/adjust` (`server/routes/attendanceRoutes.js:10,16-43`)
- **Redacted Exact Evidence:**
  - `attendanceRoutes.js:10`: `const requireAttendanceAdmin = requireAnyPermission(['p_manage_leaves']);`
  - `biometricPushController.js` queues `AC_UNCONDITIONAL_OPEN`, `UNLOCK_DOOR`, `REBOOT`, `SYNC_USERS` commands picked up by physical ZKTeco SenseFace 3A terminals (`3` active devices in `office_db`).
  - Live DB confirms **`6` active non-`all_access` users** (HR / Manager leave approvers) possess `leave.manage` (`p_manage_leaves`).
- **Attacker Prerequisites:** Authenticated user holding leave approval (`p_manage_leaves`).
- **Attack Scenario:** Any HR/leave-approver user (or hijacked HR laptop) sends `POST /api/attendance/remote-unlock` to physically unlock office access doors (`AC_UNCONDITIONAL_OPEN`), reboot ZKTeco terminals, delete devices, or alter attendance punch records (`/adjust`).
- **Realistic Impact:** Unauthorized physical building access, biometric terminal tampering, and attendance record falsification.
- **Externally Exploitable:** Conditional (authenticated `p_manage_leaves` holder -> physical command queued to local terminals).
- **Safe Verification Steps:** Verify permission mappings on `attendanceRoutes.js:10` and `v_effective_user_permissions` non-`all_access` count (`6`). Do NOT send remote unlock/reboot commands to live hardware.
- **Recommended Fix:** Split `p_manage_leaves` cleanly: create explicit permissions `attendance.view`, `attendance.adjust`, `attendance.device.manage`, and `attendance.door.unlock` (`all_access` / designated facility admins only).
- **Regression Test:** Test verifying a leave-approver user with `leave.manage` receives `403` on `/remote-unlock`, `/devices`, `/device-command`, and `/adjust`.

---

### `RT-B-04` — Corporate WhatsApp Session Hijack, QR Exposure & Disconnect Abuse (`54` + `6` Non-All-Access Users)
- **Severity:** **High** | **Confidence:** **Confirmed** | **Urgency:** **Immediate (0–48h)**
- **Affected Routes & Files:**
  - `GET /api/whatsapp/status`, `/qr`, `POST /start`, `/reconnect`, `/stop`, `/test`, `/test-image` (`server/routes/whatsappRoutes.js:7-13`)
  - `GET /api/support/whatsapp/sessions`, `POST /api/support/whatsapp/reconnect`, `/disconnect` (`server/routes/supportRoutes.js:135-137`, `server/controllers/supportController.js:1880-1906`)
- **Redacted Exact Evidence:**
  - `whatsappRoutes.js:7-13` allows `users.manage | leave.manage | reports.view` (`6` non-`all_access` active users, including HR Role[7]).
  - `supportRoutes.js:136-137` allows `support.ticket.create | support.ticket.update | leave.manage` (**`54` of `74` active non-`all_access` users**, covering Technicians, NOC, Staff, Managers!) to queue `ensure_session` or `disconnect_session` on **`session = 'leave'` or `'support'`** (`supportController.js:1889-1905`)!
- **Attacker Prerequisites:** Authenticated account for almost any technical/support/HR user (`54` non-`all_access` staff).
- **Attack Scenario:** Any single disgruntled or compromised field technician unlinks (`POST /api/support/whatsapp/disconnect`) **both** corporate `support` and `leave` WhatsApp numbers, or polls `/api/whatsapp/qr` (if granted `reports.view` / `users.manage`) to pair an attacker-owned WhatsApp account, intercepting or impersonating official Speed Net Khulna customer support & HR approval traffic, or abusing `/test`/`/test-image` as an outbound WhatsApp spam relay.
- **Realistic Impact:** Denial of service to automated WhatsApp notifications/approvals, brand impersonation, and third-party messaging interception.
- **Externally Exploitable:** Conditional (54 active employee accounts).
- **Safe Verification Steps:** Inspect middleware permission arrays on `whatsappRoutes.js` & `supportRoutes.js` and verify DB counts (`6` and `54`). Do NOT disconnect live sessions.
- **Recommended Fix:** Gate all WhatsApp QR/start/stop/reconnect/disconnect/test routes strictly behind dedicated `whatsapp.manage` (or `system.all_access`), remove `support.ticket.*`, `reports.view`, and `leave.manage`, and require explicit audit logging + Super Admin approval for unlinking.
- **Regression Test:** Assert users with `support.ticket.create`, `support.ticket.update`, `leave.manage`, `reports.view`, or `users.manage` (without `whatsapp.manage`) receive `403` across all `/api/whatsapp/*` and `/api/support/whatsapp/*` control routes.

---

### `RT-B-05` — Internal Support Ticket Notes (`is_internal = TRUE`) Leaked to Field Technicians & Ticket Viewers
- **Severity:** **High** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (Week 1)**
- **Affected Routes & File:** `GET /api/support/tickets/:id`, `GET /api/support/tickets/:id/comments`, `GET /api/support/customers/:customerId/comments` (`server/controllers/supportController.js:576-579, 1680-1690, 1771-1778`)
- **Redacted Exact Evidence:**
  - All three queries execute `SELECT c.* ... FROM support_ticket_comments c ...` with **no `AND COALESCE(c.is_internal, FALSE) = FALSE`** clause when `isFieldTechnician(req.user)` (or non-admin) queries comments/timeline.
  - Live `office_db` confirms **`51` active non-`all_access` users** hold `support.ticket.view`, including **`31` active Technicians**.
- **Attacker Prerequisites:** Authenticated Field Technician (assigned to ticket) or support viewer.
- **Attack Scenario:** Supervisors/NOC record sensitive internal notes (billing disputes, fraud flags, staff evaluations, escalation complaints) marked `is_internal = TRUE`. Field technicians view full JSON responses via API (or mobile client inspection) and read all internal comments despite UI hiding or intent.
- **Realistic Impact:** Exposure of confidential internal management/customer-dispute remarks to external/field technicians.
- **Externally Exploitable:** Conditional (authenticated `31` technicians).
- **Safe Verification Steps:** Seed a synthetic ticket with one `is_internal = true` comment and one public comment in test DB; call `GET /api/support/tickets/:id/comments` as a synthetic Technician user.
- **Recommended Fix:** Add a shared helper `canViewInternalSupportNotes(req.user)` (false for `isFieldTechnician(req.user)` and unprivileged roles); filter `AND COALESCE(c.is_internal, FALSE) = FALSE` in SQL across `getTicket`, `listTicketComments`, `listCustomerComments`, and ticket timeline/report queries.
- **Regression Test:** Automated integration test confirming `is_internal = true` comments are omitted from `getTicket`, `listTicketComments`, and `listCustomerComments` for Technicians while returned for Admins/NOC.

---

### `RT-B-06` — Cross-Office Customer Database Extraction via Unscoped `GET /api/support/customers/search`
- **Severity:** **High** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (Week 1)**
- **Affected Route & File:** `GET /api/support/customers/search` (`server/routes/supportRoutes.js:75`, `server/controllers/supportController.js:56-71`)
- **Redacted Exact Evidence:**
  - `supportRoutes.js:75`: omits `requireSupportOffice` (present on sibling routes lines `73-74, 76-90`).
  - `supportController.js:62-69`: applies customer scoping **only** when `isFieldTechnician(req.user)` is true; any other caller holding `support.ticket.view` or `support.ticket.create` searches **all rows in `network_customers`** across every branch office/router (`pppoe_username`, `phone`, `alternate_phones`, `address`, `remote_address`, `comment_raw`, `LIMIT 30` per query).
  - Live `office_db` shows **`20` active non-tech non-`all_access` users** with `support.ticket.view`/`create`, and **`14` active staff** assigned to branch offices (`Boyra Office`: 4, `Gollamari Office`: 5, `Sonadanga Office`: 5).
- **Attacker Prerequisites:** Authenticated branch support/staff/NOC user (`support.ticket.view` or `support.ticket.create`).
- **Attack Scenario:** A branch user at Boyra/Gollamari/Sonadanga (who is intentionally scoped by `requireSupportOffice` on `/tickets`) bypasses branch isolation by calling `GET /api/support/customers/search?q=01` repeatedly (`LIMIT 30` per 2-char prefix/suffix) to exfiltrate the complete ISP subscriber directory (names, PPPoE IDs, phone numbers, home addresses, IPs, notes).
- **Realistic Impact:** Org-wide ISP subscriber PII extraction across branch boundaries (high competitor/poaching risk).
- **Externally Exploitable:** Conditional (authenticated non-tech support/staff user).
- **Safe Verification Steps:** Create synthetic customers mapped to Router/Office A and Office B in test DB; call `/api/support/customers/search` as synthetic Boyra branch staff.
- **Recommended Fix:** Apply `requireSupportOffice` to `/customers/search` and enforce office-to-router scoping (`req.supportOfficeScope`) inside `searchCustomers` (e.g., restrict to `network_customers` on routers belonging to the caller's authorized office(s)), plus add search rate limiting.
- **Regression Test:** Test confirming a branch-scoped user querying `/api/support/customers/search` sees only customers in their office's routers and zero rows from other offices.

---

### `RT-B-07` — Global SMS History Exposed to All `51` Ticket Viewers & Unthrottled SMS Gateway Send
- **Severity:** **High** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (Week 1)**
- **Affected Routes & File:** `GET /api/support/sms-logs`, `POST /api/support/send-sms` (`server/routes/supportRoutes.js:132,134`, `server/controllers/supportController.js:1819-1877`)
- **Redacted Exact Evidence:**
  - `listSmsLogs` executes `SELECT * FROM sms_logs ...` with zero role, `sent_by`, or office filtering (`supportRoutes.js:134` requires only `support.ticket.view` — **`51` active non-`all_access` users**, including **`31` Technicians**!).
  - `sendSmsPortal` (`POST /api/support/send-sms`) requires only `support.ticket.create` (`20` non-`all_access` users), accepts arbitrary BD mobile `01XXXXXXXXX` and free-text `message_body` (<=1000 chars), and has **no dedicated Express rate limiter**.
- **Attacker Prerequisites:** Any Technician or support staff with `support.ticket.view` / `create`.
- **Attack Scenario:** A Technician queries `GET /api/support/sms-logs?limit=200` across pages to harvest every customer phone number and full SMS message body ever sent from the platform; a compromised `support.ticket.create` account drains the prepaid `SPEEDNET` SMS balance or sends SMS phishing/spam from the official corporate Sender ID.
- **Realistic Impact:** Mass customer phone/message disclosure + financial SMS credit exhaustion + corporate Sender ID phishing abuse.
- **Externally Exploitable:** Conditional (authenticated support/tech account).
- **Safe Verification Steps:** Review `supportRoutes.js:132-134` and `supportController.js:1819-1877` + DB count (`51` / `20`). Do NOT call `/send-sms` against live gateway.
- **Recommended Fix:** Move SMS portal read/send behind dedicated `support.sms.view` / `support.sms.send` permissions (excluded from Technicians), scope non-admin log views to `sent_by = req.user.id` or caller's office, add strict per-user/IP rate limits on `POST /send-sms`, and prefer template-locked SMS sending.
- **Regression Test:** Assert Technician role receives `403` on `/api/support/sms-logs` and `/api/support/send-sms`.

---

### `RT-B-08` — Invoice Email Sending Using View Permission & Unverified Caller-Supplied `to_email`
- **Severity:** **Medium** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (Week 1)**
- **Affected Routes & File:** `POST /api/resellers/invoice/by-bill/:billId/send-email`, `POST /api/resellers/invoice/:resellerId/send-email` (`server/routes/resellerRoutes.js:67,69`, `server/controllers/reseller/invoice.js:431-565`)
- **Redacted Exact Evidence:**
  - Gated solely by `billing.invoice.view` / `billing.invoice.static_view` (**`3` non-`all_access` active users**).
  - Accepts arbitrary caller `req.body.to_email` and optional 12MB base64 `snapshot_data_url`, sends from `billing@speednetkhulna.com` without verifying against any registered reseller email or recording in `reseller_financial_audit_logs`.
  - Compounded by `server` `nodemailer` moderate advisories (`GHSA-8c8m-p3m8-cjg8`, `GHSA-m943-m63m-w62w`, `GHSA-85x2-q946-cp5h` — addressparser recipient splitting via nested comments / `;` / `>`).
- **Attacker Prerequisites:** Authenticated user holding `billing.invoice.view` (or compromised view-only billing account).
- **Attack Scenario:** View-only user triggers outbound emails from `billing@speednetkhulna.com` containing official invoice links (`?resellerId=...`, `/view-static-invoice?id=...`) or forged 12MB invoice images to arbitrary external addresses (`to_email`), or abuses `nodemailer` addressparser edge cases to deliver extra recipients.
- **Realistic Impact:** Unauthorized invoice data exfiltration to third-party emails, corporate SMTP reputation/phishing abuse, and unlogged outbound billing emails.
- **Externally Exploitable:** Conditional (`3` non-`all_access` users).
- **Safe Verification Steps:** Inspect routes/controllers + `npm audit` output (`nodemailer@10.6.2` fix available). Do NOT trigger live email sends.
- **Recommended Fix:** Require write permission (`billing.invoice.send` or `billing.generate_bill`), verify `to_email` against allowlisted registered reseller email(s) (or restrict overrides to admins), log every send to `reseller_financial_audit_logs`, and upgrade `nodemailer` to `>=10.6.2`.
- **Regression Test:** Assert read-only `billing.invoice.view` receives `403` on `/send-email`, and arbitrary unverified external `to_email` is rejected when email allowlisting is enabled.

---

### `RT-B-09` — Unvalidated File/URL Assignment & Org-Wide Sales Target/Report Exposure (`routeVisitRoutes`)
- **Severity:** **Medium** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (Week 1)**
- **Affected Routes & File:** `GET /api/route-visits/reports/daily`, `/reports/monthly`, `/targets`, `POST/PUT /api/route-visits` (`server/routes/routeVisitRoutes.js:13-26`, `server/controllers/routeVisitController.js:150-154, 326-413`)
- **Redacted Exact Evidence:**
  - `routeVisitController.js:150-154`: `photoUrlFromReq` falls back directly to untrusted `req.body.imageFilename` (`/uploads/route_visits/${req.body.imageFilename}` with zero basename/traversal check!) or arbitrary `bodyPhoto` string (`javascript:`, `https://evil...`) if JSON body is sent without multipart file upload.
  - `routeVisitRoutes.js:23-25`: `/reports/daily`, `/reports/monthly`, and `/targets` use `authMiddleware` only (no `scopeStaff` or `requirePermission`), exposing all marketing staff visit counts, collections, bill submissions, and targets to **all 74 active staff**.
- **Attacker Prerequisites:** Any authenticated active employee (`74` accounts).
- **Attack Scenario:** Any technician or junior staff reads daily/monthly marketing collections and staff targets across the whole company, or submits `PUT /api/route-visits/:id` with JSON `{ "imageFilename": "../../seals/executive.png" }` or arbitrary URL stored in `photo_url`.
- **Realistic Impact:** Confidential sales/collection intelligence leakage across departments and stored path-confusion / suspicious link injection in visit photos.
- **Externally Exploitable:** Conditional (any of `74` active employees).
- **Safe Verification Steps:** Inspect `routeVisitRoutes.js` and `routeVisitController.js:150-154,326-413`.
- **Recommended Fix:** Require `route_visit.report.view` (or scope to `req.user.id` when caller lacks `route_visit.verify`), ignore `req.body.imageFilename` from untrusted callers (derive filename solely from `req.file`/multer middleware), and validate any stored `photo_url` strictly matches `/^\/uploads\/route_visits\/[A-Za-z0-9._-]+$/`.
- **Regression Test:** Assert non-marketing Technician cannot read `/reports/daily` / `/targets` (`403` or self-scoped), and JSON `imageFilename: "../..."` is stripped/rejected (`400`).

---

### `RT-B-10` — Broad Employee Access to Private Upload Subdirectories (`/uploads/partner_onboarding`, `/seals`, `/route_visits`, `/partner`)
- **Severity:** **Medium** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (Week 1)**
- **Affected Component:** `/uploads/*` Express gate (`server/middleware/index.js:56-100`), Nginx `location ^~ /uploads/` (`office:82,212`), `uploadMiddleware.js`
- **Redacted Exact Evidence:**
  - `middleware/index.js:69-80` performs strict owner/manager DB checks (`nidAccess.js`) **only** when `base.startsWith('nid-')`.
  - For `PRIVATE_UPLOAD_DIRS` (`seals`, `partner_onboarding`, `route_visits`, `partner`), line `78` enforces only `require('./auth')` — any of the **74 authenticated staff** can fetch files from any department's onboarding KYC docs, route visit proofs, digital seals, or reseller profiles if the filename is known/enumerated (filenames frequently follow deterministic prefixes like `reseller_${id}_${timestamp}.webp`, `route-visit-${timestamp}.webp`), while public directory/profile uploads outside those 4 folders remain unauthenticated (`express.static` serves `/uploads/*`).
- **Attacker Prerequisites:** Any authenticated staff account (`74` active users) + upload filename (or read via API lists).
- **Attack Scenario:** A logged-in Technician queries or iterates predictable `/uploads/partner_onboarding/...` or `/uploads/seals/...` paths to download executive digital signatures/seals or partner onboarding identity photos belonging to other offices/teams.
- **Realistic Impact:** Cross-department/cross-office access to KYC documents and executive digital seals.
- **Externally Exploitable:** Conditional (authenticated employee).
- **Safe Verification Steps:** Trace `middleware/index.js:56-100` and `nidAccess.js`.
- **Recommended Fix:** Move sensitive documents (`/seals`, `/partner_onboarding`, `/partner`, `/nid-*`) out of static `express.static('/uploads')` into authenticated controller download endpoints that check ownership/permissions (mirroring `/api/support/tickets/:id/attachments/:file` + `nidAccess.js`), and use unguessable UUID filenames (`crypto.randomUUID()`).
- **Regression Test:** Assert a regular Technician receives `403` requesting another reseller's onboarding image or an admin's digital seal.

---

## 4. Source-Code Weaknesses Not Validated via Active Exploitation in Prod (Category C)

### `RT-C-01` — Leave Request Overlap & Quota TOCTOU Race Condition
- **Severity:** **Medium** | **Confidence:** **Strong evidence** | **Urgency:** **Short-term (Week 1)**
- **Affected Route & File:** `POST /api/leave-submissions`, `server/controllers/leaveSubmissionController.js:17-198`
- **Redacted Exact Evidence:** `submitLeave` starts a default `READ COMMITTED` transaction (`BEGIN` at line 23), queries `leave_requests` overlap counts (`lines 70-79`) and monthly/yearly quotas (`lines 105-175`) without `SELECT ... FOR UPDATE` or `pg_advisory_xact_lock`, and then executes `INSERT` (`lines 180-196`).
- **Attacker Prerequisites:** Any authenticated active employee (`74` accounts) eligible to apply for leave.
- **Attack Scenario:** A user submits parallel `POST /api/leave-submissions` requests simultaneously via automated HTTP calls; both transactions observe zero overlap / remaining quota before either commits, bypassing the 8-day festival and 12-day holiday annual caps.
- **Realistic Impact:** Unapproved/excess leave quota consumption and overlapping leave schedule corruption (not actively reproduced against live DB to avoid mutating HR records).
- **Externally Exploitable:** Conditional (authenticated employee).
- **Safe Verification Steps:** Inspect lines `17-198` of `leaveSubmissionController.js`; test concurrency strictly in an isolated CI test DB (`ATTENDANCE_TEST_DATABASE_URL`).
- **Recommended Fix:** Acquire a per-user PostgreSQL transaction advisory lock (`SELECT pg_advisory_xact_lock($1)`, `[userId]`) immediately after `BEGIN`, and add a DB-level `EXCLUDE USING gist` constraint on non-rejected `daterange` values per `user_id`.
- **Regression Test:** `Promise.all` submitting 5 concurrent overlapping leave requests in isolated test DB; assert exactly 1 succeeds (`201`) and 4 fail cleanly (`400`/`409`).

---

### `RT-C-02` — Minimum 8-Character Password Policy Without Complexity Checks & Absence of Privileged MFA
- **Severity:** **Medium** | **Confidence:** **Strong evidence** | **Urgency:** **Medium-term (Weeks 3–4)**
- **Affected Routes & Files:** `POST /api/auth/change-password`, `POST /api/partner/settings/password`, `server/controllers/authController.js:225-234`, `server/controllers/partner/settingsController.js:35-52`, `client/src/pages/Login.jsx`, `client/src/pages/ForgotPassword.jsx`
- **Redacted Exact Evidence:** Both `changePassword` handlers validate only `length >= 8` and `new !== current` (partner adds non-equal to phone/user_id check); neither portal checks breached/dictionary passwords (`zxcvbn`/common list) nor requires TOTP/WebAuthn MFA for Super Admin (`SN-01`), Admin (`7`), HR (`1`), or Partners (`39`). Online self-service reset is disabled (`ForgotPassword.jsx`).
- **Attacker Prerequisites:** Password guessing within `5/15m` rate-limit buckets, social engineering, or credential reuse from external breaches.
- **Attack Scenario:** A privileged Admin (`7`) or Super Admin sets an 8-character common password (e.g., `password` or `company1`); because no second factor exists on `/api/auth/login`, a single guessed or phished credential grants full admin session access.
- **Realistic Impact:** Single-factor takeover of privileged staff, HR, finance, or reseller portal accounts.
- **Externally Exploitable:** Conditional (credential guessing or phished user).
- **Safe Verification Steps:** Inspect `authController.js:225`, `partner/settingsController.js:35`, and `auth.js`/`Login.jsx`.
- **Recommended Fix:** Reject top breached/common passwords and low-entropy strings (`<10` chars or `<3` classes unless passphrase `>=12` chars), and roll out mandatory TOTP/WebAuthn MFA for `all_access`, `permissions.manage`, HR, and financial roles.
- **Regression Test:** Unit tests rejecting common weak passwords (e.g., `12345678`, `password`) with `400`, and integration test asserting MFA challenge before issuing full admin session.

---

### `RT-C-03` — Express Hot Auth Permission Cache Window (`AUTH_HOT_CACHE_TTL_MS = 60s`)
- **Severity:** **Low** | **Confidence:** **Confirmed** | **Urgency:** **Planned hardening (30 days)**
- **Affected Component:** `server/middleware/auth.js:27-30, 170-203`
- **Redacted Exact Evidence:** On `GET`/`HEAD`/`OPTIONS` requests without `req.requireFreshAuth`, `authMiddleware` queries `SELECT token_version, status, must_change_password FROM users WHERE id = $1` live (blocking revoked/deactivated tokens immediately!), yet reuses in-worker cached `hotEntry.user.permissions` for up to `60s` (`AUTH_HOT_CACHE_TTL_MS`) when `token_version` has not changed. Both `roleController.saveRole` (`line 129`) and `permissionController.updatePermission` (`line 96`) bump `token_version`.
- **Attacker Prerequisites:** Authenticated user whose role/permissions were modified via a future code path or SQL script that omitted incrementing `token_version`.
- **Attack Scenario:** If an admin or migration modifies `user_permissions` / `roles.permissions` directly in PostgreSQL without incrementing `token_version`, `GET` endpoints across PM2 workers `5002`/`5003` honor stale cached permissions for up to 60 seconds.
- **Realistic Impact:** Brief (~60s) stale authorization window after out-of-band permission revocations.
- **Externally Exploitable:** No (requires concurrent out-of-band DB permission downgrade without `token_version` bump).
- **Safe Verification Steps:** Inspect `server/middleware/auth.js:170-203`, `roleController.js:129`, and `permissionController.js:96`.
- **Recommended Fix:** Add a PostgreSQL trigger on `roles`, `role_permissions`, `user_permissions`, and `user_permission_overrides` (or central repository helper) that automatically bumps affected users' `token_version` whenever permission rows change, eliminating stale worker cache risk.
- **Regression Test:** Verify permission-revoke tests assert immediate `403` on cached `GET` routes across multiple requests without restarting Express.

---

### `RT-C-04` — MikroTik Router Credential Vault Falls Back to `JWT_SECRET` (`ROUTER_VAULT_KEY` unset)
- **Severity:** **Medium** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (Weeks 2–3)**
- **Affected Component:** `server/services/supportRouterCrypto.js:179-198`, `.env.production` (`ROUTER_VAULT_KEY` unset), `mikrotik_routers` (`4` active routers)
- **Redacted Exact Evidence:** `.env.production` leaves `ROUTER_VAULT_KEY` unset while `JWT_SECRET` is configured (`128` chars). `supportRouterCrypto.js:191-198` falls back to `getLegacyKey()` (`SHA256(JWT_SECRET || SESSION_SECRET)`) to AES-256-GCM encrypt/decrypt stored MikroTik API passwords.
- **Attacker Prerequisites:** Read access to `JWT_SECRET` (e.g., CI secret exposure or `.env` leak) plus DB read access to `mikrotik_routers`.
- **Attack Scenario:** Because router credentials share the same master key material as JWT signing (`JWT_SECRET`), leaking `JWT_SECRET` compromises all 4 ISP MikroTik routers; additionally, rotating `JWT_SECRET` during incident response without first setting `ROUTER_VAULT_KEY` renders router credentials undecryptable.
- **Realistic Impact:** Secret blast-radius coupling between web session signing and ISP core router credentials, plus operational rotation risk.
- **Externally Exploitable:** No.
- **Safe Verification Steps:** Check `ROUTER_VAULT_KEY` presence in `.env.production` (boolean/length only) and inspect `supportRouterCrypto.js:179-235`.
- **Recommended Fix:** Generate a dedicated 256-bit `ROUTER_VAULT_KEY`, deploy a one-off re-encryption script while fallback `legacyKey` still decrypts, and enforce `ROUTER_VAULT_KEY` presence in production startup checks.
- **Regression Test:** Unit test confirming ciphertexts encrypted with `ROUTER_VAULT_KEY` do not decrypt using `JWT_SECRET` alone.

---

### `RT-C-05` — Plaintext `users.nid_number` (`86` Rows), Vulnerable Dependencies, External CDN `xlsx`, & Unpinned CI Checks
- **Severity:** **Medium** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (Weeks 2–3)**
- **Affected Component:** `office_db` `users.nid_number`, `whatsapp-worker/package.json`, `technician-app/package.json`, `server/package.json`, `client/package.json`, `client-partner/package.json`, root `package-lock.json`, `.github/workflows/deploy.yml`
- **Redacted Exact Evidence:**
  - Live `office_db` aggregate check: **`86` rows** in `users.nid_number` match plaintext numeric digits (`empty: 4`, `enc:: 0`), whereas uploaded `nid_pic` scans use `nidAccess.js`.
  - Non-mutating `npm audit --json`:
    - `whatsapp-worker`: **20 prod vulns** (`1` critical `cross-spawn` `GHSA-ghv9-86vm-4v8m`, `12` high incl. `body-parser` `GHSA-27r3-jxmh-p828`, `basic-ftp`, `extract-zip` symlink traversal `GHSA-jmr9-qjv8-65gv`/`7pqw-9j4j-h8q3`, `zod`; `7` moderate).
    - `technician-app`: **25 prod vulns** (`2` critical `cross-spawn` + `shell-quote` `GHSA-pqg4-j6r4-53mv`; `5` high incl. `image-size`, `node-forge`, `postcss`, `source-map-js`, `undici` TLS bypass `GHSA-2m5v-pch6-74hx`; `18` moderate).
    - `server`: **9 moderate prod vulns** (`3` `nodemailer` addressparser CVEs, `glob`, `minimatch`).
    - `client`: **7 total (`4` prod)** — `cross-spawn` (critical dev), `vite` (high dev), `react-router` open redirect/SSR (`GHSA-wrjc-x8rr-h8h6`/`337j-9hxr-rhxg`), `esbuild`, `uuid`.
    - `client-partner`: **4 total (`2` prod)** — `vite` (high dev), `esbuild`, `react-router`.
  - Supply-chain config: `package-lock.json` fetches `xlsx-0.20.3.tgz` directly from `https://cdn.sheetjs.com/` bypassing npm registry; `puppeteer`, `bcrypt`, `ssh2`, `cpu-features`, `protobufjs`, `@firebase/util` execute package install scripts; **13 Dependabot PRs** sit unmerged; `.github/workflows/deploy.yml` runs `npm ci --omit=dev --no-audit` and uses mutable tag refs (`actions/checkout@v5`, `setup-node@v5`, `download-artifact@v4`).
- **Attacker Prerequisites:** DB read leak (`nid_number`), malformed HTTP/ZIP/Excel/URL inputs hitting vulnerable parsers (`body-parser`, `extract-zip`, `nodemailer`, `react-router`), or compromised upstream action/CDN tag.
- **Attack Scenario:** Compromising `office_db` or backup dumps immediately exposes 86 staff national ID numbers in cleartext; untrusted ZIP/HTTP payloads in `whatsapp-worker` (`whatsapp-web.js` dependencies) or `nodemailer` header inputs exploit known CVEs left unpatched across stale Dependabot PRs.
- **Realistic Impact:** Regulatory/PII breach (`nid_number`), service DoS or symlink/path bugs in `whatsapp-worker`, and elevated supply-chain compromise risk in CI/CD.
- **Externally Exploitable:** Partially (HTTP `body-parser` in `whatsapp-worker` is localhost-only, `nodemailer` reachable via `/send-email` `RT-B-08`, `react-router` client-side).
- **Safe Verification Steps:** Non-mutating `npm audit --json`, `gh pr list`, lockfile inspection, and non-PII `users.nid_number` regex bucket count query.
- **Recommended Fix:** Backfill `users.nid_number` with AES-256-GCM encryption (`enc:` prefix); upgrade `nodemailer`, `body-parser`, `whatsapp-web.js`, `react-router-dom`, `vite`, and `cross-spawn`; pin CI GitHub Actions to full 40-char commit SHAs; enable CI `npm audit --omit=dev --audit-level=high`; and verify/vendor `xlsx-0.20.3.tgz` integrity.
- **Regression Test:** CI job asserting `npm audit --omit=dev --audit-level=high` reports 0 Critical/High runtime advisories across `server`, `client`, `client-partner`, and `whatsapp-worker`, and DB check asserting 0 plaintext numeric `users.nid_number` rows.

