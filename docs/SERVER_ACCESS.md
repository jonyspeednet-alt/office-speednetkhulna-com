# Server Access - Speednet Khulna (Current)

## Scope
This document is for the current production stack served from `office_app`.

See also:
- `docs/ACCESS_CREDENTIALS.md`
- `docs/SETUP_ENV.md`

## Server Details
- Server IP: `${PROD_IP}`
- SSH Port: `${SSH_PORT}`
- Username: `officemgt`
- Main App URL: `https://office.speednetkhulna.com`
- API Health URL (office-api-a): `http://127.0.0.1:5002/api/health`
- API Health URL (office-api-b): `http://127.0.0.1:5003/api/health`

## App Root
- Root path: `/home/officemgt/office_app`
- Backend entry: `server/index.js`
- Backend process names (PM2): `office-api-a` (port 5002), `office-api-b` (port 5003), `whatsapp-worker` (port 4010), `github-webhook` (port 4567)
- Production env file: `/home/officemgt/office_app/secrets/.env.production`

## Database (Production)
- Engine: `PostgreSQL 16`
- Host: `127.0.0.1`
- Database: `${DB_NAME}`
- Port: `5432`
- User: `office_mgr`
- DB Size: `~1.81 GB` (120 public tables)

## Local Deploy Method (Single Standard)
Use only these files from local project root:
- `ops/deploy_all_full.bat`
- `ops/deploy_all_full.ps1`

Run:
```bat
ops/deploy_all_full.bat
```

What it does:
1. Builds frontend (`client/dist`)
2. Uploads frontend dist to server
3. Uploads backend bundle
4. Extracts backend under `/home/officemgt/office_app/server`
5. Runs `npm install` (backend)
6. Reloads PM2 apps `office-api-a` and `office-api-b`
7. Runs health check

## Direct SSH Access (No helper script)
From local Windows terminal (PuTTY / plink):
```powershell
& 'C:\Program Files\PuTTY\plink.exe' -batch -hostkey "SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU" -ssh -P 22 -pw 'YOUR_PASSWORD' officemgt@${PROD_IP} "export PATH=/home/officemgt/.nvm/versions/node/v24.13.1/bin:`$PATH; pm2 status"
```
If you have an SSH key available on your machine:
```powershell
ssh -p ${SSH_PORT} -i D:\\office.speednetkhulna.com\\secrets\\ssh_key officemgt@${PROD_IP} "pm2 status"
```

## Useful Remote Commands
```bash
# app root
cd /home/officemgt/office_app

# pm2
export PATH=/home/officemgt/.nvm/versions/node/v24.13.1/bin:$PATH
pm2 status
pm2 logs office-api-a --lines 100
pm2 logs office-api-b --lines 100
pm2 reload ecosystem.config.js --only office-api-a,office-api-b --update-env

# health check
curl -sS http://127.0.0.1:5002/api/health
curl -sS http://127.0.0.1:5003/api/health

# recent backend error log
tail -n 100 /home/officemgt/.pm2/logs/office-api-a-error.log

# run node DB check script (with prod env)
export NODE_ENV=production
cd /home/officemgt/office_app/server
node -e "require('dotenv').config({path:'/home/officemgt/office_app/secrets/.env.production'}); const db=require('./utilities/db'); db.query('SELECT current_database(), pg_size_pretty(pg_database_size(current_database()))').then(r => console.log(r.rows)).then(()=>process.exit(0))"
```

## Deployment Paths
- Frontend build target on server: `/home/officemgt/office_app/client/dist`
- Backend path on server: `/home/officemgt/office_app/server`

## Operational Notes
- Current standard is PG-only (single DB target): `office_db`.
- Always load `secrets/.env.production` when running standalone Node tools against production DB.
- Avoid manual production edits unless emergency; prefer local change + deploy script.

