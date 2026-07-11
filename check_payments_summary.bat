@echo off
for /f "tokens=1,* delims==" %%a in (deploy.env) do (
    if "%%a"=="SSH_HOST" set SSH_HOST=%%b
    if "%%a"=="SSH_PASSWORD" set SSH_PASS=%%b
)
set SSH_CMD="PGPASSWORD='${DB_PASS}' psql -h localhost -p 5432 -U ${DB_USER} -d ${DB_NAME} -c \"SELECT reseller_id, month, SUM(amount_due) as total_due, SUM(amount_paid) as total_paid, SUM(realized_amount) as total_realized, SUM(deferred_amount) as total_deferred, COUNT(*) as count FROM channel_user_payments GROUP BY reseller_id, month ORDER BY month DESC LIMIT 10;\""
"C:\Program Files\PuTTY\plink.exe" -ssh -P ${SSH_PORT} -pw %SSH_PASS% speeuvmq@%SSH_HOST% %SSH_CMD%
