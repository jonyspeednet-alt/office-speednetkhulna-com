#!/usr/bin/env bash

set -euo pipefail

# Load ops/deploy.env (consistent with deploy_all_full.ps1)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/deploy.env" ]; then
    set -a
    source "$SCRIPT_DIR/deploy.env"
    set +a
fi

# Parse SSH_SERVER=user@host format
if [ -n "${SSH_SERVER:-}" ]; then
    SSH_USER="${SSH_SERVER%%@*}"
    SSH_HOST="${SSH_SERVER##*@}"
elif [ -n "${SSH_HOST:-}" ]; then
    SSH_USER="${SSH_USER:-officemgt}"
else
    echo "[FullDeploy][ERROR] SSH_SERVER or SSH_HOST required in deploy.env" >&2
    exit 1
fi

SERVER="${SSH_USER}@${SSH_HOST}"
PORT="${PORT:-${SSH_PORT:-22}}"
PASSWORD="${PASSWORD:-${SSH_PASSWORD:-[REDACTED]}}"
REMOTE_ROOT="${REMOTE_ROOT:-/home/officemgt/office_app}"
SKIP_NPM_INSTALL=0
SKIP_FRONTEND_BUILD=0
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-npm-install)
      SKIP_NPM_INSTALL=1
      shift
      ;;
    --skip-frontend-build)
      SKIP_FRONTEND_BUILD=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./deploy_all_full.sh [options]

Options:
  --skip-npm-install      Skip remote npm install
  --skip-frontend-build   Skip local frontend build
  --dry-run               Print commands without executing deploy actions
  -h, --help              Show help

Env overrides (from ops/deploy.env):
  SSH_SERVER, SSH_PORT, SSH_PASSWORD
  REMOTE_ROOT
EOF
      exit 0
      ;;
    *)
      echo "[FullDeploy][ERROR] Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

CLIENT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)/client"
SERVER_DIR="$(cd "$SCRIPT_DIR/.." && pwd)/server"
DIST_DIR="$CLIENT_DIR/dist"
TMP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)/.deploy_tmp"
BUNDLE_PATH="$TMP_DIR/server_bundle.tgz"
STAMP="$(date +%Y%m%d_%H%M%S)"
REMOTE_TMP="$REMOTE_ROOT/.deploy_tmp"
REMOTE_FRONTEND_STAGE="$REMOTE_TMP/frontend_stage_$STAMP"

log() { echo "[FullDeploy] $*"; }
die() { echo "[FullDeploy][ERROR] $*" >&2; exit 1; }

run() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[DRY-RUN] $*"
  else
    eval "$@"
  fi
}

ssh_cmd() {
  local cmd="$1"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[DRY-RUN][SSH] $cmd"
    return 0
  fi
  sshpass -p "$PASSWORD" ssh -o StrictHostKeyChecking=accept-new -p "$PORT" "$SERVER" "$cmd"
}

scp_upload() {
  local src="$1"
  local dst="$2"
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[DRY-RUN][SCP] $src -> $dst"
    return 0
  fi
  sshpass -p "$PASSWORD" scp -P "$PORT" -o StrictHostKeyChecking=accept-new -r "$src" "$SERVER:$dst"
}

command -v sshpass >/dev/null 2>&1 || die "Missing command: sshpass (install sshpass first)"
command -v tar >/dev/null 2>&1    || die "Missing command: tar"

[[ -d "$CLIENT_DIR" ]] || die "client directory not found: $CLIENT_DIR"
[[ -d "$SERVER_DIR" ]] || die "server directory not found: $SERVER_DIR"

log "[0/10] Deploy context"
log "Root: $(cd "$SCRIPT_DIR/.." && pwd)"
log "Server: $SERVER:$PORT"
log "Remote root: $REMOTE_ROOT"

log "[1/10] Pre-deploy health gate"
PRE_HEALTH="$(ssh_cmd "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5002/api/health || true" | tr -d '\r')"
if [[ "$DRY_RUN" -eq 0 && "$PRE_HEALTH" != "200" ]]; then
  die "Pre-deploy gate failed: current backend health is HTTP $PRE_HEALTH"
fi

log "[2/10] Building frontend"
if [[ "$SKIP_FRONTEND_BUILD" -eq 0 ]]; then
  run "cd \"$CLIENT_DIR\" && npm run build"
else
  log "Skipped frontend build"
fi

[[ -f "$DIST_DIR/index.html" ]] || die "dist/index.html not found"
[[ -d "$DIST_DIR/assets" ]]     || die "dist/assets not found"

