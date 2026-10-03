# TLS + DNS Cutover + DDoS Runbook
**Goal:** close audit rows C1 (plaintext HTTP), C2 (bare-IP origin), H1/H2 (edge flood + SPOF awareness), L3/L4 (volumetric).
**Verified 2026-10-03:** `office.speednetkhulna.com` + `partner.speednetkhulna.com` → `${OLD_SERVER_IP}` (old/shared hosting — real value in `secrets/ACCESS_CREDENTIALS.md`, never in repo). New prod serves **HTTP-only on bare IP** (TCP 443 closed). So users currently write to TWO different backends/DBs — cutover needs a split-brain guard.

## Phase 0 — Prepare (any day, no downtime)
- [ ] Lower DNS TTL for `office.` + `partner.` to 300 (24h before cutover).
- [ ] Confirm new-server firewall: allow 80/443 from anywhere; keep 22 restricted to office PC IP; 5002/5003/4010 loopback-only (`ss -ltnp` check).
- [ ] Take fresh backup + **restore-drill to throwaway DB**, log date + table count in `docs/DB_BACKUP_RESTORE.md`.
- [ ] Put OLD site in read-only/maintenance banner during the window (prevents split-brain writes to the old DB).

## Phase 1 — TLS on new server (~30 min)
- [ ] `apt install certbot python3-certbot-nginx`
- [ ] Install `ops/nginx/office-tls.conf` (replace `${OFFICE_DOMAIN}`), keep `office` 8080 site as-is behind it.
- [ ] `certbot --nginx -d <office-domain>` → `nginx -t && systemctl reload nginx`
- [ ] Verify: `curl -sI http://<domain>` → 301; `curl -sI https://<domain>` → 200 + HSTS; login cookie shows `Secure`.
- [ ] Remove/disable any bare-IP `:80` default vhost that serves the app over plaintext (origin-hiding, C2).

## Phase 2 — DNS cutover (~15 min + TTL wait)
- [ ] Final `pg_dump` on OLD (if it took writes) → reconcile against NEW before switching.
- [ ] Switch A records `office.` + `partner.` → new server IP.
- [ ] Watch `access.log` on NEW for real user traffic; keep OLD read-only for 48h, then retire.
- [ ] Re-issue/renew cert auto-renew cron check (`certbot renew --dry-run`).

## Phase 3 — Edge hardening (same week)
- [ ] Wire `ops/nginx/edge-rate-limit.conf` zones into the 443 vhost (`limit_req` + `limit_conn`), `nginx -t && reload`.
- [ ] Optional but recommended: Cloudflare proxy (orange cloud) in front — absorbs L3/L4 volumetric + cheap L7 bot flood before it reaches the VPS. Set SSL mode Full (Strict) + Always-Use-HTTPS.
- [ ] fail2ban on `error.log` 429 bursts (optional; nginx zones already shed).

## Phase 4 — Steady state
- [ ] Monthly: restore-drill + log it. Quarterly: review `limit_req` 503 rates vs legit office traffic (shared-IP tuning).
- [ ] Keep bare-IP origin firewalled (only Cloudflare/office IPs if proxied) so attackers can't bypass the edge by hitting the IP directly.

## Rollback
- DNS back to old IP (TTL 300 → ~5 min). New server keeps serving; no data loss if OLD stayed read-only during the window.
