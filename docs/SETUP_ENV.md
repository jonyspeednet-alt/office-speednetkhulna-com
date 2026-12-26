# Environment Setup (Local vs Production)

## Prerequisites
- **Node.js:** `>= 22.12.0` (matches CI and `server/package.json` `engines`)
- **PostgreSQL:** Local PostgreSQL or SSH tunnel on port `5433`

## Backend configuration

[envLoader.js](../server/utilities/envLoader.js) resolves paths from the repository root. It selects the mode from the process environment before reading files. An explicit `APP_ENV` takes precedence over `NODE_ENV`.

- Production reads `secrets/.env.production`, then `/var/tmp/.speednet_env`.
- Local mode reads `secrets/.env.local`, `.env.local`, `secrets/.env`, `.env`, then `/var/tmp/.speednet_env`.
- The first existing file can override process variables. Later files fill missing values. [env.js](../server/config/env.js) preserves the original process `PORT` for the listener. Check fallback files before starting a local instance to avoid inheriting an unintended database or service configuration.

## Frontend env files (`client/` & `client-partner/`)
- `client/.env.development` -> local Vite dev (`http://localhost:5173`)
- `client/.env.production` -> production build/preview
- `client/.env` -> optional overrides (for example `VITE_API_URL`)
- `client-partner/` -> Partner Portal Vite app (`npm run dev` / `npm run build`), served in production by `server/` when hostname starts with `partner.`

## Additional Services
- `whatsapp-worker/` -> Standalone WhatsApp worker (`PORT=4010` in production via PM2)

## Call Recordings bulk import

See [Call Recordings import prerequisites](CALL_RECORDING_IMPORTS.md) for schema readiness, worker and storage requirements.

Set `CALL_RECORDINGS_IMPORT_SCRATCH` to a private directory on the storage volume. Keep at least 14 GiB free for the source archive, one audio entry, and the worker's free-space reserve. The initial limits are 10 GiB per ZIP, 10,000 archive entries, 32 GiB expanded per ZIP, and 2 GiB per audio file.

PostgreSQL records acknowledged upload parts and completed entries. If the browser loses access to a ZIP after refresh, reselect the same file to resume. The worker resumes unfinished jobs after a restart and releases staging space after a successful import.

## Local run
1. Configure an isolated development database and auth secret. Set `PORT=5000` for Office or `PORT=5001` for Partner. The bare API defaults to 3000.
2. From the repository root, run `npm --prefix server ci`, then `npm --prefix server run dev`.
3. In a separate terminal, run `npm --prefix client ci`, then `npm --prefix client run dev`. For Partner, use `client-partner` in both commands.
4. Check [the dev proxy and readiness response](SOFTWARE_DOCUMENTATION_BN.md#local-checks) before testing login.


## Notes
- Keep production values in the configured production secrets file or the injected platform file. Never commit secrets.
- For local tests, keep secrets in `.env.local` or pass `ATTENDANCE_TEST_DATABASE_URL` when running `npm test` in `server/`.
- Keep office credentials only in `secrets/` (gitignored).
- Never point another project to `${DB_NAME}` or reuse `${DB_USER}`.
