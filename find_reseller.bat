@echo off
set SSH_PASS=[REDACTED]
set SSH_CMD="PGPASSWORD='${DB_PASS}' psql -h localhost -p 5432 -U ${DB_USER} -d ${DB_NAME} -c \"SELECT id, reseller_id, user_name FROM channel_partner_users WHERE user_name ILIKE '%speednetchannelpartnerbd_5955%' OR id::text = '5955';\""
"C:\Program Files\PuTTY\plink.exe" -ssh -P ${SSH_PORT} -pw %SSH_PASS% speeuvmq@[REDACTED] %SSH_CMD%
