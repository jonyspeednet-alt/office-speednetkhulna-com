<?php
/**
 * Deploy webhook — pull-based deploy for office.speednetkhulna.com
 *
 * Place this file inside the domain document root so it's accessible via HTTPS.
 * GitHub Actions POSTs here after building. The server then pulls its own code.
 *
 * Usage:  POST https://office.speednetkhulna.com/deploy_webhook.php
 *         Header: X-Deploy-Token: <secret>
 *         Body (optional): {"ref": "main"}
 */

header('Content-Type: application/json');

// ── Secret: env or file OUTSIDE docroot — never hard-code (S5).
// Set DEPLOY_WEBHOOK_SECRET as env, or write it to
//   /home/officemgt/.deploy_webhook_secret  (chmod 600, no newline needed)
$secret = getenv('DEPLOY_WEBHOOK_SECRET') ?: '';
if ($secret === '') {
    $secretFile = '/home/officemgt/.deploy_webhook_secret';
    if (is_file($secretFile)) {
        $secret = trim(@file_get_contents($secretFile) ?: '');
    }
}
if ($secret === '') {
    error_log('deploy_webhook: secret not configured');
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Webhook not configured']);
    exit;
}

// POST + header only (S5): token in query string lands in access logs,
// so $_GET/$_POST are deliberately NOT accepted.
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'POST') {
    http_response_code(405);
    echo json_encode(['ok' => false, 'error' => 'Method not allowed']);
    exit;
}
$token = $_SERVER['HTTP_X_DEPLOY_TOKEN'] ?? '';

if ($token === '' || strlen($token) !== strlen($secret) || !hash_equals($secret, $token)) {
    http_response_code(401);
    echo json_encode(['ok' => false, 'error' => 'Invalid token']);
    exit;
}

// ── Lock file (prevent concurrent deploys) ────────────────
$lockFile = '/tmp/deploy_webhook.lock';
if (file_exists($lockFile) && (time() - filemtime($lockFile)) < 120) {
    http_response_code(429);
    echo json_encode(['ok' => false, 'error' => 'Deploy already in progress']);
    exit;
}
touch($lockFile);

// ── Config ────────────────────────────────────────────────
$appDir      = '/home/officemgt/office_app';
$domainRoot  = '/home/officemgt/office_app/client/dist';
$logFile     = "$appDir/logs/deploy_webhook.log";
$nodeBin     = '/home/officemgt/.nvm/versions/node/v24.13.1/bin';
$path        = "$nodeBin:/usr/local/bin:/usr/bin:/bin";

$envVars = [
    "PATH=$path",
    "HOME=/home/officemgt",
    "NVM_DIR=/home/officemgt/.nvm",
    "PM2_HOME=/home/officemgt/.pm2",
];

$envStr = implode(' ', array_map(function ($v) { return escapeshellarg($v); }, $envVars));
$cmdParts = [];

// Step 1: Git pull
$cmdParts[] = "cd " . escapeshellarg($appDir) . " && git fetch origin 2>&1 && git reset --hard origin/main 2>&1";

// Step 2: npm install (server only)
$cmdParts[] = "cd " . escapeshellarg("$appDir/server") . " && PUPPETEER_SKIP_DOWNLOAD=1 npm ci --omit=dev --no-audit --no-fund 2>&1";

// Step 2b: Build client
$cmdParts[] = "cd " . escapeshellarg("$appDir/client") . " && npm run build 2>&1";

// Step 3: Publish frontend (copy dist to domain root)
$cmdParts[] = "if [ -d \"$appDir/client/dist\" ]; then "
    . "cp \"$appDir/client/dist/index.html\" \"$domainRoot/index.html\" && "
    . "cp -a \"$appDir/client/dist/assets/.\" \"$domainRoot/assets/\" 2>/dev/null; "
    . "[ -f \"$appDir/ops/office_spa.htaccess\" ] && cp \"$appDir/ops/office_spa.htaccess\" \"$domainRoot/.htaccess\"; "
    . "[ -f \"$appDir/ops/proxy.php\" ] && cp \"$appDir/ops/proxy.php\" \"$domainRoot/proxy.php\"; "
    . "echo 'Frontend published'; "
    . "else echo 'No frontend dist found'; fi";

// Step 4: PM2 reload (rolling restart)
$pm2 = "$nodeBin/pm2";
$cmdParts[] = "$pm2 reload $appDir/ecosystem.config.js --only office-api-a --env production --update-env 2>&1 && "
    . "sleep 4 && "
    . "$pm2 reload $appDir/ecosystem.config.js --only office-api-b --env production --update-env 2>&1";

// Step 5: PM2 save
$cmdParts[] = "$pm2 save 2>&1";

// Step 5b: Harden — normalize scripts + ensure watchdog crons
$cmdParts[] = "sed -i 's/\\r//g' $appDir/scripts/*.sh 2>/dev/null; [ -x $appDir/scripts/install_crontab.sh ] && bash $appDir/scripts/install_crontab.sh >/dev/null 2>&1; echo HARDEN_OK";

// Step 6: Health check
$cmdParts[] = "sleep 2 && "
    . "curl -fsS --max-time 10 http://127.0.0.1:5002/api/health/live >/dev/null 2>&1 && "
    . "curl -fsS --max-time 10 http://127.0.0.1:5003/api/health/live >/dev/null 2>&1 && "
    . "echo 'HEALTH_OK' || echo 'HEALTH_FAIL'";

$fullCmd = 'bash -c ' . escapeshellarg(implode(' && ', $cmdParts));

$logEntry = date('c') . " Deploy triggered\n";

$output = [];
$returnCode = 0;
exec("env $envStr $fullCmd 2>&1", $output, $returnCode);

$logOutput = implode("\n", $output);
file_put_contents($logFile, $logEntry . $logOutput . "\n---\n", FILE_APPEND);

@unlink($lockFile);

$healthOk = strpos($logOutput, 'HEALTH_OK') !== false;

// Never echo command output to the HTTP response (S5) — full log stays
// server-side in $logFile for the owner to inspect via SSH.
if ($returnCode === 0 && $healthOk) {
    http_response_code(200);
    echo json_encode(['ok' => true]);
} else {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Deploy failed — see server log']);
}
