# Deployment Rule (Permanent) — Single Domain Setup

## Deploy trigger (manual only)

- A push or merge to `main` **validates only** — it never touches production.
- Production changes only when someone runs **Actions → CI/CD Deploy → Run workflow** on `main`.
- The push webhook (`/deploy-webhook`) is retired; do not re-enable it without also removing the Actions deploy job, so exactly one path can deploy.
- `whatsapp-worker/` is not part of the CI bundle — deploy it with `ops/deploy_all_full.ps1` or manually (`rsync` + `npm ci --omit=dev` + `pm2 reload whatsapp-worker`).


All deployment goes through `office.speednetkhulna.com` only.

Frontend (nginx docroot):
- `/home/officemgt/office_app/client/dist/index.html`
- `/home/officemgt/office_app/client/dist/assets/`

Backend:
- `/home/officemgt/office_app/server`

nginx site config: `/etc/nginx/sites-enabled/office` (upstream office_backend → 127.0.0.1:5002 primary, 5003 backup).

`my.speednetkhulna.com` is no longer used.
