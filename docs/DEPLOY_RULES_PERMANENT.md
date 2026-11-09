# Deployment Rule (Permanent) — Single Domain Setup

All deployment goes through `office.speednetkhulna.com` only.

Frontend (nginx docroot):
- `/home/officemgt/office_app/client/dist/index.html`
- `/home/officemgt/office_app/client/dist/assets/`

Backend:
- `/home/officemgt/office_app/server`

nginx site config: `/etc/nginx/sites-enabled/office` (upstream office_backend → 127.0.0.1:5002 primary, 5003 backup).

`my.speednetkhulna.com` is no longer used.
