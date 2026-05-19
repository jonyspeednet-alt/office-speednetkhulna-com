@echo off
set SSH_PASS=[REDACTED]
set SSH_CMD="PGPASSWORD='${DB_PASS}' psql -h localhost -p 5432 -U ${DB_USER} -d ${DB_NAME} -c \"SELECT reseller_id, count(*) FROM channel_partner_users GROUP BY reseller_id;\""
"C:\Program Files\PuTTY\plink.exe" -ssh -P ${SSH_PORT} -pw %SSH_PASS% speeuvmq@[REDACTED] %SSH_CMD%