log "[3/10] Preparing backend archive"
run "rm -rf \"$TMP_DIR\""
run "mkdir -p \"$TMP_DIR\""
run "tar -czf \"$BUNDLE_PATH\" --exclude='server/node_modules' --exclude='server/.env' -C \"$(cd "$SCRIPT_DIR/.." && pwd)\" ecosystem.config.js server"

log "[4/10] Remote preflight"
ssh_cmd "mkdir -p '$REMOTE_ROOT/client/dist/assets' '$REMOTE_TMP' '$REMOTE_ROOT/server' '$REMOTE_ROOT/scripts' '$REMOTE_ROOT/logs'"

log "[5/10] Uploading frontend to staging"
ssh_cmd "rm -rf '$REMOTE_FRONTEND_STAGE' && mkdir -p '$REMOTE_FRONTEND_STAGE/assets'"
scp_upload "$DIST_DIR/index.html" "$REMOTE_FRONTEND_STAGE/index.html"
scp_upload "$DIST_DIR/assets/." "$REMOTE_FRONTEND_STAGE/assets/"
for file in "$DIST_DIR"/*; do
  [[ -f "$file" ]] || continue
  [[ "$(basename "$file")" == "index.html" ]] && continue
  scp_upload "$file" "$REMOTE_FRONTEND_STAGE/$(basename "$file")"
done

log "[6/10] Swapping frontend atomically"
ssh_cmd "mkdir -p '$REMOTE_ROOT/client/dist' && rm -rf '$REMOTE_ROOT/client/dist'/* && cp -a '$REMOTE_FRONTEND_STAGE/.' '$REMOTE_ROOT/client/dist/' && rm -rf '$REMOTE_FRONTEND_STAGE'"

log "[7/10] Uploading backend bundle"
scp_upload "$BUNDLE_PATH" "$REMOTE_TMP/server_bundle.tgz"
ssh_cmd "cd '$REMOTE_ROOT' && tar --warning=no-unknown-keyword -xzf '$REMOTE_TMP/server_bundle.tgz' --no-same-owner --no-same-permissions --no-overwrite-dir && rm -f '$REMOTE_TMP/server_bundle.tgz'"

if [[ "$SKIP_NPM_INSTALL" -eq 0 ]]; then
  log "[8/10] Installing backend dependencies"
  ssh_cmd "cd '$REMOTE_ROOT/server' && npm install --omit=dev --no-audit --no-fund"
else
  log "[8/10] Skipped npm install"
fi

log "[9/10] Reloading PM2"
ssh_cmd "cd '$REMOTE_ROOT' && (pm2 pid office-api-a >/dev/null 2>&1 && pm2 pid office-api-b >/dev/null 2>&1 && pm2 reload ecosystem.config.js --only office-api-a,office-api-b --update-env || pm2 start ecosystem.config.js --only office-api-a,office-api-b --update-env) && pm2 save >/dev/null 2>&1"

log "[10/10] Installing watchdog + synthetic monitors"
ssh_cmd "chmod +x '$REMOTE_ROOT/server/scripts/office_health_watchdog.sh' '$REMOTE_ROOT/server/scripts/synthetic_30s_monitor.sh' '$REMOTE_ROOT/server/scripts/switch_api_upstream.sh' '$REMOTE_ROOT/server/scripts/uptime_daily_report.sh'"
ssh_cmd "[ -f '$REMOTE_ROOT/.monitor.env' ] || cp '$REMOTE_ROOT/server/scripts/monitor.env.example' '$REMOTE_ROOT/.monitor.env'"
ssh_cmd "(crontab -l 2>/dev/null | grep -v 'office_health_watchdog.sh' | grep -v 'synthetic_30s_monitor.sh' | grep -v 'uptime_daily_report.sh' | grep -v 'pm2 resurrect'; echo '* * * * * for i in 0 10 20 30 40 50; do (sleep \$i; $REMOTE_ROOT/server/scripts/office_health_watchdog.sh) & done; wait'; echo '* * * * * $REMOTE_ROOT/server/scripts/synthetic_30s_monitor.sh'; echo '* * * * * sleep 30; $REMOTE_ROOT/server/scripts/synthetic_30s_monitor.sh'; echo '5 0 * * * $REMOTE_ROOT/server/scripts/uptime_daily_report.sh'; echo '@reboot sleep 10 && cd $REMOTE_ROOT && pm2 resurrect >/dev/null 2>&1') | crontab -"

POST_HEALTH="$(ssh_cmd "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5002/api/health || true" | tr -d '\r')"
if [[ "$DRY_RUN" -eq 0 && "$POST_HEALTH" != "200" ]]; then
  die "Post-deploy health failed: HTTP $POST_HEALTH"
fi

run "rm -rf \"$TMP_DIR\""
log "SUCCESS. Deployment completed."
