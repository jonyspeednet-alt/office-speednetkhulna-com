#!/usr/bin/env bash
export HOME="${HOME:-/home/officemgt}"
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
export PM2_HOME="$HOME/.pm2"
export PATH="/home/officemgt/.nvm/versions/node/v24.13.1/bin:/usr/local/bin:/usr/bin:/bin"

APP_ROOT="/home/officemgt/office_app"
LOCK_FILE="$APP_ROOT/run/auto_restart.lock"
LOG_FILE="$APP_ROOT/logs/auto_restart.log"
mkdir -p "$APP_ROOT/run" "$APP_ROOT/logs"

# Self-repair: normalize line endings of all app scripts (CRLF uploads break bash)
sed -i 's/\r$//' "$APP_ROOT"/scripts/*.sh 2>/dev/null

exec 200>"$LOCK_FILE"
flock -n 200 || exit 0

cd "$APP_ROOT"
pm2 resurrect 2>/dev/null
sleep 2

alive() { curl -sf -m 2 "$1" >/dev/null 2>&1; }
if alive http://127.0.0.1:5002/api/health/live || alive http://127.0.0.1:5003/api/health/live; then
  echo "$(date -Iseconds) OK via resurrect" >> "$LOG_FILE"
  exit 0
fi

pm2 start ecosystem.config.js --only office-api-a,office-api-b --update-env 2>>"$LOG_FILE"
pm2 save 2>>"$LOG_FILE"

for i in 1 2 3 4 5; do
  if alive http://127.0.0.1:5002/api/health/live; then
    echo "$(date -Iseconds) OK port 5002" >> "$LOG_FILE"
    exit 0
  fi
  sleep 2
done

echo "$(date -Iseconds) FAILED" >> "$LOG_FILE"
exit 1
