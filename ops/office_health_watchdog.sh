#!/usr/bin/env bash
set -u
APP_ROOT="/home/speeuvmq/office_app"
WRAPPER="$APP_ROOT/scripts/api_wrapper.sh"
LOG_FILE="$APP_ROOT/logs/health_watchdog.log"
HTACCESS="/home/speeuvmq/office.speednetkhulna.com/.htaccess"
ENV_FILE="$APP_ROOT/.monitor.env"
ALERT_STATE_FILE="$APP_ROOT/logs/watchdog_alert_state.txt"
mkdir -p "$APP_ROOT/logs"

[ -f "$ENV_FILE" ] && source "$ENV_FILE"
WEBHOOK_URL="${MONITOR_WEBHOOK_URL:-}"

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
export HOME="/home/speeuvmq"
export PATH="/home/speeuvmq/.nvm/versions/node/v24.13.1/bin:/usr/local/bin:/usr/bin:/bin"

send_alert() {
  local text="$1"
  [ -z "$WEBHOOK_URL" ] && return 0
  local now=$(date +%s)
  local last=0
  [ -f "$ALERT_STATE_FILE" ] && last=$(cat "$ALERT_STATE_FILE" 2>/dev/null || echo 0)
  [ $((now-last)) -lt 120 ] && return 0
  echo "$now" > "$ALERT_STATE_FILE"
  local payload="{\"text\":\"office watchdog: $text @ $(date -Iseconds)\"}"
  curl -k -s -m 8 -X POST -H "Content-Type: application/json" -d "$payload" "$WEBHOOK_URL" >/dev/null 2>&1 || true
}

check_port() {
  local p="$1"
  local code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$p/api/health/ready" || echo 000)
  [ "$code" == "200" ]
}

ensure_running() {
  local name="$1"
  local port="$2"
  local pid_file="$APP_ROOT/run/${name}.pid"
  if [ -f "$pid_file" ]; then
    local pid=$(cat "$pid_file")
    if kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  rm -f "$pid_file"
  nohup env PORT="$port" bash "$WRAPPER" "$name" >/dev/null 2>&1 &
  local new_pid=$!
  echo "$(date -Iseconds) started $name on port $port (pid=$new_pid)" >> "$LOG_FILE"
  send_alert "started $name on port $port"
}

active_port=$(grep -Eo '127.0.0.1:500[01]/api/' "$HTACCESS" 2>/dev/null | head -1 | sed -E 's#.*:(500[01]).*#\1#')
[ -z "$active_port" ] && active_port="5000"
standby_port="5001"
[ "$active_port" == "5001" ] && standby_port="5000"

a_ok=0; b_ok=0
check_port 5000 && a_ok=1
check_port 5001 && b_ok=1

if [ "$a_ok" -eq 0 ]; then
  echo "$(date -Iseconds) port 5000 unhealthy" >> "$LOG_FILE"
  ensure_running office-api-a 5000
  sleep 2
  check_port 5000 && a_ok=1
fi
if [ "$b_ok" -eq 0 ]; then
  echo "$(date -Iseconds) port 5001 unhealthy" >> "$LOG_FILE"
  ensure_running office-api-b 5001
  sleep 2
  check_port 5001 && b_ok=1
fi

if [ "$a_ok" -eq 0 ] && [ "$b_ok" -eq 1 ] && [ "$active_port" == "5000" ]; then
  sed -Ei 's#http://127.0.0.1:500[01]/api/#http://127.0.0.1:5001/api/#g' "$HTACCESS"
  echo "$(date -Iseconds) switch upstream 5000 -> 5001" >> "$LOG_FILE"
elif [ "$b_ok" -eq 0 ] && [ "$a_ok" -eq 1 ] && [ "$active_port" == "5001" ]; then
  sed -Ei 's#http://127.0.0.1:500[01]/api/#http://127.0.0.1:5000/api/#g' "$HTACCESS"
  echo "$(date -Iseconds) switch upstream 5001 -> 5000" >> "$LOG_FILE"
elif [ "$a_ok" -eq 0 ] && [ "$b_ok" -eq 0 ]; then
  echo "$(date -Iseconds) both backends unhealthy -> restarted both" >> "$LOG_FILE"
  send_alert "both backends unhealthy -> restarted both"
fi
