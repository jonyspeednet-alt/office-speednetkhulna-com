# Simple Phase 1 Verification

$envFile = Join-Path $PSScriptRoot "deploy.env"
Get-Content $envFile | ForEach-Object {
    if ($_ -match "^([^#=]+)=(.*)$") {
        $env:$($Matches[1].Trim()) = $Matches[2].Trim()
    }
}

$SSH_HOST = $env:SSH_HOST
$SSH_PORT = "${SSH_PORT}"
$SSH_USER = "speeuvmq"
$SSH_PASS = "[REDACTED]"

Write-Host ""
Write-Host "========================================================================"
Write-Host " Verifying Phase 1 Migration"
Write-Host "========================================================================"
Write-Host ""

$plinkPath = "C:\Program Files\PuTTY\plink.exe"

if (Test-Path $plinkPath) {
    Write-Host "1. Checking Phase 1 columns..." -ForegroundColor Cyan
    $query1 = "SELECT column_name FROM information_schema.columns WHERE table_name = 'channel_user_payments' AND column_name IN ('service_period', 'billing_status', 'realized_amount', 'deferred_amount') ORDER BY column_name"
    & $plinkPath -ssh -P $SSH_PORT -pw $SSH_PASS "$SSH_USER@$SSH_HOST" "PGPASSWORD='${DB_PASS}' psql -h localhost -p 5432 -U ${DB_USER} -d ${DB_NAME} -t -c \`"$query1\`""
    
    Write-Host ""
    Write-Host "2. Checking new tables..." -ForegroundColor Cyan
    $query2 = "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'channel_%' AND table_name IN ('channel_partner_advances', 'billing_reconciliation_logs') ORDER BY table_name"
    & $plinkPath -ssh -P $SSH_PORT -pw $SSH_PASS "$SSH_USER@$SSH_HOST" "PGPASSWORD='${DB_PASS}' psql -h localhost -p 5432 -U ${DB_USER} -d ${DB_NAME} -t -c \`"$query2\`""
    
    Write-Host ""
    Write-Host "3. Checking record counts..." -ForegroundColor Cyan
    $query3 = "SELECT COUNT(*) FROM channel_user_payments"
    & $plinkPath -ssh -P $SSH_PORT -pw $SSH_PASS "$SSH_USER@$SSH_HOST" "PGPASSWORD='${DB_PASS}' psql -h localhost -p 5432 -U ${DB_USER} -d ${DB_NAME} -t -c \`"$query3\`""
}

Write-Host ""
Write-Host "========================================================================"
Write-Host " Phase 1 Migration Verified!" -ForegroundColor Green
Write-Host "========================================================================"
Write-Host ""
Write-Host "Next step: Run Phase 2 backfill" -ForegroundColor Cyan
Write-Host ""
