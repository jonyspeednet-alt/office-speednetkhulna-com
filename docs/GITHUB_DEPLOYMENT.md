# GitHub deployment (manual only)

Deployment to production is **manual by owner decision**. A push or merge to `main` never changes production — it only validates the commit. Someone must start the deploy on purpose.

## Deploy from GitHub

1. Open **Actions → CI/CD Deploy → Run workflow**
2. Branch: `main`
3. Reason: short text (appears in the run name, e.g. `Manual deploy - invoice fix`)
4. Run

What happens:

| Phase | Jobs |
|---|---|
| Gates (~4 min) | secrets scan, server `npm ci` + `node --check` + tests on disposable Postgres, client lint + build, partner build |
| Deploy (~1 min) | `ops/github-deploy.cjs` over SSH to the production host |
| Verify | waits until the live page reports the deployed commit and `/api/health/ready` answers |

The deploy job is skipped for pull requests and for pushes. It also short-circuits when the live site already serves the target commit, so a re-run is safe.

## What a push to `main` does

Validation only:

- tracked-file secrets scan
- server dependency install, JavaScript syntax check, security regression tests
- client and partner builds, each verified for CSP, release marker and a non-empty entry bundle

No SSH, no PM2 reload, no production change.

## What the deploy step does

`ops/github-deploy.cjs` builds a bundle (`server/`, both `dist/` folders, `ecosystem.config.js`), uploads it to `$DEPLOY_ROOT/.deploy_tmp/ci-<sha>-<random>/`, and runs a remote script that:

1. preflight-checks PM2 apps `office-api-a` (5002) and `office-api-b` (5003)
2. takes the shared `logs/github_deploy.lock` (waits up to 180 s)
3. installs production dependencies in the release directory
4. backs up `server/`, `ecosystem.config.js` and both `dist/` folders to `.deploy_backups/ci-<sha>-<timestamp>/`
5. rsyncs `server/` into the live tree, leaving `.env*`, `secrets/`, `uploads/`, `reports/`, `logs/`, `data/` and `.wwebjs_*` untouched
6. swaps both frontend `dist/` folders
7. applies `server/migrations/20261005_reconciliation_statuses.sql` after confirming the connected database name
8. reloads `office-api-a`, waits for readiness, reloads `office-api-b`, waits for readiness, then checks the public page and `/api/health/ready`
9. on any failure after mutation, restores the backup and reloads the workers

Private detail goes to `$DEPLOY_ROOT/.deploy_tmp/ci-<sha>-*/deployment.log` on the server. GitHub only receives fixed `DEPLOY_STAGE ...` lines.

## What it does not deploy

- `whatsapp-worker/` — the CI bundle does not include it. Deploy worker changes with `ops/deploy_all_full.ps1`, or by rsyncing `whatsapp-worker/`, running `npm ci --omit=dev` there and `pm2 reload whatsapp-worker`.
- `.env` files and `secrets/` — edit on the server.
- Database schema beyond the one migration listed above.

## Rollback

A failed deploy restores itself. To roll back a deploy that reported success but misbehaves:

```bash
cd ~/office_app
ls -t .deploy_backups | head -5
rsync -a --delete .deploy_backups/ci-<sha>-<ts>/server/ server/
rsync -a --delete .deploy_backups/ci-<sha>-<ts>/client/dist/ client/dist/
rsync -a --delete .deploy_backups/ci-<sha>-<ts>/client-partner/dist/ client-partner/dist/
pm2 reload ecosystem.config.js --only office-api-a,office-api-b --env production
```

## Push webhook

The old push-driven webhook (`/deploy-webhook` → `github-webhook` on port 4567 → `server/scripts/deploy_from_github.sh`) is disabled. See [GitHub Auto-Deploy (retired)](GITHUB_AUTO_DEPLOY.md) for the history and the steps to bring it back.

## Requirements on the server

Production environment file, Node >= 22.12, npm, PM2 with both API workers, rsync and curl. GitHub repository secrets: `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER`, `DEPLOY_PASSWORD`, `DEPLOY_HOST_FINGERPRINT` (pinned `SHA256:` host key), `DEPLOY_ROOT`.
