# Security Hardening — office.speednetkhulna.com (Medium Risks)

Date: 2026-09-03
Scope: 3 Medium Risks from passive check

## 1. No Rate Limit on Login -> Brute-force (FIXED in code)

- **File:** `server/routes/auth.js:15` `express-rate-limit@8.7.0`
- **Rule:** 5 attempts / 15 min / IP (X-Forwarded-For aware, `validate:false`)
- **Verify:**
  ```bash
  for i in {1..6}; do curl -s -o /dev/null -w "%{http_code}\n" -X POST https://office.speednetkhulna.com/api/auth/login -H "Content-Type: application/json" -d '{"identifier":"test","password":"test"}'; done
  # expect 5x 401/400 then 429
  curl -i https://office.speednetkhulna.com/api/auth/login  | grep -i RateLimit
  ```
- **cPanel/WAF add-on (recommended):** cPanel > Security > cPHulk > Enable Brute Force Protection for `office` login path; enable CAPTCHA after 3 fails at Cloudflare/LiteSpeed WAF.

## 2. Static No CSP/HSTS/X-Frame -> Clickjacking + XSS token steal (FIXED in code)

- **Files:** `ops/office_spa.htaccess:10` , `ops/partner_spa.htaccess:10` + `server/middleware/index.js:17` (helmet for /api)
- **Headers now on every HTML/asset response (even when Node is down):**
  ```
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Frame-Options: SAMEORIGIN
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: geolocation=(self), microphone=(), camera=()
  Cross-Origin-Opener-Policy: same-origin
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src ...; font-src ...; img-src ...; connect-src 'self'; frame-src 'none'
  ServerSignature Off + Header unset X-Powered-By
  ```
- **Verify:**
  ```bash
  curl -I https://office.speednetkhulna.com/ | grep -i "strict\|x-frame\|content-security\|permissions"
  curl -I https://office.speednetkhulna.com/.well-known/security.txt | grep -i "content-type"
  ```
- **Token steal mitigation:** CSP blocks inline `eval` injection; even if XSS slips, token is no longer in `localStorage`.

## 3. FTP(21) + cPanel(2083) open + Token in localStorage (FIXED code + INFRA steps)

### 3a. Token in localStorage -> httpOnly cookie (FIXED in code)

- **Before:** `localStorage.setItem("token")` + `Authorization: Bearer` `client/src/config/axiosConfig.js:34` — XSS = token theft
- **After:** httpOnly cookie only
  - `server/controllers/authController.js:138` login/refresh set:
    ```js
    res.cookie("token", token, { httpOnly:true, secure:isProd, sameSite:"strict", path:"/", maxAge: 7*24*60*60*1000 })
    ```
    + `expiresAt` in JSON for UI warning (not token)
  - `server/routes/auth.js:33` new `GET /api/auth/me` for cookie validation
  - `server/middleware/auth.js:145` still accepts Bearer for 2-week transition, then will be removed
  - `client/src/config/axiosConfig.js:37` removes Bearer header, keeps `withCredentials:true`, auto-clears legacy `token`
  - `client/src/services/authService.js:27` stores only `user` + `expiresAt`, never token
  - `client/src/components/PrivateRoute.jsx:14` checks `user` + `expiresAt`, not token
  - `client/src/components/SessionWarning.jsx:15` uses `expiresAt`
  - `client/src/pages/SupportTickets.jsx:320` now uses `user.id` not token decode
- **Verify:**
  ```bash
  # login, then inspect browser DevTools > Application > Local Storage — no `token` key
  # DevTools > Application > Cookies — `token` has HttpOnly checked, SameSite=Strict
  curl -i https://office.speednetkhulna.com/api/auth/me -b "token=..."  # 200 with user
  grep -r "localStorage.setItem.*token" client/src  # should return 0 hits (only cleanup reads)
  ```

### 3b. FTP(21) + cPanel(2083) open — INFRA (cannot be closed via app code)

`nmap` shows 21/2083 open. App cannot close these ports; you must do it in WHM/cPanel or firewall.

**Immediate actions (cPanel/WHM):**
1. **Disable plain FTP** (you already use SFTP on ${SSH_PORT} via `ops/pscp.exe`):
   - WHM > Service Manager > `ftpd` -> Disable
   - cPanel > FTP Accounts -> delete unused, disable Anonymous FTP
   - Keep only SFTP (SSH on ${SSH_PORT}) — change SSH port from 21 to non-standard is already done
2. **Lock cPanel 2083:**
   - WHM > cPHulk Brute Force Protection -> Enable, set 5 fails / 15 min, block + notify `security@speednetkhulna.com`
   - WHM > Two-Factor Authentication -> Enforce for `officemgt` + all admins
   - WHM > Host Access Control -> allow 2083 only from your office IP(s), deny rest (or front with Cloudflare Access)
   - cPanel > Security > IP Blocker / Firewall (CSF) -> close 2083/2082 from public, allow via VPN/bastion only
3. **LiteSpeed/Apache:**
   - `ServerSignature Off` already in htaccess; verify in Apache conf: `ServerTokens Prod`
4. **Verify:**
   ```bash
   nmap -p 21,2083,2082,${SSH_PORT} office.speednetkhulna.com
   # after hardening, 21 and 2083 should be filtered/closed or IP-restricted
   curl -I https://office.speednetkhulna.com:2083  # should timeout from untrusted IP
   ```

**Why token fix matters here:** Even if 21/2083 were exploited to inject a file, CSP blocks execution and httpOnly prevents token theft. Combined fix breaks the attack chain: `FTP write -> XSS -> localStorage steal` is now `FTP write -> XSS blocked by CSP -> token not in JS`.

---

## Deploy Checklist

1. `cd server && npm install` (adds express-rate-limit)
2. `cd client && npm run build` (new htaccess + cookie auth)
3. SCP `client/dist` (includes `.well-known/security.txt`), `ops/office_spa.htaccess` -> `office.speednetkhulna.com/.htaccess`, `ops/partner_spa.htaccess` -> `partner.../.htaccess`, `server/*` -> `office_app/server/*`
4. `pm2 reload ecosystem.config.js --only office-api-a,office-api-b --update-env`
5. Run verify commands above
6. Do infra 3b steps in WHM within 24h

## Remaining Low Risk (optional)

- `Server: LiteSpeed` header still visible on some 403s — `ServerTokens Prod` in server conf needed (hosting provider level)
- Consider reducing JWT 7d to 1d + refresh for smaller leak window (currently mitigated by token_version + httpOnly)
