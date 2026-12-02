# Security Regression Test Plan — Speed Net Khulna

**Purpose:** Automated and manual verification suite ensuring fixed vulnerabilities never regress across future PRs, dependency bumps, or Nginx/VPS changes. Run API/unit checks strictly against isolated test databases (`ATTENDANCE_TEST_DATABASE_URL`) and synthetic accounts — never against live `office_db` or external SMS/WhatsApp/door hardware.

---

## 1. Automated Server Integration Tests (`server/tests/` — Safe Isolated Test DB)

### Suite A — Authentication, Session Revocation & Privilege Escalation
1. **`RT-B-01` (`permissionController.updatePermission`):**
   - Synthetic actor `user_perm_mgr` (`permissions.manage = true`, `all_access = false`) calls `POST /api/permissions/update`:
     - `{ user_id: ownId, column: 'all_access', value: true }` -> Assert **HTTP 403** and no row written in `user_permissions` or `user_permission_overrides`.
     - `{ user_id: ownId, column: 'system.all_access', value: 1 }` -> Assert **HTTP 403**.
     - `{ user_id: superAdminId, column: 'p_manage_leaves', value: false }` -> Assert **HTTP 403** (non-`all_access` cannot modify/demote Super Admin / `all_access` account).
   - Synthetic actor `super_admin` (`all_access = true`) toggles non-protected permission -> Assert **HTTP 200**, `token_version` increments, `evictAuthCache` runs, and prior JWT fails with **HTTP 401**.
2. **Role Spoof & Session Parity (Baseline Regression Check):**
   - Synthetic user with `role_id` linked to custom role literally named `"Super Admin"` (but `all_access = false`) -> Assert `GET /api/admin-dashboard` returns **HTTP 403** and `isSuperAdmin` is `false`.
   - Password change on staff (`POST /api/auth/change-password`) and partner (`POST /api/partner/settings/password`) bumps `token_version`; pre-change JWT fails immediately with **HTTP 401** even within `AUTH_HOT_CACHE_TTL_MS` (60s).
   - Login with wrong password returns identical generic `401` for unknown vs inactive vs wrong-password accounts; 6th failure within 15m triggers **HTTP 429**.

### Suite B — SQL Safety, Biometric & Attendance Controls
3. **`RT-B-02` (`attendanceController.getRawLogs`):**
   - Query `GET /api/attendance/raw-logs?department=' OR '1'='1` -> Assert parameterized safe handling (no DB syntax error, no unfiltered leakage, HTTP `200` empty or clean match).
   - Query `GET /api/attendance/raw-logs?department[]=bad` -> Assert **HTTP 400** (never unhandled `500` `TypeError`).
4. **`RT-B-03` (`attendanceRoutes.js` Physical Door & Device Controls):**
   - Synthetic user with `leave.manage` / `p_manage_leaves` (only) calls:
     - `POST /api/attendance/remote-unlock` -> **HTTP 403**
     - `POST /api/attendance/device-command` -> **HTTP 403**
     - `POST/PATCH/DELETE /api/attendance/devices` -> **HTTP 403**
   - Only synthetic user with explicit `attendance.door.unlock` / `attendance.device.manage` (or `all_access`) succeeds (`200`).
5. **`RT-D-05` (`biometricAuth.js`):**
   - When `BIOMETRIC_PUSH_SECRET` is configured in test env, `/iclock/cdata?SN=VALID_SN` from an allowed IP without `x-biometric-secret`/`token` returns **HTTP 401**; requests from non-allowlisted IPs return **HTTP 403**.

### Suite C — Support, Multi-Office Scoping, WhatsApp, Billing & Uploads
6. **`RT-B-04` (`whatsappRoutes.js` & `supportRoutes.js` WhatsApp Controls):**
   - Synthetic users holding `support.ticket.create`, `support.ticket.update`, `leave.manage`, `reports.view`, or `users.manage` (without `whatsapp.manage` / `all_access`) call `GET /api/whatsapp/qr`, `POST /api/whatsapp/stop`, `POST /api/support/whatsapp/reconnect`, `POST /api/support/whatsapp/disconnect` (for `session: 'leave'` and `'support'`) -> Assert **HTTP 403** on every route.
7. **`RT-B-05` (Internal Ticket Comments Filtering):**
   - Ticket `T1` assigned to synthetic Technician `TechA` contains one public comment and one `is_internal = true` comment.
   - `TechA` calls `GET /api/support/tickets/:id`, `GET /api/support/tickets/:id/comments`, and `GET /api/support/customers/:custId/comments` -> Assert `is_internal = true` record is **strictly absent** from JSON responses.
   - Synthetic Admin/NOC calls same endpoints -> Assert `is_internal = true` comment **is** returned.
