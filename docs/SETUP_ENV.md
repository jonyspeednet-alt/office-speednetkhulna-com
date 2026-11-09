# Environment Setup (Local vs Production)

## Backend env files
- `.env.local` -> local dev setup
- `.env.production` -> production setup
- `server/index.js` loads env in this order:
  - `.env.production` when `APP_ENV=production`
  - `.env.local` otherwise
  - then fallback `.env` (missing keys only)

## Frontend env files
- `client/.env.development` -> local Vite dev
- `client/.env.production` -> production build/preview
- `client/.env` -> optional overrides (for example `VITE_API_URL`)

## Local run
1. Double-click `run-local.bat` (project root)
2. Open `http://localhost:5173`

The local backend starts with Node.js watch mode and automatically restarts when server source files change. If port 5000 was already occupied by a backend started without watch mode, stop that backend once and run `run-local.bat` again; the launcher keeps an existing port-5000 process rather than replacing it.

## Notes
- Before production deploy, ensure `.env.production` has real secrets.
- For local tests, keep secrets in `.env.local`.
- Local DB tunnel uses PuTTY `plink` by default. To use SSH key:
  - `USE_SSH_KEY=1`
  - `SSH_KEY_FILE=D:\\office.speednetkhulna.com\\secrets\\ssh_key` (optional; default path)
- Keep office credentials only in this project. Current local snapshot lives in `secrets/office.credentials.local.md`.
- Never point another project to `${DB_NAME}` or reuse `${DB_USER}`.
