> **Status: RETIRED (2026-12-08).** Push-driven auto-deploy is disabled by owner
> decision. Merging to `main` no longer deploys anything; production changes only
> through a manual run of **Actions → CI/CD Deploy → Run workflow**. See
> [GitHub deployment (manual)](GITHUB_DEPLOYMENT.md).
>
> This page is kept as the record of how the pull-model deploy worked and as the
> restore procedure if it is ever needed again.

## Why it was retired

Two deploy paths ran at the same time (this webhook and the GitHub Actions SSH
job). Deliveries returned HTTP 200 within a second, but the detached
`deploy_from_github.sh` did not make the site live — GitHub Actions had to finish
the deploy every time. A silent second path is worse than no second path: it
looked healthy while doing nothing, and it was the only path that also shipped
`whatsapp-worker/`.

## Restore procedure

1. Re-enable the GitHub push webhook (Settings → Webhooks, or `PATCH /repos/<owner>/<repo>/hooks/<id>` with `{"active": true}`).
2. Start the listener on the server: `pm2 start ecosystem.config.js --only github-webhook --env production && pm2 save`.
3. Re-add the nginx `location /deploy-webhook` proxy to `127.0.0.1:4567` if it was removed.
4. Push a trivial commit to `main` and confirm `logs/github_deploy_*.log` ends with `DONE: auto-deploy <sha> live`.
5. Remove the Actions deploy job (or keep it as the manual fallback) so only one path deploys.

# GitHub Auto-Deploy (pull model) — original design

Push to `main` → GitHub webhook → server pulls + builds + rolling-reloads PM2.
Runner-to-server SSH is NOT used (US runners can't reach port 22 — ISP edge block).
The server only makes **outbound** connections to github.com.

## Architecture

```
git push main
  → GitHub POST https://office.speednetkhulna.com/deploy-webhook (HMAC-SHA256)
  → nginx (office 443) → 127.0.0.1:4567 (github-webhook, PM2)
  → verifies signature + repo + ref → 202 immediately
  → bash server/scripts/deploy_from_github.sh (detached, flock-serialized)
      fetch origin/main → syntax check → backup → rsync → npm ci
      → client build → atomic dist swap → PM2 rolling reload (health-gated)
      → failure anywhere = automatic rollback to previous SHA
```

## Files

| File | Purpose |
|---|---|
| `server/webhook/deployWebhook.js` | Listener, node built-ins only (no npm deps) |
| `server/scripts/deploy_from_github.sh` | Fetch/build/deploy/rollback script (LF, chmod +x) |
| `ecosystem.config.js` | `github-webhook` app (port 4567, loopback) |

## Server layout

- Repo clone (deploy source): `/home/officemgt/office_repo` (branch `main`, origin via SSH deploy key)
- Live app: `/home/officemgt/office_app` (untouched layout; `.git` there is legacy/unused)
- Webhook secret: `/home/officemgt/office_app/secrets/.webhook_secret` (chmod 600)
- Deploy SSH key: `/home/officemgt/.ssh/github_deploy` (+ `.pub`), used ONLY for `github.com` (see `~/.ssh/config`)
- Logs: `logs/github_deploy_*.log`, `logs/webhook-*.log` (via PM2)
- Backups: `.deploy_backups/<timestamp>-<sha>/` (last 5 kept)

## GitHub repo settings (manual, done once)

1. **Deploy key** (read-only): repo → Settings → Deploy keys → Add
   - Title: `officemgt-prod-pull`, allow write: OFF
   - Key: contents of `/home/officemgt/.ssh/github_deploy.pub`
2. **Webhook**: repo → Settings → Webhooks → Add webhook
   - Payload URL: `https://office.speednetkhulna.com/deploy-webhook`
   - Content type: `application/json`
   - Secret: value from server `secrets/.webhook_secret`
   - Events: **Just the push event**
   - Active: ON. After adding, GitHub sends a `ping` → listener answers `pong`
     (check webhook "Recent Deliveries" → green 200).

## Verify

```bash
# listener alive (from server)
curl -s -m 5 http://127.0.0.1:4567/deploy-webhook -X POST -d '{}'  # → 403 bad signature (expected)
# public route (nginx → listener)
curl -s -m 8 -o /dev/null -w '%{http_code}\n' -X POST https://office.speednetkhulna.com/deploy-webhook -d '{}'  # → 403
pm2 logs github-webhook --lines 20
ls -t /home/officemgt/office_app/logs/github_deploy_*.log | head -1 | xargs tail -30
```

Full drill: push any small commit to `main` → GitHub delivery 202 → new
`github_deploy_*.log` ends with `DONE: auto-deploy <sha> live`.

## Notes / gotchas

- PC deploy (`deploy_all_full`) still works and coexists — do NOT run both at the same time (webhook serializes against itself; PC script does not check the lock).
- First clone needs the deploy key in place, otherwise `git fetch` fails (private repo).
- Frontend builds ON the server (`npm ci` + `vite build` in office_repo/client) — takes a few minutes, needs the 15GB RAM box (fine).
- Rollback restores server/, dist/, worker, ecosystem.config.js from `.deploy_backups/` and reloads PM2.
