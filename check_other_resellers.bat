@echo off
set SSH_PASS=[REDACTED]
set SSH_CMD="PGPASSWORD='${DB_PASS}' psql -h localhost -p 5432 -U ${DB_USER} -d ${DB_NAME} -c \"SELECT user_name, reseller_id FROM channel_partner_users WHERE user_name ILIKE '%speednetnur%';\""
"C:\Program Files\PuTTY\plink.exe" -ssh -P ${SSH_PORT} -pw %SSH_PASS% speeuvmq@[REDACTED] %SSH_CMD%
