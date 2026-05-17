@echo off
set SSH_PASS=[REDACTED]
set SSH_CMD="PGPASSWORD='${DB_PASS}' psql -h localhost -p 5432 -U ${DB_USER} -d ${DB_NAME} -c \"SELECT user_name FROM channel_partner_users WHERE reseller_id = 18 ORDER BY user_name;\""
"C:\Program Files\PuTTY\plink.exe" -ssh -P ${SSH_PORT} -pw %SSH_PASS% speeuvmq@[REDACTED] %SSH_CMD%
