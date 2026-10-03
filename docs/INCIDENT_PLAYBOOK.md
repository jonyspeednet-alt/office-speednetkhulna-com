# Incident Playbook (copy-paste ready)
**Scope:** office + partner portals on the new prod server (`${SSH_USER}@${PROD_IP}`, app `/home/${SSH_USER}/office_app`).
All commands run from the office PC via plink (host key pinned, see `ops/deploy.env`), or on-server shell.
Real IPs/secrets live ONLY in `secrets/` + `ops/deploy.env` — never paste them into chat/docs.

## 0. Detect (where to look first)
- `audit_logs`: `SELECT ip_address, action_type, COUNT(*) FROM audit_logs WHERE created_at > NOW() - INTERVAL '15 minutes' AND (action_type LIKE 'LOGIN_FAILED%' OR response_status = 429) GROUP BY 1,2 ORDER BY 3 DESC LIMIT 20;`
- `app_errors` spike: System Logs page (`?source=errors`) or `SELECT source, COUNT(*) FROM app_errors WHERE created_at > NOW() - INTERVAL '1 hour' GROUP BY 1;`
- PM2: `pm2 status office-api-a office-api-b` + `pm2 logs office-api-a --lines 50 --nostream`
- nginx: `sudo tail -100 /var/log/nginx/error.log` (429/500 bursts)
- Health: `curl -s http://127.0.0.1:5002/api/health/ready`, `:5003`, `:8080` (via nginx)

## 1. Contain
### A. Credential-stuffing wave (one IP/account hammering login)
1. Identify: detect query above → attacker IP + targeted identifier.
2. Block IP now: `sudo ufw deny from <IP>` (or nginx `deny <IP>;` + `nginx -t && systemctl reload nginx`).
3. Victim accounts: force password reset + `UPDATE users SET token_version = token_version + 1 WHERE phone = '<phone>';`
4. If wave continues: tighten edge zone (`ops/nginx/edge-rate-limit.conf` values) + reload.

### B. L7 flood (legit users see slowness/timeouts)
1. Confirm: `pm2 status` restarts climbing, DB pool queue, nginx 429/502.
2. Shed load: uncomment/apply zones in `ops/nginx/edge-rate-limit.conf`, `nginx -t && systemctl reload nginx`.
3. Fail over: `bash $APP_ROOT/scripts/switch_api_upstream.sh 5003` (or 5002) to isolate a sick instance.
4. Last resort: Cloudflare proxy ON (orange cloud) per `docs/TLS_DNS_CUTOVER_RUNBOOK.md` Phase 3.

### C. Suspected session theft (one user reports unknown activity)
1. Kill that user's sessions NOW: `UPDATE users SET token_version = token_version + 1 WHERE id = <user_id>;`
2. Export their trail: `SELECT * FROM audit_logs WHERE user_id = <id> ORDER BY created_at DESC LIMIT 100;`
3. If many users / admin account: kill ALL sessions `UPDATE users SET token_version = token_version + 1;` (everyone re-logs in once) + rotate `JWT_SECRET` (all tokens die) + redeploy.
4. Look for `BREAKGLASS_LOGIN` (SN-01) actions in the same window.

### D. Ransomware / deface / DB corruption
1. Stop writes: maintenance page on nginx (or stop PM2 apps: `pm2 stop office-api-a office-api-b`).
2. Do NOT pay. Snapshot disk first if possible.
3. Restore to throwaway DB and verify row counts (see `docs/DB_BACKUP_RESTORE.md`), then promote.
4. Rotate ALL secrets (`JWT_SECRET`, DB password, worker API key, SMS token) + force-logout-all + redeploy.

## 2. Eradicate & Recover
- Patch the hole (this repo → commit → `deploy_all_full`), rotate affected creds, persist IP blocks (fail2ban/ufw).
- Health gates green on 5002 + 5003 + :8080, synthetic monitor green, retake backup.
- Postmortem within 48h: timeline, root cause, drill-date log in `docs/DB_BACKUP_RESTORE.md`.

## 3. Contacts
- On-call: <fill> | Owner escalation: <fill> | Hosting/DC: <fill>
- Alert webhook (`.monitor.env` `MONITOR_WEBHOOK_URL`): verify monthly with a test fire.
