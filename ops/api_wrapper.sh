#!/usr/bin/env bash
set -u
APP_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
INSTANCE_NAME="${1:-office-api}"
PORT="${PORT:-5002}"
LOG_DIR="$APP_ROOT/logs"
WRAPPER_LOG="$LOG_DIR/wrapper_${INSTANCE_NAME}.log"
PID_FILE="$APP_ROOT/run/${INSTANCE_NAME}.pid"
MAX_RESTART_DELAY=30

mkdir -p "$APP_ROOT/run" "$LOG_DIR"

export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
NODE_BIN="$(command -v node)"
if [ -z "$NODE_BIN" ]; then
  echo "$(date -Iseconds) ERROR: node not found" >> "$WRAPPER_LOG"
  exit 1
fi

export NODE_ENV="${NODE_ENV:-production}"
export PORT
ENV_FILE="$APP_ROOT/.env"
[ -f "$ENV_FILE" ] && set -a && source "$ENV_FILE" && set +a

echo "$$" > "$PID_FILE"

cleanup() {
  if [ -n "${child_pid:-}" ] && kill -0 "$child_pid" 2>/dev/null; then
    kill -TERM "$child_pid" 2>/dev/null
    wait "$child_pid" 2>/dev/null
  fi
  rm -f "$PID_FILE"
  exit 0
}
trap cleanup SIGTERM SIGINT SIGQUIT

restart_delay=1
while true; do
  echo "$(date -Iseconds) [${INSTANCE_NAME}] starting on port $PORT" >> "$WRAPPER_LOG"
  cd "$APP_ROOT"
  "$NODE_BIN" server/index.js >> "$LOG_DIR/${INSTANCE_NAME}_app.log" 2>&1 &
  child_pid=$!
  wait "$child_pid" 2>/dev/null
  EXIT_CODE=$?
  echo "$(date -Iseconds) [${INSTANCE_NAME}] exited code=$EXIT_CODE" >> "$WRAPPER_LOG"
  if [ "$EXIT_CODE" -eq 143 ] || [ "$EXIT_CODE" -eq 130 ] || [ "$EXIT_CODE" -eq 0 ]; then
    rm -f "$PID_FILE"
    exit 0
  fi
  sleep "$restart_delay"
  [ "$restart_delay" -lt "$MAX_RESTART_DELAY" ] && restart_delay=$((restart_delay * 2))
done
