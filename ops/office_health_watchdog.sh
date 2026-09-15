#!/usr/bin/env bash
set -u
APP_ROOT="/home/officemgt/office_app"
WRAPPER="$APP_ROOT/scripts/api_wrapper.sh"
LOG_FILE="$APP_ROOT/logs/health_watchdog.log"
ENV_FILE="$APP_ROOT/.monitor.env"
ALERT_STATE_FILE="$APP_ROOT/logs/watchdog_alert_state.txt"
mkdir -p "$APP_ROOT/logs"

[ -f "$ENV_FILE" ] && source "$ENV_FILE"
WEBHOOK_URL="${MONITOR_WEBHOOK_URL:-}"

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
export HOME="/home/officemgt"
export PATH="/home/officemgt/.nvm/versions/node/v24.13.1/bin:/usr/local/bin:/usr/bin:/bin"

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

active_port="5002"
standby_port="5003"
[ "$active_port" == "5003" ] && standby_port="5002"

a_ok=0; b_ok=0
check_port 5002 && a_ok=1
check_port 5003 && b_ok=1

if [ "$a_ok" -eq 0 ]; then
  echo "$(date -Iseconds) port 5002 unhealthy" >> "$LOG_FILE"
  ensure_running office-api-a 5002
  sleep 2
  check_port 5002 && a_ok=1
fi
if [ "$b_ok" -eq 0 ]; then
  echo "$(date -Iseconds) port 5003 unhealthy" >> "$LOG_FILE"
  ensure_running office-api-b 5003
  sleep 2
  check_port 5003 && b_ok=1
fi

if [ "$a_ok" -eq 0 ] && [ "$b_ok" -eq 1 ] && [ "$active_port" == "5002" ]; then
  pm2 restart office-api-a >/dev/null 2>&1 || true
  echo "$(date -Iseconds) restart office-api-a (5002)" >> "$LOG_FILE"
elif [ "$b_ok" -eq 0 ] && [ "$a_ok" -eq 1 ] && [ "$active_port" == "5003" ]; then
  pm2 restart office-api-b >/dev/null 2>&1 || true
  echo "$(date -Iseconds) restart office-api-b (5003)" >> "$LOG_FILE"
elif [ "$a_ok" -eq 0 ] && [ "$b_ok" -eq 0 ]; then
  echo "$(date -Iseconds) both backends unhealthy -> restarted both" >> "$LOG_FILE"
  send_alert "both backends unhealthy -> restarted both"
fi
pm2 save >/dev/null 2>&1 || true
