#!/bin/bash
# SpeedNet office watchdog bootstrap.
# Purpose: even if ops scripts get uploaded with Windows CRLF endings,
# every cron tick / proxy self-heal first strips CR characters, then runs
# the real auto_restart script. This file lives OUTSIDE the app dir and is
# never touched by deploys. Regenerate via: ops/install_crontab.sh
S=/home/officemgt/office_app/scripts/auto_restart.sh
sed -i 's/\r$//' "$S" /home/officemgt/office_app/scripts/*.sh 2>/dev/null
exec /bin/bash "$S"
