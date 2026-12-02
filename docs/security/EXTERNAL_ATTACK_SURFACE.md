# External Attack-Surface Reconnaissance (Phase 1)

**Assessment Date:** 2026-12-01 / 2026-12-02  
**Target Domains:** `speednetkhulna.com`, `office.speednetkhulna.com`, `partner.speednetkhulna.com`  
**Owner VPS Origin Placeholder:** `${PROD_IP}` (verified against `ops/deploy.env` and `secrets/ACCESS_CREDENTIALS.md`)  
**Methodology:** Passive DNS, Certificate Transparency (CertSpotter), OpenSSL TLS/cipher checks, read-only HTTP/HTTPS inspection, CORS preflight checks, and low-impact rate-limited TCP connect checks against `${PROD_IP}`.

---

## 1. DNS & Certificate Transparency Topology

### 1.1 Public DNS Records (Observed Live)
| Hostname | Record Type | Resolved Target (Redacted) | Notes / Exposure |
|---|---|---|---|
| `speednetkhulna.com` | `A` | `${MARKETING_IP}` | Namecheap shared web/mail hosting (`dns1/dns2.namecheaphosting.com`) |
| `www.speednetkhulna.com` | `CNAME` -> `A` | `speednetkhulna.com` -> `${MARKETING_IP}` | Same shared hosting |
| `mail.speednetkhulna.com` | `A`, `MX` (`0`) | `${MARKETING_IP}` | Shared mail hosting |
| `my.speednetkhulna.com` | `A` | `${MARKETING_IP}` | Shared hosting |
| `office.speednetkhulna.com` | `A` (no `AAAA`) | `${PROD_IP}` | Owner Ubuntu VPS (`Nginx` + `sslh`) |
| `partner.speednetkhulna.com` | `A` (no `AAAA`) | `${PROD_IP}` | Owner Ubuntu VPS (`partner-ip` HTTPS block; port 80 falls into `office`!) |
| `admin.speednetkhulna.com` | `A` | `${ADMIN_IP}` | Separate external ISP infrastructure |
| `portal.speednetkhulna.com` | `A` | `${PORTAL_IP}` | Separate external ISP infrastructure |
| `res.speednetkhulna.com` | `A` | `${RES_IP}` | Separate external infrastructure |
| `user.speednetkhulna.com` | `A` | `${USER_IP}` | Separate external infrastructure |

### 1.2 TXT / SPF / DMARC / CAA Records
- **SPF (`speednetkhulna.com` TXT):** `v=spf1 +a +mx +ip4:${SPF_IP_1} +ip4:${SPF_IP_2} include:spf.web-hosting.com +ip4:${SPF_IP_3} ~all`
  - Uses SoftFail (`~all`) rather than hard fail (`-all`), and neither Office VPS `${PROD_IP}` (if sending billing emails via direct SMTP) nor dedicated DKIM/DMARC alignment was verified as enforced at receiver level.