8. **`RT-B-06` (`supportController.searchCustomers` Branch Scoping):**
   - Customer `C_Boyra` sits on Boyra office router; `C_Corp` sits on Corporate router.
   - Synthetic branch staff (`work_location = 'Boyra Office'`, `support.ticket.view`) searches shared phone/PPPoE pattern -> Assert `C_Boyra` returned, `C_Corp` **excluded**.
9. **`RT-B-07` (SMS Logs & Send Isolation):**
   - Synthetic Technician (`support.ticket.view`) calls `GET /api/support/sms-logs` and `POST /api/support/send-sms` -> Assert **HTTP 403**.
   - Synthetic branch support staff sees only allowed office/self SMS logs; rapid bursts > threshold return **HTTP 429**.
10. **`RT-B-08` (Reseller Invoice Email AuthZ):**
    - Synthetic user with `billing.invoice.view` only calls `POST /api/resellers/invoice/:id/send-email` -> Assert **HTTP 403**.
    - Authorized sender supplying non-allowlisted external `to_email` without admin override -> Assert **HTTP 400/403**.
11. **`RT-B-09` & `RT-B-10` (Route Visits & Private Uploads):**
    - Technician calls `GET /api/route-visits/reports/daily`, `/monthly`, `/targets` -> Assert **HTTP 403** (or strictly self-only).
    - `POST /api/route-visits` with JSON `{ imageFilename: "../../seals/test.png" }` -> Assert **HTTP 400** or path rejected.
    - Non-owner Technician requests `/uploads/partner_onboarding/<sample>` or `/uploads/seals/<sample>` (and legacy `nid-*` negative path) -> Assert **HTTP 403**.
    - Check `createValidatedDiskStorage` rejects mismatched magic-bytes (e.g., HTML disguised as `image/png`) -> Assert **HTTP 400**.
12. **`RT-C-01` (Leave Concurrency Race Test):**
    - Fire 5 parallel `POST /api/leave-submissions` requests (`Promise.all`) against test DB for overlapping dates or remaining quota of 1 day -> Assert **exact 1 `201 Created`** and **4 rejections (`400`/`409`)**, total inserted rows == 1.

---

## 2. CI/CD, External HTTP/TLS & Infrastructure Checks (Non-Destructive)

### Continuous Integration (`.github/workflows/deploy.yml` & `secrets-scan.yml`)
- Verify `.github/hooks/pre-commit` patterns pass (`0` public IPv4s, `0` secret assignments, `0` forbidden debug/secret files).
- Run `npm audit --omit=dev --audit-level=high` across `server`, `client`, `client-partner`, `whatsapp-worker` — fail build on Critical/High runtime vulnerabilities once remediated.
- Confirm `node -e` / Vite build output produces `0` `.map` files in production `dist/`.

### Post-Hardening External Verification (`office.` & `partner.speednetkhulna.com`)
| Check ID | Target / Command | Expected Pass Condition |
|---|---|---|
| **INF-01** | TCP port probe against `${PROD_IP}` (`22, 80, 443, 3389, 5432, 8080, 8081`) | Only `80`, `443` (and IP-restricted `22`) respond; **`3389` & `5432` unreachable** |
| **INF-02** | `curl -sI http://office.speednetkhulna.com/` & `http://partner.speednetkhulna.com/` | **`HTTP/1.1 301`** redirecting to `https://...` |
| **INF-03** | `curl -sI -H "Origin: http://office.speednetkhulna.com" https://office.speednetkhulna.com/api/health` | **HTTP 403** (insecure `http://` CORS origin rejected) |
| **INF-04** | `openssl s_client -tls1_2 -cipher ...` (testing SHA-1, CBC, static RSA suites) | Handshake **rejected** (`no cipher match`); only ECDHE/CHACHA20/AEAD TLSv1.2+1.3 accepted |
| **INF-05** | `curl -sI https://partner.speednetkhulna.com/` | Complete CSP (`default-src 'self'; script-src 'self'; ...`) + HSTS + no duplicate headers |
| **INF-06** | Host audit (`sshd -T`, `fail2ban-client status`, `ufw status`, `ls -ld backups/wal`) | `PasswordAuthentication no`; `fail2ban` active; `backups/wal` mode `770`; `postgres` `listen_addresses = '127.0.0.1'` |
| **INF-07** | Backup health check (`rclone ls` + `backup.log`) | Cloud `office_db_*.dump` < 26h old, `office_files_*.tar.gz` < 26h old, WAL sync < 30m old, 0 `over quota` errors |
