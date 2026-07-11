#!/bin/bash
# Persistent SSH tunnel with auto-reconnect
# Load credentials from deploy.env
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_ENV="$SCRIPT_DIR/deploy.env"
if [ -f "$DEPLOY_ENV" ]; then
  set -a; source "$DEPLOY_ENV"; set +a
fi

REMOTE_HOST="${SSH_HOST:?Set SSH_HOST in deploy.env}"
REMOTE_PORT="${SSH_PORT:?Set SSH_PORT in deploy.env}"
USER="${SSH_USER:?Set SSH_USER in deploy.env}"
PASS="${SSH_PASSWORD:?Set SSH_PASSWORD in deploy.env}"

TUNNEL_PORT=5433
DB_HOST=127.0.0.1
DB_PORT=5432

while true; do
    if ! ss -tlnp | grep -q ":${TUNNEL_PORT} "; then
        echo "[$(date)] Starting SSH tunnel..."
        expect -c "
            set timeout 30
            spawn ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes -N -L ${TUNNEL_PORT}:${DB_HOST}:${DB_PORT} -p ${REMOTE_PORT} ${USER}@${REMOTE_HOST}
            expect \"password:\"
            send \"${PASS}\r\"
            expect eof
        " &
        TUNNEL_PID=$!
        echo "[$(date)] Tunnel PID: $TUNNEL_PID"
        sleep 3
        if ss -tlnp | grep -q ":${TUNNEL_PORT} "; then
            echo "[$(date)] Tunnel UP on port ${TUNNEL_PORT}"
        else
            echo "[$(date)] Tunnel FAILED, retrying in 5s..."
            sleep 5
            continue
        fi
    fi
    sleep 10
done
