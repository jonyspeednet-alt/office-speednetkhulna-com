# DB Backup & Restore (PostgreSQL office_db)

## Backup Overview (active since 2026-09-16)

Two daily cron jobs on the production server (all air out to `backups/backup.log`):

| Time | Script | Content |
|------|--------|---------|
| 02:30 | `server/scripts/office_pg_backup.sh` | PostgreSQL dump |
| 02:45 | `server/scripts/office_files_backup.sh` | uploads/, WhatsApp session, secrets |

Both upload **encrypted** to Mega (`mega-crypt:`) via rclone; 30-day retention local + cloud.

## Automated DB Backup

| Item | Value |
|------|-------|
| Script | `/home/officemgt/office_app/server/scripts/office_pg_backup.sh` |
| Local dest | `/home/officemgt/office_app/backups/db/office_db_<TS>.dump` |
| Cloud dest | **Encrypted Mega.nz** (`mega-crypt:`) — primary since 2026-09-16; **`gdrive-crypt:`** kept as fallback (shared client_id retires 2026) |
| Format | `pg_dump -Fc -Z9` (custom, compressed) |
| Retention | 30 days (local + cloud `--min-age 30d`) |
| Size | ~71 MB per dump |

## Automated Files Backup (non-DB data)

| Item | Value |
|------|-------|
| Script | `/home/officemgt/office_app/server/scripts/office_files_backup.sh` |
| Local dest | `/home/officemgt/office_app/backups/files/office_files_<TS>.tar.gz` |
| Cloud dest | **Encrypted Mega** (`mega-crypt:files/`) |
| Contents | `uploads/`, `whatsapp-worker/.wwebjs_auth` (WA session), `server/reports/`, `secrets/.env.production`, `secrets/mikrotik_support_devices.enc.json` (only existing paths are packed) |
| Retention | 30 days (local + cloud `--min-age 30d`) |
| Size | ~92 MB per tar |

### Manual run
```bash
bash /home/officemgt/office_app/server/scripts/office_pg_backup.sh
bash /home/officemgt/office_app/server/scripts/office_files_backup.sh
```

### rclone config
- Config: `/home/officemgt/.config/rclone/rclone.conf` (chmod 600, server-only — never commit)
- Remotes: `mega:` (auth) + `mega-crypt:` (encrypted overlay, remote `mega:office-db-backup`)
  - Subfolders: root = DB dumps, `files/` = file tars
- ⚠️ Mega account must have been logged into via browser at least once, or rclone fails (encryption keys requirement).
- ⚠️ rclone Google Drive remotes (`gdrive:`, `gdrive-crypt:`) still configured but shared client_id retired 2026. Switch primary back only after creating own client_id.

## Restore (pg_restore for custom-format dumps)

Custom-format `.dump` files restore with `pg_restore` (not psql):

```bash
# 1. Create an empty database
createdb -h localhost -U office_mgr office_db_restore

# 2. Restore (drops/recreates objects)
pg_restore -h localhost -U office_mgr --no-owner --role=office_mgr \
  -d office_db_restore /home/officemgt/office_app/backups/db/office_db_<TS>.dump

# 3. Verify
psql -h localhost -U office_mgr -d office_db_restore -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"
```

### Restore to the live DB (last resort)
```bash
# Stop WhatsApp worker + dump current state first, then:
pg_restore -h localhost -U office_mgr --no-owner --role=office_mgr \
  --clean --if-exists -d office_db /path/to/office_db_<TS>.dump
```

## Legacy (2026-03-26, plain SQL)
`main_db_backup_20260326_133547.sql.gz` is a plain SQL dump:

```bash
gunzip -c main_db_backup_20260326_133547.sql.gz | psql -h <host> -U <user> -d <database>
```

The dump was created with `--no-owner` and `--no-privileges`.

## Notes
- Verify a restore periodically (throwaway DB) to confirm dump integrity.
- `pg_restore --list file.dump` is a cheap integrity check.
- Backups contain PII — never copy `.dump`/rclone.conf outside the server unencrypted.