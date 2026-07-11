@echo off
for /f "tokens=1,* delims==" %%a in (deploy.env) do (
    if "%%a"=="SSH_HOST" set SSH_HOST=%%b
    if "%%a"=="SSH_PASSWORD" set SSH_PASS=%%b
)
set SSH_CMD="PGPASSWORD='${DB_PASS}' psql -h localhost -p 5432 -U ${DB_USER} -d ${DB_NAME} -c \"SELECT month, service_period, COUNT(*), SUM(amount_paid) FROM channel_user_payments WHERE reseller_id = 18 GROUP BY month, service_period ORDER BY month DESC;\""
"C:\Program Files\PuTTY\plink.exe" -ssh -P ${SSH_PORT} -pw %SSH_PASS% speeuvmq@%SSH_HOST% %SSH_CMD%