- **DMARC (`_dmarc.speednetkhulna.com` TXT):** **Missing** (empty response).
- **DNS CAA (`speednetkhulna.com`, `office.speednetkhulna.com`, `partner.speednetkhulna.com`):** All three returned `ENODATA` (zero CAA records restricting certificate issuance to Let's Encrypt).

### 1.3 Certificate Transparency (CertSpotter API)
Observed SAN names in public CT logs for `speednetkhulna.com`:
`admin`, `mail`, `my`, `office`, `partner`, `portal`, `res`, `speednetkhulna.com`, `user`, `www.my`, `www.office`, `www.partner`, `www.speednetkhulna.com`.
- Directly confirms public visibility of all administrative/partner hostnames and maps `office.` + `partner.` to `${PROD_IP}` with zero CDN/WAF proxy obfuscation.

---

## 2. TLS Certificate, Protocol & Cipher Assessment

### 2.1 `office.speednetkhulna.com:443`
- **Certificate:** `CN=office.speednetkhulna.com`, SAN `DNS:office.speednetkhulna.com`
- **Issuer:** Let's Encrypt (`C=US, O=Let's Encrypt, CN=YR1`)
- **Validity:** `2026-10-06 03:28:06 GMT` -> `2027-01-04 03:28:05 GMT` (`certbot.timer` active on VPS)
- **Protocols Supported:** TLSv1.2, TLSv1.3 (**TLSv1.0 & TLSv1.1 cleanly rejected**)
- **Accepted Weak / Legacy TLSv1.2 Ciphers (Verified via `openssl s_client -tls1_2 -cipher ...`):**
  - `ECDHE-RSA-AES128-SHA256` (CBC-mode + SHA-256)
  - `ECDHE-RSA-AES256-SHA384` (CBC-mode + SHA-384)
  - `ECDHE-RSA-AES128-SHA` (weak SHA-1 MAC + CBC)
  - `AES128-GCM-SHA256` (static RSA key exchange — **no Perfect Forward Secrecy**)
  - `AES256-SHA` (static RSA key exchange + SHA-1 CBC — **no PFS**)

### 2.2 `partner.speednetkhulna.com:443`
- **Certificate:** `CN=partner.speednetkhulna.com`, SAN `DNS:partner.speednetkhulna.com`, `DNS:www.partner.speednetkhulna.com`
- **Issuer:** Let's Encrypt (`YR1`), valid `2026-10-06` -> `2027-01-04`
- **Configuration Note (`/etc/nginx/sites-enabled/partner-ip:45-53`):** Omits explicit `ssl_protocols` and modern AEAD `ssl_ciphers` directives, inheriting Nginx defaults.

---

## 3. HTTP -> HTTPS Redirect, Routing & Security Headers

### 3.1 Plaintext HTTP Exposure (`80/tcp`) — **CRITICAL CONCERN (`RT-A-03`, `RT-A-04`)**
- `curl -i http://office.speednetkhulna.com/` -> **`HTTP/1.1 200 OK`**, `Content-Length: 2801` (serves React SPA directly with **NO `301`/`308` redirect to HTTPS**).
- `curl -i http://partner.speednetkhulna.com/` -> **`HTTP/1.1 200 OK`**, `Content-Length: 2801` (hits `127.0.0.1:8080` `server_name _` in `/etc/nginx/sites-enabled/office`, **serving the Office staff SPA over cleartext HTTP instead of the Partner Portal**!).
- Nginx comment in `/etc/nginx/sites-enabled/office:119` confirms cleartext HTTP SPA + `/api/` + `/partner/api/` + `/api/auth/` + `/uploads/` + `/iclock/` were intentionally left active on `127.0.0.1:8080`.
- Paired with `.env.production` (`COOKIE_SECURE=false`, `ALLOW_INSECURE_PARTNER_IP=true`, `CORS_ALLOW_INSECURE_ORIGINS=1`), HTTP login/API requests omit cookie `Secure` protections.

### 3.2 Security Headers & CORS (Verified Live)
- **`https://office.speednetkhulna.com/` (`index.html`, 2801 bytes):**
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
  - `X-Frame-Options: SAMEORIGIN`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`
  - `Permissions-Policy: geolocation=(self), microphone=(), camera=()`
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; ... frame-src https://maps.google.com https://www.google.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'`
  - `Cache-Control: no-store`
  - **Gap:** `/etc/nginx/sites-enabled/office:226-235` omits security headers on matched static extensions (`js|css|...`), resetting Nginx `add_header` inheritance.
- **`https://office.speednetkhulna.com/api/health` (`84` bytes JSON):**
  - Emits **duplicate conflicting headers** from both Express Helmet (`middleware/index.js:18-37`) and Nginx (`office:140-144`), resulting in two `Content-Security-Policy` headers (Express `frame-src 'none'` + Nginx `frame-src https://maps.google.com ...`), two `HSTS`, two `X-Frame-Options`, two `X-Content-Type-Options`, and two `Referrer-Policy` headers.
  - `Cache-Control: private, no-cache, must-revalidate` (GET `/api` routes in `middleware/index.js:114-115`; note non-GET API routes return `no-store` and `auth.js`/`nidAccess.js` set `no-store` on sensitive auth/NID responses).
- **`https://partner.speednetkhulna.com/` (`index.html`, 1484 bytes):**
  - Sets **incomplete CSP**: `Content-Security-Policy: frame-ancestors 'self'; object-src 'none'; base-uri 'self'` (`partner-ip:95`) — **missing `default-src 'self'` and `script-src 'self'`**!
- **CORS Live Test:**
  - `Origin: https://evil.example` -> **`403 Forbidden`**, no `Access-Control-Allow-Origin`.
  - `Origin: http://office.speednetkhulna.com` -> **`200 OK`**, returns `Access-Control-Allow-Origin: http://office.speednetkhulna.com` + `Access-Control-Allow-Credentials: true` (directly caused by `CORS_ALLOW_INSECURE_ORIGINS=1` in `.env.production` + `server/config/cors.js:54-62`).

---

## 4. Public Paths, Artifacts, Debug Endpoints & Exposed Ports

### 4.1 Read-Only Path Discovery
| Endpoint | HTTP Status | Bytes | Assessment |
|---|---|---|---|
| `https://office.speednetkhulna.com/api/health` | `200` | `84` | Benign status JSON (`{"status":"OK","message":"Server is running","timestamp":...}`), no DB/version leak |
| `https://office.speednetkhulna.com/robots.txt` | `200` | `122` | `User-agent: * / Disallow: /` |
| `/sitemap.xml`, `/.well-known/security.txt`, `/swagger.json`, `/api-docs`, `/.env`, `/.git/HEAD`, `/uploads/`, `/uploads/nid/` | `200` | `2801` | React SPA `index.html` fallback (not actual files or directory listings; `security.txt` absent) |
| `/client/dist` `.map` files (verified on VPS) | N/A | `0` files | **Zero `.map` source maps deployed** to `client/dist` |
| `/deploy-webhook` (Nginx `office:247`) | Proxied | N/A | Reverse-proxied from HTTPS port 443 to `127.0.0.1:4567` (`deployWebhook.js`), though disabled via unset `DEPLOY_WEBHOOK_ENABLED`/`SECRET` |

### 4.2 Exposed Network Ports (`${PROD_IP}` Rate-Limited TCP Probe)
Probed ports: `21, 22, 25, 80, 443, 465, 993, 995, 3389, 4000, 4010, 4567, 5002, 5003, 5432, 5433, 8080, 8081, 8443, 9009`.
- **Confirmed Open Externally:** **`22` (OpenSSH), `80` (`sslh` SSH+HTTP multiplexer), `443` (Nginx HTTPS), `3389` (XRDP Remote Desktop)**.
- **Confirmed Closed Externally:** `5432` (PostgreSQL), `5002`/`5003` (Express API workers), `4010` (`whatsapp-worker`), `4567` (`deployWebhook.js`), `8080`/`8081` (Nginx localhost vhosts), and unused UFW allowlist ports (`8443, 993, 995, 465, 5433, 4000, 9009`).

---

## 5. External Attack-Surface Findings (Category A)

### `RT-A-01` — Internet-Exposed SSH (`PasswordAuthentication yes`) With Weak 6-Digit Password & No Fail2Ban
- **Severity:** **Critical** | **Confidence:** **Confirmed** | **Urgency:** **Immediate (0–24h)**
- **Affected Component:** `${PROD_IP}:22/tcp` & `${PROD_IP}:80/tcp` (`sslh`), `/etc/ssh/sshd_config`, Linux user `officemgt`
- **Redacted Exact Evidence:**
  - `ss -tulpn`: `0.0.0.0:22` & `0.0.0.0:80` open externally; `/etc/default/sslh` runs `DAEMON_OPTS="--listen 0.0.0.0:80 --ssh 127.0.0.1:22 --http 127.0.0.1:8080 --timeout 5"` as `root`.
  - `sshd -T`: `passwordauthentication yes`, `maxauthtries 6`, `permitrootlogin without-password`, `x11forwarding yes`.
  - `systemctl is-active fail2ban`: `inactive`.
  - `ufw status verbose`: `22/tcp (OpenSSH) ALLOW IN Anywhere` and `80/tcp ALLOW IN Anywhere` (plus `22/tcp LIMIT IN Anywhere`).
  - `id officemgt`: `groups=...,27(sudo),101(lxd),111(postgres)`; `ops/deploy.env` + `secrets/ACCESS_CREDENTIALS.md` confirm a 6-digit all-numeric SSH password.
- **Attacker Prerequisites:** Unauthenticated internet access.
- **Attack Scenario:** An attacker connects to `${PROD_IP}:22` or multiplexes SSH via `${PROD_IP}:80` (bypassing `22/tcp` UFW rate-limiting and obscuring client IP behind `127.0.0.1` local forwarding in `sslh`). Even at low request rates, guessing a 6-digit numeric space ($10^6$ combinations) against an unmonitored, unbanned password-enabled SSH daemon enables host compromise.
- **Realistic Impact:** Full server root takeover (`sudo` + `lxd`), immediate read/write access to `office_db` PostgreSQL, `.env.production` (`JWT_SECRET`, DB/SMTP/SMS/router secrets), WhatsApp Chromium sessions, and local unencrypted backups.
- **Externally Exploitable:** **Yes** (rate-limited only on port 22, unthrottled on port 80 via `sslh`, no Fail2Ban).
- **Safe Verification Steps:** Run `sshd -T`, `ufw status verbose`, `systemctl is-active fail2ban`, and inspect `/etc/default/sslh` read-only. Do not run automated brute force.
- **Recommended Fix:** Configure SSH Ed25519 key-only authentication (`PasswordAuthentication no`, `KbdInteractiveAuthentication no`), enforce UFW/VPN IP restriction on `22/tcp`, remove `--ssh 127.0.0.1:22` from `sslh` port 80, install and enable `fail2ban` (`sshd` jail), and rotate `officemgt`'s password to a 20+ character random passphrase.
- **Regression Test:** Automated host audit verifying `sshd -T | grep -i passwordauthentication` outputs `no` and non-key `ssh` login fails with `Permission denied (publickey)`.

---

### `RT-A-02` — Internet-Exposed XRDP (`3389/tcp`) Open to `Anywhere` on Production Database Host
- **Severity:** **High** | **Confidence:** **Confirmed** | **Urgency:** **Immediate (0–24h)**
- **Affected Component:** `${PROD_IP}:3389/tcp` (`xrdp`, `xorgxrdp`), UFW rule `3389/tcp ALLOW IN Anywhere` (IPv4 & IPv6)
- **Redacted Exact Evidence:**
  - External TCP connect probe on `${PROD_IP}:3389`: **OPEN**.
  - `ufw status verbose`: `3389/tcp ALLOW IN Anywhere` and `3389/tcp (v6) ALLOW IN Anywhere`.
  - `ps`: active Xorg session `:10` + interactive Google Chrome (`PID 3828679`) + `wineserver` + `xrdp-chansrv` running under `officemgt`.
- **Attacker Prerequisites:** Unauthenticated internet access; RDP client.
- **Attack Scenario:** An attacker connects to `${PROD_IP}:3389` over RDP and performs low-rate password guessing against `officemgt` using its 6-digit numeric password (no Fail2Ban `xrdp` jail, no UFW rate limit on `3389/tcp`).
- **Realistic Impact:** Direct interactive GUI desktop takeover with immediate access to `officemgt`'s open Chrome profile, terminal, `sudo` privileges, VS Code tunnel, and production DB/secrets.
- **Externally Exploitable:** **Yes**.
- **Safe Verification Steps:** Confirm TCP port `3389` reachability with single SYN/connect check and inspect `ufw status verbose`.
- **Recommended Fix:** Immediately run `ufw delete allow 3389/tcp` and stop/disable `xrdp` / `lightdm` (`systemctl disable --now xrdp xrdp-sesman lightdm`). If remote GUI is ever needed, tunnel it solely over SSH key auth or WireGuard VPN.
- **Regression Test:** External TCP port scan against `${PROD_IP}:3389` must time out / fail (`ufw` rule absent, socket unbound).

---

### `RT-A-03` — Plaintext HTTP (`80/tcp`) Enabled Without HTTPS Redirect + `COOKIE_SECURE=false` + `CORS_ALLOW_INSECURE_ORIGINS=1`
- **Severity:** **High** | **Confidence:** **Confirmed** | **Urgency:** **Immediate (0–48h)**
- **Affected Component:** `http://office.speednetkhulna.com/*`, `/etc/nginx/sites-enabled/office:7-125`, `secrets/.env.production`, `server/controllers/authController.js:194-201`, `server/middleware/partnerAuth.js:174-186`, `server/config/cors.js:54-62`
- **Redacted Exact Evidence:**
  - `curl -i http://office.speednetkhulna.com/` returns `HTTP/1.1 200 OK` (`Content-Length: 2801`, no `301`/`308` redirect).
  - Live API header check `Origin: http://office.speednetkhulna.com` -> `HTTP/1.1 200 OK`, `Access-Control-Allow-Origin: http://office.speednetkhulna.com`, `Access-Control-Allow-Credentials: true`.
  - `.env.production`: `COOKIE_SECURE=false`, `ALLOW_INSECURE_PARTNER_IP=true`, `CORS_ALLOW_INSECURE_ORIGINS=1`.
- **Attacker Prerequisites:** On-path / MITM position (e.g., compromised local Wi-Fi, ISP/upstream network, or captive portal) when a client initiates `http://` before HTTPS HSTS caching takes effect.
- **Attack Scenario:** Because `COOKIE_SECURE=false` omits the `Secure` cookie attribute on `token` (`authController.js:195-199`) and `http://` works cleanly without HTTPS redirection, a network attacker intercepts plaintext `POST /api/auth/login` credentials or replays plaintext `Cookie: token=...` / `partner_token=...` headers (or issues credentialed cross-origin requests from an intercepted `http://office.speednetkhulna.com` origin).
- **Realistic Impact:** Full session hijacking or credential theft for any staff member or partner accessing via `http://`.
- **Externally Exploitable:** **Yes** (conditional on client hitting `http://` and attacker on network path).
- **Safe Verification Steps:** `curl -i http://office.speednetkhulna.com/` and inspect `COOKIE_SECURE` in `.env.production`.
- **Recommended Fix:** Replace port `80` `127.0.0.1:8080` SPA/API proxy with an HTTP->HTTPS `301` redirect (keeping only `/.well-known/acme-challenge/` if needed for Certbot), remove `COOKIE_SECURE=false`, `ALLOW_INSECURE_PARTNER_IP=true`, and `CORS_ALLOW_INSECURE_ORIGINS=1` from `.env.production`, and use domain-root trailing dot over HTTPS (`https://office.speednetkhulna.com.`) for Bangladeshi mobile ISP DPI bypass instead of cleartext HTTP.
- **Regression Test:** CI/smoke check verifying `http://office.speednetkhulna.com/` returns `301` to `https://` and `Set-Cookie` on login always includes `Secure`.

---

### `RT-A-04` — Plaintext HTTP Routing Conflict & Incomplete Partner Portal CSP (`http://partner.speednetkhulna.com` Serves Office SPA)
- **Severity:** **Medium** | **Confidence:** **Confirmed** | **Urgency:** **Short-term (1 week)**
- **Affected Component:** `http://partner.speednetkhulna.com/`, `https://partner.speednetkhulna.com/`, `/etc/nginx/sites-enabled/office:7-125`, `/etc/nginx/sites-enabled/partner-ip:45-102`
- **Redacted Exact Evidence:**
  - `curl -i http://partner.speednetkhulna.com/` returns `HTTP/1.1 200 OK`, `Content-Length: 2801` (exact ETag of Office staff `client/dist/index.html`, not Partner `client-partner/dist/index.html` which is `1484` bytes).
  - `/etc/nginx/sites-enabled/partner-ip:95` sets only `Content-Security-Policy: frame-ancestors 'self'; object-src 'none'; base-uri 'self'` (omits `default-src 'self'` and `script-src 'self'`), sets `SameSite=Lax` cookies (`partnerAuth.js:183`), and omits explicit `ssl_protocols`/`ssl_ciphers`.
- **Attacker Prerequisites:** Reseller navigating to `http://partner.speednetkhulna.com/` (or XSS injection in Partner SPA if ever introduced).
- **Attack Scenario:** Resellers landing on cleartext `http://partner.speednetkhulna.com/` hit the Office staff login screen over HTTP (`server_name _` on `8080`) with `COOKIE_SECURE=false`, risking confusion and cleartext credential interception; additionally, lacking `script-src 'self'` CSP on `partner.speednetkhulna.com` removes browser script-execution defense-in-depth.
- **Realistic Impact:** Credential interception over HTTP and weaker XSS mitigation in `client-partner`.
- **Externally Exploitable:** **Yes** (HTTP misrouting immediately reproducible).
- **Safe Verification Steps:** Compare `curl -sI http://partner.speednetkhulna.com/` vs `curl -sI https://partner.speednetkhulna.com/`.
- **Recommended Fix:** Redirect all `http://` traffic on port 80 to `https://$host$request_uri` (fixes both portals), align `partner-ip` Nginx TLS + full CSP headers (`default-src 'self'; script-src 'self'; ...`) with `office.speednetkhulna.com`.
- **Regression Test:** Assert `http://partner.speednetkhulna.com/` responds `301` -> `https://partner.speednetkhulna.com/`, and `https://partner.speednetkhulna.com/` includes `script-src 'self'`.

---

### `RT-A-05` — Missing DMARC Policy (`_dmarc`) & Permissive SPF (`~all`) on `speednetkhulna.com`
- **Severity:** **Low** | **Confidence:** **Confirmed** | **Urgency:** **Planned hardening (30 days)**
- **Affected Component:** DNS TXT / DMARC for `speednetkhulna.com`
- **Redacted Exact Evidence:**
  - `TXT`: `v=spf1 +a +mx +ip4:${SPF_IP_1} +ip4:${SPF_IP_2} include:spf.web-hosting.com +ip4:${SPF_IP_3} ~all`
  - `_dmarc.speednetkhulna.com`: empty/missing.
- **Attacker Prerequisites:** External attacker able to send forged email using `From: *@speednetkhulna.com`.
- **Attack Scenario:** Without DMARC (`p=quarantine`/`reject`) and strict SPF (`-all`), external attackers can spoof `@speednetkhulna.com` billing or HR emails toward resellers/staff with higher inbox delivery likelihood.
- **Realistic Impact:** Increased phishing success against resellers (fake payment instructions) and employees.
- **Externally Exploitable:** **Yes** (email spoofing).
- **Safe Verification Steps:** Query DNS `TXT` for `speednetkhulna.com` and `_dmarc.speednetkhulna.com`.
- **Recommended Fix:** Publish `_dmarc.speednetkhulna.com` (`v=DMARC1; p=quarantine; rua=mailto:...`), configure DKIM signing for transactional mailers, verify Office VPS mailer authorization in SPF, and tighten `~all` to `-all`.
- **Regression Test:** DNS check verifying `_dmarc` TXT exists and `p=` is `quarantine` or `reject`.
