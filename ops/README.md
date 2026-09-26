# Ops Scripts

Use these scripts from the repo root (or run directly from `ops/`).

Local development:
- `run-local.bat` (project root) -> Local dev (DB tunnel + backend + frontend)
  - Tunnel helpers: `ops/start_db_tunnel.ps1`, `ops/db_tunnel_watchdog.ps1`

Production deploy:
- `ops/deploy_all_full.bat` -> Full production deploy (Windows)
- `ops/deploy_all_full.ps1` -> Full production deploy (PowerShell)
- `ops/deploy_all_full.sh` -> Full production deploy (Linux/macOS)
  - NOTE: minimal path - no WhatsApp/hash-gates/crontab management; use deploy_all_full.ps1 for full deploy
  - Deploy assets: `ops/office_spa.htaccess`

Logs:
- Stored in `ops/logs/`
