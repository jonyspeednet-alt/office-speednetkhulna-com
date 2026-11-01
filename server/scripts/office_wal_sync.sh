#!/usr/bin/env bash
# ==============================================================================
# SPEEDNET OFFICE - POSTGRESQL WAL ARCHIVE & CLOUD SYNC
# ==============================================================================
# Syncs WAL archives from local /home/officemgt/office_app/backups/wal to Mega.nz (mega-crypt:wal/)
# Purges local WAL archives older than 7 days to maintain storage hygiene.

set -euo pipefail

APP_ROOT="/home/officemgt/office_app"
WAL_DIR="${APP_ROOT}/backups/wal"
LOG_FILE="${APP_ROOT}/backups/backup.log"
LOCK_DIR="${APP_ROOT}/backups/wal_sync.lock"

# Ensure directories exist
mkdir -p "${WAL_DIR}"

# Lock mechanism to avoid duplicate parallel syncs
if ! mkdir "${LOCK_DIR}" 2>/dev/null; then
  exit 0
fi

trap 'rm -rf "${LOCK_DIR}"' EXIT

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] [WAL-SYNC] $1" >> "${LOG_FILE}"
}

log "Starting WAL cloud sync to Mega.nz (mega-crypt:wal/)..."

# 1. Sync local WAL archives to Mega.nz cloud storage
if command -v rclone >/dev/null 2>&1; then
  rclone sync "${WAL_DIR}" mega-crypt:wal/ >> "${LOG_FILE}" 2>&1 || log "WARNING: rclone WAL sync failed or partial"
  log "WAL cloud sync complete."
else
  log "WARNING: rclone not found, skipped cloud sync"
fi

# 2. Cleanup local WAL files older than 7 days
log "Purging local WAL archives older than 7 days..."
find "${WAL_DIR}" -maxdepth 1 -type f -mtime +7 -exec rm -f {} \;

log "WAL sync process finished successfully."
