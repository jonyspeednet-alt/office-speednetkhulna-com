# DB Backup & Restore (PostgreSQL office_db)

## Backup Overview (active & WAL-enabled since 2026-10-28)

Cron jobs on the production server (all logs in `backups/backup.log`):

| Time | Script | Content |
|------|--------|---------|
| 02:30 | `server/scripts/office_pg_backup.sh` | Daily full PostgreSQL dump |
| 02:45 | `server/scripts/office_files_backup.sh` | uploads/, WhatsApp session, secrets |
| Every 15 min | `server/scripts/office_wal_sync.sh` | Continuous WAL logs (PITR) to Mega.nz |

All backups upload **encrypted** to Mega (`mega-crypt:`) via rclone.
- Full Dumps Retention: 30 days (local + cloud)
- WAL Archives Retention: 7 days (local + cloud)

## Automated DB Backup (Daily Base Dump)

| Item | Value |
|------|-------|
| Script | `/home/officemgt/office_app/server/scripts/office_pg_backup.sh` |
| Local dest | `/home/officemgt/office_app/backups/db/office_db_<TS>.dump` |
| Cloud dest | **Encrypted Mega.nz** (`mega-crypt:`) — primary since 2026-09-16 |
| Format | `pg_dump -Fc -Z9` (custom, compressed) |
| Retention | 30 days (local + cloud `--min-age 30d`) |
| Size | ~69 MB per dump |

## Continuous WAL Archiving & PITR (Sub-minute Recovery)

| Item | Value |
|------|-------|
| Config | `/etc/postgresql/16/main/conf.d/wal_archiving.conf` (`archive_mode = on`) |
| Local WAL dir | `/home/officemgt/office_app/backups/wal/` |
| Cloud WAL dir | **Encrypted Mega.nz** (`mega-crypt:wal/`) |
| Sync Script | `/home/officemgt/office_app/server/scripts/office_wal_sync.sh` (runs every 15 min) |
| Retention | 7 days local & cloud |
| RPO Target | **< 1 Minute** (Point-in-Time Recovery to any specific minute/second) |

## Automated Files Backup (non-DB data)

| Item | Value |
|------|-------|
| Script | `/home/officemgt/office_app/server/scripts/office_files_backup.sh` |
| Local dest | `/home/officemgt/office_app/backups/files/office_files_<TS>.tar.gz` |
| Cloud dest | **Encrypted Mega** (`mega-crypt:files/`) |
| Contents | `uploads/`, `whatsapp-worker/.wwebjs_auth` (WA session), `server/reports/`, `secrets/.env.production` |
| Retention | 30 days (local + cloud) |

### Manual Run
```bash
# Force DB Base Dump
bash /home/officemgt/office_app/server/scripts/office_pg_backup.sh

# Force WAL Cloud Sync
bash /home/officemgt/office_app/server/scripts/office_wal_sync.sh

# Force Files Backup
bash /home/officemgt/office_app/server/scripts/office_files_backup.sh
```

## Point-in-Time Recovery (PITR) Guide (Exact-Minute Disaster Recovery)

In the event of an attack, data corruption, or accidental deletion at e.g. **4:59 PM (16:59:00)**:

### Step 1: Stop live app services
```bash
pm2 stop all
```

### Step 2: Restore the latest Base Backup to a target recovery directory or DB
```bash
# Create empty restore DB
createdb -h 127.0.0.1 -U office_mgr office_db_pitr

# Restore base dump
pg_restore -h 127.0.0.1 -U office_mgr --no-owner --role=office_mgr \
  -d office_db_pitr /home/officemgt/office_app/backups/db/office_db_<LATEST_BEFORE_INCIDENT>.dump
```

### Step 3: Replay WAL logs up to the exact target minute (e.g. 16:58:00)
Configure PostgreSQL recovery target in `/etc/postgresql/16/main/conf.d/pitr_recovery.conf`:
```ini
restore_command = 'cp /home/officemgt/office_app/backups/wal/%f %p'
recovery_target_time = '2026-10-28 16:58:00+06'
recovery_target_action = 'promote'
```
Touch the recovery signal file:
```bash
touch /var/lib/postgresql/16/main/recovery.signal
```

### Step 4: Restart PostgreSQL to execute recovery
```bash
sudo systemctl restart postgresql
```
PostgreSQL will read WAL archives from `/home/officemgt/office_app/backups/wal/` and replay every transaction up to `16:58:00`, skipping the incident at `16:59:00`.

### Step 5: Verify and promote to live DB
```bash
# Remove recovery signal and config when complete
rm -f /var/lib/postgresql/16/main/recovery.signal
rm -f /etc/postgresql/16/main/conf.d/pitr_recovery.conf
pm2 start all
```

## Standard Dump Restore (pg_restore)

Custom-format `.dump` files restore with `pg_restore`:

```bash
# 1. Create an empty database
createdb -h localhost -U office_mgr office_db_restore

# 2. Restore
pg_restore -h localhost -U office_mgr --no-owner --role=office_mgr \
  -d office_db_restore /home/officemgt/office_app/backups/db/office_db_<TS>.dump

# 3. Verify
psql -h localhost -U office_mgr -d office_db_restore -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"
```

## Notes
- Verify a restore periodically (throwaway DB) to confirm dump integrity.
- `pg_restore --list file.dump` is a cheap integrity check.
- Backups contain PII — never copy `.dump`/rclone.conf outside the server unencrypted.