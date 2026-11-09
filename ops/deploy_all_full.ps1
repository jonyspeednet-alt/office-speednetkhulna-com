param(
  [string]$Server = $null,
  [int]$Port = 22,
  [string]$Password = $null,
  [string]$RemoteRoot = '/home/officemgt/office_app',
  [switch]$SkipNpmInstall,
  [switch]$SkipFrontendBuild,
  [switch]$BackendOnly,
  [switch]$ForceFrontend,
  [switch]$ForceBackend,
  [switch]$ForceNpmInstall,
  [switch]$ForceScripts,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
if ($BackendOnly -and $ForceFrontend) { throw '-BackendOnly cannot be combined with -ForceFrontend.' }

# -- Load deploy config from ops/deploy.env (gitignored) --
$script:SshHostkey = '""'
$script:WhatsAppApiKey = '""'
$deployConfigPath = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'deploy.env'
if (Test-Path $deployConfigPath) {
  Get-Content $deployConfigPath | ForEach-Object {
    $line = $_.Trim()
    if ($line.StartsWith('#') -or [string]::IsNullOrWhiteSpace($line)) { return }
    if ($line -match '^([A-Z_]+)=(.*)$') {
      $key = $Matches[1]
      $val = $Matches[2]
      switch ($key) {
        'SSH_SERVER'    { $script:SshServer = $val }
        'SSH_PORT'      { $script:SshPort = $val }
        'SSH_PASSWORD'  { if (-not $Password) { $script:Password = $val } }
        'SSH_HOSTKEY'   { $script:SshHostkey = $val }
        'WHATSAPP_WORKER_API_KEY' { $script:WhatsAppApiKey = $val }
      }
    }
  }
  # Apply config values to parameters (only if parameter was not explicitly passed)
  if ($script:SshServer)   { $Server = $script:SshServer }
  if ($script:SshPort)     { $Port = [int]$script:SshPort }
  Write-Host "[Config] Loaded deploy config from $deployConfigPath"
} elseif (-not $Password) {
  Write-Warning "No deploy.env found at $deployConfigPath and -Password not provided. Some operations may fail."
}
if ([string]::IsNullOrWhiteSpace($script:SshHostkey) -or $script:SshHostkey -eq '""') { throw 'SSH_HOSTKEY missing in ops/deploy.env' }
# Fall back to config-loaded password if param was not explicitly passed
if (-not $Password -and $script:Password) { $Password = $script:Password }
# Fall back to environment variable if Server is still null
if (-not $Server -and $env:SSH_HOST) { $Server = "officemgt@$($env:SSH_HOST)" }
if (-not $Server) { throw "No SSH server configured. Set SSH_SERVER in deploy.env or pass -Server parameter." }

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$clientDir = Join-Path $root 'client'
$distDir = Join-Path $clientDir 'dist'
$tmpDir = Join-Path $root '.deploy_tmp'
$bundlePath = Join-Path $tmpDir 'server_bundle.tgz'
$browserBundlePath = Join-Path $tmpDir 'browser_bundle.tgz'
$browserDownloadDir = Join-Path $tmpDir 'linux_browser_download'
$browserLibsDir = Join-Path $tmpDir 'browser_libs'
$dailyReportTemplate = Join-Path $root 'server/scripts/uptime_daily_report.sh'

$pscp = Join-Path $root 'ops\pscp.exe'
$plink = Join-Path $root 'ops\plink.exe'
if (-not (Test-Path $pscp)) { $pscp = 'C:\Program Files\PuTTY\pscp.exe' }
if (-not (Test-Path $plink)) { $plink = 'C:\Program Files\PuTTY\plink.exe' }

$portableNode = Join-Path $root 'tools\node\node-v20.11.1-win-x64'
if (Test-Path (Join-Path $portableNode 'node.exe')) {
  $env:PATH = "$portableNode;$($env:PATH)"
}
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$remoteTmp = "$RemoteRoot/.deploy_tmp"
$remoteFrontendStage = "$remoteTmp/frontend_stage_$stamp"
$watchdogRemotePath = "$RemoteRoot/scripts/office_health_watchdog.sh"
$switchRemotePath = "$RemoteRoot/scripts/switch_api_upstream.sh"
$syntheticRemotePath = "$RemoteRoot/scripts/synthetic_30s_monitor.sh"
$dailyReportRemotePath = "$RemoteRoot/scripts/uptime_daily_report.sh"
$backupScriptRemotePath = "$RemoteRoot/server/scripts/office_pg_backup.sh"
$filesBackupScriptRemotePath = "$RemoteRoot/server/scripts/office_files_backup.sh"
$monitorEnvRemotePath = "$RemoteRoot/.monitor.env"
$incidentReportPath = "$RemoteRoot/logs/incident_correlation_latest.txt"
$deployMetaRemoteDir = "$RemoteRoot/.deploy_meta"
$whatsappEnvBlock = @"
WHATSAPP_GROUP_NOTIFICATIONS_ENABLED=true
WHATSAPP_GROUP_NAME=Speed Net | Leave Updates
WHATSAPP_APPROVAL_BASE_URL=https://office.speednetkhulna.com
WHATSAPP_WORKER_BASE_URL=http://127.0.0.1:4010
WHATSAPP_WORKER_API_KEY=$WhatsAppApiKey
WHATSAPP_WORKER_PULL_MODE=true
# Chrome/Chromium exists on the host (installed 2026-09-16 via google-chrome-stable).
PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome-stable
"@

$browserRemoteRoot = "$RemoteRoot/.browser"
$browserRemoteExtract = "$browserRemoteRoot/chrome-linux"
$browserRemoteLibs = "$RemoteRoot/.browser_libs"
$browserRemoteExecutable = $null

function Assert-Tool([string]$path, [string]$name) {
  if (-not (Test-Path $path)) {
    throw "$name not found at: $path"
  }
}

# NOTE (2026-10-10): the server/ISP throttles rapid successive SSH logins
# (plink "Connection timed out" after ~3 quick connects). Every SSH session
# (plink or pscp) must pace itself: minimum gap between session starts.
$script:LastSshStart = $null
$script:SshMinGapSeconds = 6
function Wait-SshPace() {
  if ($script:LastSshStart) {
    $elapsed = ((Get-Date) - $script:LastSshStart).TotalSeconds
    $wait = $script:SshMinGapSeconds - $elapsed
    if ($wait -gt 0) { Start-Sleep -Seconds ([math]::Ceiling($wait)) }
  }
  $script:LastSshStart = Get-Date
}

function Invoke-Remote([string]$cmd) {
  $cmd = $cmd -replace "`r", ""
  $oldEAP = $ErrorActionPreference
  $ErrorActionPreference = 'SilentlyContinue'
  # NOTE (2026-09-28): pass the remote script via plink -m temp file instead of
  # inline argv. Inline multi-line commands get mangled by PowerShell 5.1 native-arg
  # passing (quotes/$/brackets), causing intermittent empty-output failures at
  # step [10/14] even though the remote work actually succeeded. -m avoids all of that.
  $tmpCmd = [System.IO.Path]::GetTempFileName()
  try {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($tmpCmd, $cmd + "`n", $utf8NoBom)
    # NOTE (2026-10-08): server/ISP throttles rapid successive SSH logins
    # (plink "Connection timed out" after ~3 quick connects). Retry with
    # backoff instead of failing the whole deploy on one throttled call.
    $attempt = 0
    $output = $null
    $code = 1
    while ($attempt -lt 4) {
      $attempt++
      Wait-SshPace
      $output = & $plink -batch -hostkey "$SshHostkey" -ssh -P $Port -pw $Password -m $tmpCmd $Server 2>&1
      $code = $LASTEXITCODE
      if ($code -eq 0) { break }
      if ($attempt -lt 4) { Start-Sleep -Seconds (15 * $attempt) }
    }
  } finally {
    Remove-Item -Path $tmpCmd -Force -ErrorAction SilentlyContinue
  }
  $ErrorActionPreference = $oldEAP
  if ($code -ne 0) {
    $txt = ($output | Out-String).Trim()
    $txtMasked = ($txt -replace ('(?i)(API_' + 'KEY=)(\S+)'),'$1***')
    if ($txtMasked.Length -gt 4000) { $txtMasked = $txtMasked.Substring(0,4000) + '... [truncated]' }
    if ($txtMasked) { throw "Remote command failed (exit $code):`n$txtMasked" }
    throw "Remote command failed with exit $code and empty output."
  }
  return ($output | Out-String)
}

function Require-Path([string]$path, [string]$label) {
  if (-not (Test-Path $path)) {
    throw "$label not found: $path"
  }
}

# NOTE (2026-10-08): same SSH-login throttle as Invoke-Remote applies to
# pscp uploads. Retry with backoff.
function Invoke-Upload([string]$localPath, [string]$remotePath, [string]$label) {
  $attempt = 0
  $code = 1
  while ($attempt -lt 4) {
    $attempt++
    Wait-SshPace
    & $pscp -batch -hostkey "$SshHostkey" -P $Port -pw $Password $localPath $remotePath
    $code = $LASTEXITCODE
    if ($code -eq 0) { break }
    Write-Host "Upload $label attempt $attempt failed (exit $code), retrying..."
    if ($attempt -lt 4) { Start-Sleep -Seconds (15 * $attempt) }
  }
  if ($code -ne 0) { throw "Failed to upload $label" }
}

function Write-Utf8NoBom([string]$path, [string]$content) {
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($path, $content, $utf8NoBom)
}

function Get-StringHash([string]$content) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($content)
    return ([System.BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant()
  } finally {
    $sha.Dispose()
  }
}

function Get-RelativePathSafe([string]$basePath, [string]$fullPath) {
  $baseUri = [System.Uri]((Resolve-Path $basePath).Path.TrimEnd('\') + '\')
  $fullUri = [System.Uri](Resolve-Path $fullPath).Path
  return [System.Uri]::UnescapeDataString($baseUri.MakeRelativeUri($fullUri).ToString()).Replace('/', '\')
}

function Get-PathFingerprint([string]$basePath, [string[]]$excludeRelativePrefixes = @()) {
  if (-not (Test-Path $basePath)) {
    return Get-StringHash("missing:$basePath")
  }

  if ((Get-Item $basePath).PSIsContainer) {
    $files = Get-ChildItem -Path $basePath -Recurse -File | Where-Object {
      $relative = Get-RelativePathSafe $basePath $_.FullName
      foreach ($prefix in $excludeRelativePrefixes) {
        $normalizedPrefix = $prefix.Trim('\')
        if ($relative -eq $normalizedPrefix -or $relative.StartsWith("$normalizedPrefix\")) {
          return $false
        }
      }
      return $true
    } | Sort-Object FullName

    $parts = New-Object System.Collections.Generic.List[string]
    foreach ($file in $files) {
      $relative = Get-RelativePathSafe $basePath $file.FullName
      $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash.ToLowerInvariant()
      $parts.Add("$relative|$hash")
    }
    return Get-StringHash(($parts -join "`n"))
  }

  return (Get-FileHash -Algorithm SHA256 -LiteralPath $basePath).Hash.ToLowerInvariant()
}

$global:RemoteMetaCache = @{}
$global:RemoteMetaFetched = $false
$global:RemoteMetaFetchFailed = $false

function Fetch-AllRemoteMeta() {
  if ($global:RemoteMetaFetched) { return }
  Write-Host 'Batch retrieving remote metadata...'
  try {
    # Read-only for both preview and live deploy. Do not create the directory
    # during a preview, and do not skip the marker read in DryRun mode.
    $metaFiles = @('frontend.sha256', 'backend.sha256', 'npm.sha256', 'browser.sha256', 'browser.path', 'scripts.sha256')
    $metaReadCommands = $metaFiles | ForEach-Object {
      "if [ -f '$deployMetaRemoteDir/$_' ]; then printf '==> %s <==\n' '$_'; head -n 1 '$deployMetaRemoteDir/$_'; printf '\n'; fi"
    }
    # Retry: rapid-fire password SSH logins can hit server-side connection
    # limiting (exit 1, empty output) even though each command is fine alone.
    $rawMeta = $null
    for ($attempt = 1; $attempt -le 3; $attempt++) {
      try {
        $rawMeta = Invoke-Remote ($metaReadCommands -join '; ')
        break
      } catch {
        if ($attempt -ge 3) { throw }
        Write-Warning "Remote metadata read attempt $attempt failed, retrying in 10s..."
        Start-Sleep -Seconds 10
      }
    }
    $lines = $rawMeta -split "`r?\n"
    $currentKey = $null
    foreach ($line in $lines) {
      $line = $line.Trim()
      if ($line -match '==>\s*(.+)\s*<==') {
        $currentKey = $Matches[1].Trim()
      } elseif ($currentKey -and $line) {
        $global:RemoteMetaCache[$currentKey] = $line
        $currentKey = $null
      }
    }
    $global:RemoteMetaFetched = $true
  } catch {
    $global:RemoteMetaFetchFailed = $true
    $global:RemoteMetaFetched = $true
    Write-Warning "Failed to batch retrieve remote metadata: $($_.Exception.Message)"
  }
}

function Get-RemoteMeta([string]$name) {
  $safeName = ($name -replace '[^A-Za-z0-9_.-]', '_')
  Fetch-AllRemoteMeta
  if ($global:RemoteMetaCache.ContainsKey($safeName)) {
    return $global:RemoteMetaCache[$safeName]
  }
  return ""
}

function Set-RemoteMeta([string]$name, [string]$value) {
  $safeName = ($name -replace '[^A-Za-z0-9_.-]', '_')
  Invoke-Remote "mkdir -p $deployMetaRemoteDir && printf '%s' '$value' > $deployMetaRemoteDir/$safeName"
  $global:RemoteMetaCache[$safeName] = $value
}

function Test-RemoteExecutable([string]$path) {
  if ([string]::IsNullOrWhiteSpace($path)) { return $false }
  $result = Invoke-Remote "if [ -x '$path' ]; then echo yes; else echo no; fi"
  return $result.Trim() -eq 'yes'
}

Assert-Tool -path $pscp -name 'pscp'
Assert-Tool -path $plink -name 'plink'
Require-Path -path $clientDir -label 'client directory'
Require-Path -path (Join-Path $root 'server') -label 'server directory'
Require-Path -path $dailyReportTemplate -label 'server/scripts/uptime_daily_report.sh'

$remoteNodeBin = (Invoke-Remote "ls -d `$HOME/.nvm/versions/node/*/bin 2>/dev/null | tail -n1 || true").Trim()
if ([string]::IsNullOrWhiteSpace($remoteNodeBin)) {
  Write-Warning "Remote node bin dir not detected; falling back to /usr/local/bin"
  $remoteNodeBin = '/usr/local/bin'
}
Write-Host "Remote node bin: $remoteNodeBin"

$frontendInputHash = Get-PathFingerprint $clientDir @('dist', 'node_modules')
$serverInputHash = Get-PathFingerprint (Join-Path $root 'server') @('node_modules', '.env')
$ecosystemHash = Get-PathFingerprint (Join-Path $root 'ecosystem.config.js')
$backendInputHash = Get-StringHash("server=$serverInputHash`necosystem=$ecosystemHash")
$npmInputParts = @()
foreach ($npmFile in @((Join-Path $root 'server/package.json'), (Join-Path $root 'server/package-lock.json'))) {
  if (Test-Path $npmFile) {
    $npmInputParts += "$(Split-Path $npmFile -Leaf)=$((Get-FileHash -Algorithm SHA256 -LiteralPath $npmFile).Hash.ToLowerInvariant())"
  }
}
$npmInputHash = Get-StringHash(($npmInputParts -join "`n"))
$browserLibFingerprint = Get-PathFingerprint (Join-Path $root '.browser_libs') @()
$browserInputHash = Get-StringHash("browser=v2`npackage=$npmInputHash`nlibs=$browserLibFingerprint")
$gitBranch = (& git -C $root branch --show-current 2>$null | Out-String).Trim()
$gitCommit = (& git -C $root rev-parse --short HEAD 2>$null | Out-String).Trim()
$gitStatusLines = @(& git -C $root status --porcelain=v1 --untracked-files=all 2>$null)
$gitTrackedChanges = @($gitStatusLines | Where-Object { $_ -and $_.Substring(0, 2).Trim() -ne '??' }).Count
$gitUntrackedChanges = @($gitStatusLines | Where-Object { $_ -and $_.Substring(0, 2).Trim() -eq '??' }).Count
$gitTreeState = if ($gitStatusLines.Count -eq 0) { 'clean' } else { 'dirty' }

Write-Host '[0/14] Deploy context...'
Write-Host "Script path: $($MyInvocation.MyCommand.Path)"
Write-Host "Workspace root: $root"
Write-Host "Remote root: $RemoteRoot"
Write-Host "Mode: $(if ($DryRun) { 'DRY RUN' } else { 'LIVE DEPLOY' })"
Write-Host "[Git] Branch: $(if ($gitBranch) { $gitBranch } else { '(detached HEAD)' }) | HEAD: $(if ($gitCommit) { $gitCommit } else { 'unknown' }) | tree: $gitTreeState | tracked changes: $gitTrackedChanges | untracked files: $gitUntrackedChanges"
Write-Host '[Git] Source: current local working tree; local staged, unstaged, and untracked source can be included.'

Write-Host '[1/14] Pre-deploy health gate...'
$preHealth = (Invoke-Remote "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5002/api/health || true").Trim()
if ($preHealth -ne '200') {
  Write-Warning "Pre-deploy gate: current primary backend unhealthy (HTTP $preHealth). Continuing because this deploy is intended to recover the app."
}

Write-Host '[1.1/14] Remote env safety gate...'
$remoteEnvPath = "$RemoteRoot/secrets/.env.production"
$remoteEnvGuard = Invoke-Remote @"
if [ ! -f "$remoteEnvPath" ]; then
  echo "ERR:NO_ENV_FILE"
  exit 0
fi
JWT_LINE="`$(grep -E '^JWT_SECRET=' "$remoteEnvPath" | tail -n1 || true)"
SESSION_LINE="`$(grep -E '^SESSION_SECRET=' "$remoteEnvPath" | tail -n1 || true)"
FRONTEND_LINE="`$(grep -E '^FRONTEND_URL=' "$remoteEnvPath" | tail -n1 || true)"
if [ -z "`$JWT_LINE" ]; then echo "ERR:NO_JWT_SECRET"; fi
if [ -z "`$SESSION_LINE" ]; then echo "ERR:NO_SESSION_SECRET"; fi
if [ -z "`$FRONTEND_LINE" ]; then echo "ERR:NO_FRONTEND_URL"; fi
if echo "`$JWT_LINE" | grep -qi 'change_me'; then echo "ERR:JWT_PLACEHOLDER"; fi
if echo "`$SESSION_LINE" | grep -qi 'change_me'; then echo "ERR:SESSION_PLACEHOLDER"; fi
if ! echo "`$FRONTEND_LINE" | grep -q 'https://office.speednetkhulna.com'; then
  echo "WARN:FRONTEND_URL_NOT_OFFICE=`$FRONTEND_LINE"
fi
"@
if ($remoteEnvGuard -match 'ERR:NO_ENV_FILE') { throw "Remote env missing: $remoteEnvPath" }
if ($remoteEnvGuard -match 'ERR:NO_JWT_SECRET') { throw "Remote env missing JWT_SECRET in $remoteEnvPath" }
if ($remoteEnvGuard -match 'ERR:NO_SESSION_SECRET') { throw "Remote env missing SESSION_SECRET in $remoteEnvPath" }
if ($remoteEnvGuard -match 'ERR:NO_FRONTEND_URL') { throw "Remote env missing FRONTEND_URL in $remoteEnvPath" }
if ($remoteEnvGuard -match 'ERR:JWT_PLACEHOLDER') { throw "Remote env has placeholder JWT_SECRET in $remoteEnvPath" }
if ($remoteEnvGuard -match 'ERR:SESSION_PLACEHOLDER') { throw "Remote env has placeholder SESSION_SECRET in $remoteEnvPath" }
if ($remoteEnvGuard -match 'WARN:FRONTEND_URL_NOT_OFFICE=') {
  Write-Warning ($remoteEnvGuard.Trim())
}
if ([string]::IsNullOrWhiteSpace($script:WhatsAppApiKey) -or $script:WhatsAppApiKey -eq '""') { throw 'WHATSAPP_WORKER_API_KEY missing in ops/deploy.env - refusing to deploy placeholder.' }

Write-Host '[1.2/14] Remote WhatsApp runtime preflight...'
$chromeProbe = Invoke-Remote "sh -lc 'command -v google-chrome || command -v chromium-browser || command -v chromium || command -v chrome || true' 2>/dev/null"
if ([string]::IsNullOrWhiteSpace($chromeProbe)) {
  $configuredBrowserPath = (Invoke-Remote @"
if [ -f "$remoteEnvPath" ]; then
  grep -E '^PUPPETEER_EXECUTABLE_PATH=' "$remoteEnvPath" | tail -n1 | cut -d'=' -f2-
fi
"@).Trim()
  if (-not [string]::IsNullOrWhiteSpace($configuredBrowserPath) -and (Test-RemoteExecutable $configuredBrowserPath)) {
    Write-Host "Found configured browser executable: $configuredBrowserPath"
  } else {
    Write-Warning 'No Chrome/Chromium executable found on the host PATH or valid PUPPETEER_EXECUTABLE_PATH. WhatsApp Web automation may fail until a valid browser binary is configured.'
  }
} else {
  Write-Host "Found browser candidate: $($chromeProbe.Trim())"
}

$remoteFrontendHash = Get-RemoteMeta 'frontend.sha256'
$remoteBackendHash = Get-RemoteMeta 'backend.sha256'
$remoteNpmHash = Get-RemoteMeta 'npm.sha256'
$remoteBrowserHash = Get-RemoteMeta 'browser.sha256'
$remoteScriptsHash = Get-RemoteMeta 'scripts.sha256'
$remoteBrowserPathMeta = Get-RemoteMeta 'browser.path'
$remoteBrowserExecutableReady = Test-RemoteExecutable $remoteBrowserPathMeta
if ($global:RemoteMetaFetchFailed -and -not $DryRun) {
  throw 'Cannot read remote deploy markers; refusing live deploy because change detection is unavailable.'
}

# Monitor script contents are generated here (right after remote meta fetch) so the
# deploy plan below can report scripts status. $scriptsInputHash is computed from the
# same in-memory strings that step [11/14] later writes to tmp files, so the marker
# stays consistent (file bytes written later are byte-identical to these strings).
$switchScript = @"
#!/usr/bin/env bash
set -euo pipefail
TARGET_PORT="`${1:-}"
if [[ "`$TARGET_PORT" != "5002" && "`$TARGET_PORT" != "5003" ]]; then
  echo "usage: switch_api_upstream.sh 5002|5003" >&2
  exit 1
fi
mkdir -p "`${HOME:-/home/officemgt}/.pm2"
export PM2_HOME="`${PM2_HOME:-`${HOME:-/home/officemgt}/.pm2}"
PM2_BIN="`$(command -v pm2 2>/dev/null || ls -1 "`${HOME:-/home/officemgt}/.nvm/versions/node/"*/bin/pm2 2>/dev/null | tail -n 1 || echo pm2)"
if [[ "`$TARGET_PORT" == "5002" ]]; then
  "`$PM2_BIN" restart office-api-a --update-env >/dev/null 2>&1 || true
else
  "`$PM2_BIN" restart office-api-b --update-env >/dev/null 2>&1 || true
fi
echo "active_upstream=`$TARGET_PORT"
"@

$watchdogScript = @"
#!/usr/bin/env bash
set -u
APP_ROOT="$RemoteRoot"
LOG_FILE="`$APP_ROOT/logs/health_watchdog.log"
ECO_FILE="`$APP_ROOT/ecosystem.config.js"
ENV_FILE="$monitorEnvRemotePath"
SWITCH_SCRIPT="`$APP_ROOT/scripts/switch_api_upstream.sh"
ALERT_STATE_FILE="`$APP_ROOT/logs/watchdog_alert_state.txt"
STATE_FILE="`$APP_ROOT/logs/health_watchdog_state.env"
LOCK_DIR="`$APP_ROOT/logs/health_watchdog.lock"
WATCHDOG_FAIL_THRESHOLD="`${WATCHDOG_FAIL_THRESHOLD:-2}"
PM2_PING_FAIL_THRESHOLD="`${PM2_PING_FAIL_THRESHOLD:-2}"
mkdir -p "`$APP_ROOT/logs"
[ -f "`$ENV_FILE" ] && source "`$ENV_FILE"
export HOME="/home/officemgt"
export PM2_HOME="`${PM2_HOME:-/home/officemgt/.pm2}"
export PATH="${remoteNodeBin}:/usr/local/bin:/usr/bin:/bin"
if ! mkdir "`$LOCK_DIR" 2>/dev/null; then
  if [ -n "`$(find "`$LOCK_DIR" -maxdepth 0 -mmin +5 2>/dev/null)" ]; then
    rmdir "`$LOCK_DIR" 2>/dev/null || rm -rf "`$LOCK_DIR" 2>/dev/null || true
    mkdir "`$LOCK_DIR" 2>/dev/null || exit 0
  else
    exit 0
  fi
fi
trap 'rmdir "`$LOCK_DIR" >/dev/null 2>&1 || true' EXIT
PM2_BIN="`$(command -v pm2 2>/dev/null || ls -1 /home/officemgt/.nvm/versions/node/*/bin/pm2 2>/dev/null | tail -n 1 || echo pm2)"
`$APP_ROOT/logs 2>/dev/null || true
send_alert() {
  local text="`$1"
  [ -z "`${WEBHOOK_URL:-}" ] && return 0
  local now=`$(date +%s)
  local last=0
  [ -f "`$ALERT_STATE_FILE" ] && last=`$(cat "`$ALERT_STATE_FILE" 2>/dev/null | tr -cd '0-9')
  case "`$last" in ''|*[!0-9]*) last=0;; esac
  [ `$((now-last)) -lt 120 ] && return 0
  echo "`$now" > "`$ALERT_STATE_FILE"
  local payload="{\"text\":\"office watchdog: `$text @ `$(date -Iseconds)\"}"
  curl -k -s -m 8 -X POST -H "Content-Type: application/json" -d "`$payload" "`${WEBHOOK_URL}" >/dev/null 2>&1 || true
}
ensure_pm2_apps() {
  local have_a=0 have_b=0 have_w=0
  "`$PM2_BIN" describe office-api-a >/dev/null 2>&1 && have_a=1
  "`$PM2_BIN" describe office-api-b >/dev/null 2>&1 && have_b=1
  "`$PM2_BIN" describe whatsapp-worker >/dev/null 2>&1 && have_w=1
  if [ `$((have_a+have_b)) -lt 2 ]; then
    "`$PM2_BIN" start "`$ECO_FILE" --only office-api-a,office-api-b --update-env >/dev/null 2>&1 || true
    "`$PM2_BIN" save >/dev/null 2>&1 || true
    echo "`$(date -Iseconds) pm2 app list repaired" >> "`$LOG_FILE"
    send_alert "pm2 app list repaired"
    sleep 2
  fi
  if [ "`$have_w" -eq 0 ]; then
    "`$PM2_BIN" start "`$ECO_FILE" --only whatsapp-worker --update-env >/dev/null 2>&1 || true
    "`$PM2_BIN" save >/dev/null 2>&1 || true
    echo "`$(date -Iseconds) whatsapp-worker missing -> recreated" >> "`$LOG_FILE"
    send_alert "whatsapp-worker missing -> recreated"
    sleep 3
  fi
}
check_port() {
  local p="`$1"
  local code=`$(curl -s -m 6 -o /dev/null -w '%{http_code}' "http://127.0.0.1:`$p/api/health/ready" || echo 000)
  [ "`$code" == "200" ]
}
if ! "`$PM2_BIN" ping >/dev/null 2>&1; then
  "`$PM2_BIN" resurrect >/dev/null 2>&1 || true
  sleep 3
  "`$PM2_BIN" ping >/dev/null 2>&1 || "`$PM2_BIN" start "`$ECO_FILE" --only office-api-a,office-api-b --update-env >/dev/null 2>&1 || true
  "`$PM2_BIN" describe whatsapp-worker >/dev/null 2>&1 || "`$PM2_BIN" start "`$ECO_FILE" --only whatsapp-worker --update-env >/dev/null 2>&1 || true
  "`$PM2_BIN" save >/dev/null 2>&1 || true
  exit 0
fi
ensure_pm2_apps
active_port="5002"
standby_port="5003"
a_ok=0; b_ok=0
check_port 5002 && a_ok=1
check_port 5003 && b_ok=1
if [ "`$a_ok" -eq 0 ]; then
  "`$PM2_BIN" restart office-api-a --update-env >/dev/null 2>&1 || true
  echo "`$(date -Iseconds) restarted office-api-a (5002)" >> "`$LOG_FILE"
  sleep 2
  check_port 5002 && a_ok=1
fi
if [ "`$b_ok" -eq 0 ]; then
  "`$PM2_BIN" restart office-api-b --update-env >/dev/null 2>&1 || true
  echo "`$(date -Iseconds) restarted office-api-b (5003)" >> "`$LOG_FILE"
  sleep 2
  check_port 5003 && b_ok=1
fi
if [ "`$a_ok" -eq 0 ] && [ "`$b_ok" -eq 1 ]; then
  "`$SWITCH_SCRIPT" 5003 >/dev/null 2>&1
  echo "`$(date -Iseconds) switch upstream 5002 -> 5003" >> "`$LOG_FILE"
elif [ "`$b_ok" -eq 0 ] && [ "`$a_ok" -eq 1 ]; then
  "`$SWITCH_SCRIPT" 5002 >/dev/null 2>&1
  echo "`$(date -Iseconds) switch upstream 5003 -> 5002" >> "`$LOG_FILE"
elif [ "`$a_ok" -eq 0 ] && [ "`$b_ok" -eq 0 ]; then
  "`$PM2_BIN" restart office-api-a --update-env >/dev/null 2>&1 || true
  "`$PM2_BIN" restart office-api-b --update-env >/dev/null 2>&1 || true
  echo "`$(date -Iseconds) both backends unhealthy -> restarted both" >> "`$LOG_FILE"
  send_alert "both backends unhealthy -> restarted both"
fi
if ! curl -fsS -m 6 http://127.0.0.1:4010/health >/dev/null 2>&1; then
  "`$PM2_BIN" reload "`$ECO_FILE" --only whatsapp-worker --update-env >/dev/null 2>&1 || "`$PM2_BIN" start "`$ECO_FILE" --only whatsapp-worker --update-env >/dev/null 2>&1 || true
  sleep 5
  if curl -fsS -m 6 http://127.0.0.1:4010/health >/dev/null 2>&1; then
    echo "`$(date -Iseconds) whatsapp-worker unhealthy -> restarted" >> "`$LOG_FILE"
    send_alert "whatsapp-worker unhealthy -> restarted"
    "`$PM2_BIN" save >/dev/null 2>&1 || true
  else
    echo "`$(date -Iseconds) whatsapp-worker still unhealthy after restart" >> "`$LOG_FILE"
  fi
fi
"@

$syntheticScript = @"
#!/usr/bin/env bash
set -u
APP_ROOT="$RemoteRoot"
LOG_FILE="`$APP_ROOT/logs/synthetic_30s.log"
STATE_FILE="`$APP_ROOT/logs/synthetic_state.txt"
ENV_FILE="$monitorEnvRemotePath"
mkdir -p "`$APP_ROOT/logs"

[[ -f "`$ENV_FILE" ]] && source "`$ENV_FILE"

WEB_BASE="`${MONITOR_BASE_URL:-https://office.speednetkhulna.com}"
UPLOAD_PATH="`${MONITOR_UPLOAD_PATH:-/uploads/health-check.txt}"
AUTH_URL="`${MONITOR_AUTH_URL:-}"
AUTH_BEARER="`${MONITOR_AUTH_BEARER:-}"
WEBHOOK_URL="`${MONITOR_WEBHOOK_URL:-}"

check_url() {
  local url="`$1"
  local code
  code="`$(curl -k -s -m 8 -o /dev/null -w '%{http_code}' "`$url" || echo 000)"
  [[ "`$code" == "200" ]]
}

ok=1
check_url "`$WEB_BASE/api/health/live" || ok=0
check_url "`$WEB_BASE/api/health/ready" || ok=0
check_url "`$WEB_BASE`$UPLOAD_PATH" || ok=0

if [[ -n "`$AUTH_URL" && -n "`$AUTH_BEARER" ]]; then
  auth_code="`$(curl -k -s -m 8 -o /dev/null -w '%{http_code}' -H "Authorization: Bearer `$AUTH_BEARER" "`$AUTH_URL" || echo 000)"
  [[ "`$auth_code" == "200" ]] || ok=0
fi

fails=0
[[ -f "`$STATE_FILE" ]] && fails="`$(cat "`$STATE_FILE" 2>/dev/null | tr -cd '0-9')"
case "`$fails" in ''|*[!0-9]*) fails=0;; esac
if [[ "`$ok" -eq 1 ]]; then
  fails=0
  echo "`$(date -Iseconds) status=ok" >> "`$LOG_FILE"
else
  fails="`$((fails+1))"
  echo "`$(date -Iseconds) status=fail consecutive=`$fails" >> "`$LOG_FILE"
fi
echo "`$fails" > "`$STATE_FILE"

if [[ "`$fails" -ge 2 && -n "`$WEBHOOK_URL" ]]; then
  payload="{\"text\":\"office monitor alert: consecutive failures=`$fails at `$(date -Iseconds)\"}"
  curl -k -s -m 8 -X POST -H "Content-Type: application/json" -d "`$payload" "`$WEBHOOK_URL" >/dev/null 2>&1 || true
fi
"@

$monitorEnv = @"
# Optional monitor settings. Leave blank to disable alert delivery.
MONITOR_BASE_URL="https://office.speednetkhulna.com"
MONITOR_UPLOAD_PATH="/uploads/health-check.txt"
# MONITOR_AUTH_URL="https://office.speednetkhulna.com/api/sidebar"
# MONITOR_AUTH_BEARER="<jwt-token>"
# MONITOR_WEBHOOK_URL="https://your-webhook-endpoint"
"@
$dailyReportLocalPath = $dailyReportTemplate
$scriptsInputHash = Get-StringHash(@(
  (Get-StringHash (($switchScript -replace "`r", ""))),
  (Get-StringHash (($watchdogScript -replace "`r", ""))),
  (Get-StringHash (($syntheticScript -replace "`r", ""))),
  (Get-StringHash (($monitorEnv -replace "`r", ""))),
  (Get-PathFingerprint $dailyReportLocalPath)
) -join "`n")
$shouldDeployScripts = $ForceScripts -or ($remoteScriptsHash -ne $scriptsInputHash)
$scriptsReason = if ($ForceScripts) {
  'forced by -ForceScripts'
} elseif ([string]::IsNullOrWhiteSpace($remoteScriptsHash)) {
  'no remote marker yet'
} elseif ($remoteScriptsHash -ne $scriptsInputHash) {
  'generated script hash changed'
} else {
  'generated content unchanged'
}

$shouldDeployFrontend = (-not $BackendOnly) -and ($ForceFrontend -or ($remoteFrontendHash -ne $frontendInputHash))
$shouldDeployBackend = $ForceBackend -or ($remoteBackendHash -ne $backendInputHash)
$npmInputsChanged = $ForceNpmInstall -or $shouldDeployBackend -or [string]::IsNullOrWhiteSpace($remoteNpmHash) -or ($remoteNpmHash -ne $npmInputHash)
$shouldRunNpmInstall = (-not $SkipNpmInstall) -and $npmInputsChanged
$frontendBuildBlocked = $SkipFrontendBuild -and $shouldDeployFrontend
$npmInstallBlocked = $SkipNpmInstall -and $npmInputsChanged
$shouldDeployBrowser = $false # Browser bundle disabled - host google-chrome-stable is used instead

$frontendReason = if ($BackendOnly) {
  'disabled by -BackendOnly; frontend marker preserved'
} elseif ($ForceFrontend) {
  'forced by -ForceFrontend'
} elseif ([string]::IsNullOrWhiteSpace($remoteFrontendHash)) {
  'no remote marker yet'
} elseif ($remoteFrontendHash -ne $frontendInputHash) {
  'source hash changed'
} else {
  'unchanged source hash'
}

$backendReason = if ($ForceBackend) {
  'forced by -ForceBackend'
} elseif ([string]::IsNullOrWhiteSpace($remoteBackendHash)) {
  'no remote marker yet'
} elseif ($remoteBackendHash -ne $backendInputHash) {
  'source hash changed'
} else {
  'unchanged source hash'
}

$npmReason = if ($npmInstallBlocked) {
  'BLOCKED: dependency/backend inputs changed while -SkipNpmInstall was requested'
} elseif ($SkipNpmInstall) {
  'disabled by -SkipNpmInstall; inputs unchanged'
} elseif ($ForceNpmInstall) {
  'forced by -ForceNpmInstall'
} elseif ($shouldDeployBackend) {
  'backend deploy required'
} elseif ([string]::IsNullOrWhiteSpace($remoteNpmHash)) {
  'no remote marker yet'
} elseif ($remoteNpmHash -ne $npmInputHash) {
  'package manifest hash changed'
} else {
  'lockfile/manifests unchanged'
}

$browserReason = if ([string]::IsNullOrWhiteSpace($remoteBrowserHash)) {
  'no remote browser marker yet'
} elseif (-not $remoteBrowserExecutableReady) {
  'remote browser executable missing'
} elseif ($remoteBrowserHash -ne $browserInputHash) {
  'browser bundle hash changed'
} else {
  'remote browser already present'
}

Write-Host "[Plan] Frontend deploy: $(if ($shouldDeployFrontend) { 'yes' } else { 'skip' }) [$frontendReason]"
Write-Host "[Plan] Frontend build: $(if ($frontendBuildBlocked) { 'BLOCKED' } elseif ($shouldDeployFrontend -and -not $SkipFrontendBuild) { 'yes' } elseif ($shouldDeployFrontend) { 'skip by request' } else { 'skip; source unchanged' })"
Write-Host "[Plan] Backend deploy: $(if ($shouldDeployBackend) { 'yes' } else { 'skip' }) [$backendReason]"
Write-Host "[Plan] npm install: $(if ($shouldRunNpmInstall) { 'yes' } else { 'skip' }) [$npmReason]"
Write-Host "[Plan] Browser bundle: $(if ($shouldDeployBrowser) { 'yes' } else { 'skip' }) [$browserReason]"
Write-Host "[Plan] Ops scripts: $(if ($shouldDeployScripts) { 'yes' } else { 'skip' }) [$scriptsReason]"
if ($global:RemoteMetaFetchFailed) {
  Write-Host '[Plan] BLOCKED: remote deploy markers could not be read; preview is incomplete.'
}
if ($shouldDeployScripts) {
  Write-Host '[Plan] Cron changes: yes [watchdog/health checks plus daily DB and files/secrets backups to mega-crypt; 30-day retention cleanup]'
} else {
  Write-Host '[Plan] Cron changes: skip [generated ops scripts unchanged]'
}

if ($DryRun) {
  Write-Host ''
  Write-Host '[DryRun] Preview complete.'
  Write-Host '[DryRun] Read-only checks were executed: context, env safety, health probe, remote meta lookup, browser preflight.'
  Write-Host '[DryRun] No build, upload, install, PM2 reload, cron change, or remote file mutation was performed.'
  return
}

if ($frontendBuildBlocked) {
  throw 'Refusing to deploy changed frontend source with -SkipFrontendBuild; build the current source first.'
}
if ($npmInstallBlocked) {
  throw 'Refusing to skip npm install when backend or dependency manifests changed; remove -SkipNpmInstall.'
}

Write-Host '[2/14] Building frontend...'
if ($shouldDeployFrontend -and -not $SkipFrontendBuild) {
  Push-Location $clientDir
  npm run build
  Pop-Location
} else {
  Write-Host 'Skipped frontend build (unchanged source).'
}

Require-Path -path (Join-Path $distDir 'index.html') -label 'dist/index.html'
Require-Path -path (Join-Path $distDir 'assets') -label 'dist/assets'
$localIndex = Get-Content -Raw (Join-Path $distDir 'index.html')
$localMainJs = [regex]::Match($localIndex, 'assets\/index-[^"]+\.js').Value
if (-not $localMainJs) {
  throw 'Unable to detect main frontend bundle from local dist/index.html'
}
Write-Host "Local frontend bundle: $localMainJs"

Write-Host '[3/14] Preparing backend archive...'
if (Test-Path $tmpDir) {
  Remove-Item -Path $tmpDir -Recurse -Force
}
New-Item -Path $tmpDir -ItemType Directory | Out-Null

if ($shouldDeployBackend) {
  tar.exe -czf $bundlePath --format=ustar `
    --exclude='server/node_modules' `
    --exclude='server/.env' `
    --exclude='whatsapp-worker/node_modules' `
    --exclude='whatsapp-worker/.env' `
    --exclude='whatsapp-worker/.wwebjs_auth' `
    --exclude='whatsapp-worker/.wwebjs_cache' `
    -C $root ecosystem.config.js `
    -C $root server `
    -C $root whatsapp-worker
  if ($LASTEXITCODE -ne 0) {
    throw 'Failed to create backend archive.'
  }
} else {
  Write-Host 'Skipped backend archive creation (unchanged source).'
}

Write-Host '[4/14] Remote preflight (paths + permissions)...'
# NOTE (2026-10-10): batched into ONE SSH session (was 10 logins) to avoid
# the rapid-login throttle. Same for the other step batches below.
Invoke-Remote @"
mkdir -p $RemoteRoot/client/dist/assets $remoteTmp $RemoteRoot/server/controllers $RemoteRoot/server/routes $RemoteRoot/server/middleware $RemoteRoot/server/utilities $RemoteRoot/server/migrations $RemoteRoot/scripts $RemoteRoot/logs
chmod u+rwx $RemoteRoot/server $RemoteRoot/scripts $RemoteRoot/logs $remoteTmp $RemoteRoot/client/dist $RemoteRoot/client/dist/assets
find $RemoteRoot/server -type d -exec chmod u+rwx {} \; && find $RemoteRoot/server -type f -exec chmod u+rw {} \;
grep -q '^WHATSAPP_GROUP_NOTIFICATIONS_ENABLED=' $remoteEnvPath || echo 'WHATSAPP_GROUP_NOTIFICATIONS_ENABLED=true' >> $remoteEnvPath
grep -q '^WHATSAPP_GROUP_NAME=' $remoteEnvPath || echo 'WHATSAPP_GROUP_NAME=Speed Net | Leave Updates' >> $remoteEnvPath
grep -q '^WHATSAPP_APPROVAL_BASE_URL=' $remoteEnvPath || echo 'WHATSAPP_APPROVAL_BASE_URL=https://office.speednetkhulna.com' >> $remoteEnvPath
grep -q '^WHATSAPP_WORKER_BASE_URL=' $remoteEnvPath || echo 'WHATSAPP_WORKER_BASE_URL=http://127.0.0.1:4010' >> $remoteEnvPath
grep -q '^WHATSAPP_WORKER_API_KEY=' $remoteEnvPath || echo 'WHATSAPP_WORKER_API_KEY=${WhatsAppApiKey}' >> $remoteEnvPath
grep -q '^WHATSAPP_WORKER_PULL_MODE=' $remoteEnvPath || echo 'WHATSAPP_WORKER_PULL_MODE=true' >> $remoteEnvPath
grep -q '^PUPPETEER_EXECUTABLE_PATH=' $remoteEnvPath || echo 'PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome-stable' >> $remoteEnvPath
"@
Invoke-Remote @"
mkdir -p $RemoteRoot/whatsapp-worker
if [ ! -f "$RemoteRoot/whatsapp-worker/.env" ]; then
  cat > "$RemoteRoot/whatsapp-worker/.env" << 'WORKEREOF'
WHATSAPP_WORKER_API_KEY=$WhatsAppApiKey
WHATSAPP_GROUP_NOTIFICATIONS_ENABLED=true
WHATSAPP_GROUP_NAME=Speed Net | Leave Updates
WHATSAPP_APPROVAL_BASE_URL=https://office.speednetkhulna.com
WHATSAPP_WORKER_BASE_URL=http://127.0.0.1:4010
WHATSAPP_WORKER_PULL_MODE=true
MAIN_PORTAL_BASE_URL=http://127.0.0.1:8080
PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome-stable
WORKER_HOST=127.0.0.1
PORT=4010
NODE_ENV=production
WORKEREOF
  chmod 600 "$RemoteRoot/whatsapp-worker/.env"
fi
"@

Write-Host '[5/14] Uploading frontend to staging folder...'
if ($shouldDeployFrontend) {
  $frontendBundlePath = Join-Path $tmpDir 'frontend_bundle.tgz'
  if (Test-Path $frontendBundlePath) { Remove-Item -Path $frontendBundlePath -Force }

  Write-Host "Creating local frontend archive..."
  tar.exe -czf $frontendBundlePath --format=ustar -C $distDir .

  if ($LASTEXITCODE -ne 0) { throw 'Failed to create frontend bundle.' }

  Write-Host "Uploading frontend archive..."
  Invoke-Upload $frontendBundlePath "${Server}:$remoteTmp/frontend_bundle.tgz" 'frontend bundle'

  Write-Host "Extracting frontend on remote server..."
  Invoke-Remote "rm -rf $remoteFrontendStage && mkdir -p $remoteFrontendStage && cd $remoteFrontendStage && tar -xzf $remoteTmp/frontend_bundle.tgz && rm -f $remoteTmp/frontend_bundle.tgz"
} else {
  Write-Host 'Skipped frontend upload (unchanged source).'
}

Write-Host '[6/14] Swapping frontend atomically...'
if ($shouldDeployFrontend) {
  Invoke-Remote "rm -rf $RemoteRoot/client/dist_new && cp -a $remoteFrontendStage $RemoteRoot/client/dist_new || { echo 'frontend stage copy failed'; exit 1; }; if [ -d $RemoteRoot/client/dist ]; then mv $RemoteRoot/client/dist $RemoteRoot/client/dist_prev || { echo 'frontend swap failed, keeping existing dist'; rm -rf $RemoteRoot/client/dist_new; exit 1; }; fi; mv $RemoteRoot/client/dist_new $RemoteRoot/client/dist || { echo 'frontend swap failed, restoring dist_prev'; rm -rf $RemoteRoot/client/dist_new; if [ ! -d $RemoteRoot/client/dist ] && [ -d $RemoteRoot/client/dist_prev ]; then mv $RemoteRoot/client/dist_prev $RemoteRoot/client/dist; fi; exit 1; }; rm -rf $RemoteRoot/client/dist_prev $remoteFrontendStage; echo 'frontend swap ok'"
  Set-RemoteMeta 'frontend.sha256' $frontendInputHash
} else {
  Write-Host 'Skipped frontend swap (unchanged source).'
}

Write-Host '[7/14] Uploading + extracting backend...'
if ($shouldDeployBackend) {
  Invoke-Upload $bundlePath "${Server}:$remoteTmp/server_bundle.tgz" 'backend bundle'
  Invoke-Remote "cd $RemoteRoot && tar --warning=no-unknown-keyword -xzf $remoteTmp/server_bundle.tgz --no-same-owner --no-same-permissions --no-overwrite-dir && rm -f $remoteTmp/server_bundle.tgz"
Invoke-Remote @"
find $RemoteRoot/server -type d -exec chmod u+rwx {} \; && find $RemoteRoot/server -type f -exec chmod u+rw {} \;
mkdir -p $RemoteRoot/secrets && chmod 700 $RemoteRoot/secrets && chmod 600 $remoteEnvPath
echo 'ok' > $RemoteRoot/uploads/health-check.txt && chmod 664 $RemoteRoot/uploads/health-check.txt
"@
  Invoke-Remote @"
mkdir -p $RemoteRoot/backups/db && chmod 755 $backupScriptRemotePath && sed -i 's/\r$//' $backupScriptRemotePath
mkdir -p $RemoteRoot/backups/files && chmod 755 $filesBackupScriptRemotePath && sed -i 's/\r$//' $filesBackupScriptRemotePath
"@
  Set-RemoteMeta 'backend.sha256' $backendInputHash
} else {
  Write-Host 'Skipped backend upload/extract (unchanged source).'
}

Write-Host '[8/14] Uploads health marker (nginx aliases /uploads/ from $RemoteRoot/uploads)... (done in post-extract batch above)'

if ($shouldRunNpmInstall) {
  Write-Host '[9/14] Installing backend dependencies...'
  Invoke-Remote @"
set -e
export PATH="${remoteNodeBin}:`$PATH"
cd $RemoteRoot/server
PUPPETEER_SKIP_DOWNLOAD=1 npm ci --omit=dev --no-audit --no-fund > "$RemoteRoot/logs/npm-install.log" 2>&1
STATUS=`$?
tail -n 40 "$RemoteRoot/logs/npm-install.log" || true
exit `$STATUS
"@
  Invoke-Remote @"
set -e
export PATH="${remoteNodeBin}:`$PATH"
cd $RemoteRoot/whatsapp-worker
PUPPETEER_SKIP_DOWNLOAD=1 npm ci --omit=dev --no-audit --no-fund > "$RemoteRoot/logs/whatsapp-npm-install.log" 2>&1
STATUS=`$?
tail -n 40 "$RemoteRoot/logs/whatsapp-npm-install.log" || true
exit `$STATUS
"@
  Set-RemoteMeta 'npm.sha256' $npmInputHash
} else {
  Write-Host '[9/14] Skipped npm install.'
}

Write-Host '[9.1/14] Preparing Linux Chrome bundle for WhatsApp automation...'
if ($shouldDeployBrowser) {
  if (Test-Path $browserDownloadDir) {
    Remove-Item -Path $browserDownloadDir -Recurse -Force
  }
  New-Item -Path $browserDownloadDir -ItemType Directory | Out-Null

  Push-Location $root
  try {
    $downloadSucceeded = $false
    $downloadErrors = New-Object System.Collections.Generic.List[string]
    $localPuppeteer = Join-Path $root "server\node_modules\.bin\puppeteer.cmd"
    
    $browserInstallCommands = New-Object System.Collections.Generic.List[Object]
    if (Test-Path $localPuppeteer) {
      $browserInstallCommands.Add(@($localPuppeteer, 'browsers', 'install', 'chrome', '--platform', 'linux', '--path', $browserDownloadDir))
    }
    $browserInstallCommands.Add(@('npx.cmd', '--yes', '@puppeteer/browsers', 'install', 'chrome', '--platform', 'linux', '--path', $browserDownloadDir))
    $browserInstallCommands.Add(@('npx.cmd', '--yes', '-p', '@puppeteer/browsers', 'browsers', 'install', 'chrome', '--platform', 'linux', '--path', $browserDownloadDir))

    foreach ($cmdArgs in $browserInstallCommands) {
      $executable = $cmdArgs[0]
      $args = $cmdArgs[1..($cmdArgs.Length-1)]
      $commandLabel = "$executable $($args -join ' ')"
      
      Write-Host "Attempting browser download via: $commandLabel"
      try {
        & $executable @args
        if ($LASTEXITCODE -eq 0) {
          $downloadSucceeded = $true
          break
        }
        $downloadErrors.Add("${commandLabel} exited with code $LASTEXITCODE")
      } catch {
        $downloadErrors.Add("${commandLabel} failed: $($_.Exception.Message)")
      }
    }

    if (-not $downloadSucceeded) {
      $combinedDownloadErrors = ($downloadErrors -join ' | ')
      throw "Failed to download Linux Chrome bundle for WhatsApp automation. $combinedDownloadErrors"
    }
  } finally {
    Pop-Location
  }

  $browserExecutableLocal = Get-ChildItem $browserDownloadDir -Recurse -File -Filter chrome | Select-Object -First 1
  if (-not $browserExecutableLocal) {
    throw 'Linux Chrome bundle download succeeded but executable not found.'
  }
  $browserRemoteExecutable = $browserExecutableLocal.FullName.Substring($browserDownloadDir.Length).TrimStart('\','/')
  $browserRemoteExecutable = ($browserRemoteExecutable -replace '\\','/')
  $browserRemoteExecutable = "$browserRemoteExtract/$browserRemoteExecutable"

  if (Test-Path $browserBundlePath) {
    Remove-Item -Path $browserBundlePath -Force
  }
  tar.exe -czf $browserBundlePath --format=ustar -C $browserDownloadDir .
  if ($LASTEXITCODE -ne 0) {
    throw 'Failed to create browser bundle.'
  }

  Write-Host '[9.2/14] Uploading Linux Chrome bundle...'
  Invoke-Remote "mkdir -p $browserRemoteRoot"
  Invoke-Upload $browserBundlePath "${Server}:$browserRemoteRoot/browser_bundle.tgz" 'browser bundle'
  Invoke-Remote @"
rm -rf $browserRemoteExtract && mkdir -p $browserRemoteExtract && tar --warning=no-unknown-keyword -xzf $browserRemoteRoot/browser_bundle.tgz -C $browserRemoteExtract --no-same-owner --no-same-permissions --no-overwrite-dir && rm -f $browserRemoteRoot/browser_bundle.tgz
chmod +x $browserRemoteExecutable
if ! grep -q '^PUPPETEER_EXECUTABLE_PATH=' $remoteEnvPath; then echo 'PUPPETEER_EXECUTABLE_PATH=$browserRemoteExecutable' >> $remoteEnvPath; else sed -i 's#^PUPPETEER_EXECUTABLE_PATH=.*#PUPPETEER_EXECUTABLE_PATH=$browserRemoteExecutable#' $remoteEnvPath; fi
"@

  Write-Host '[9.3/14] Packaging browser shared libraries...'
  if (Test-Path $browserLibsDir) {
    Remove-Item -Path $browserLibsDir -Recurse -Force
  }
  New-Item -Path $browserLibsDir -ItemType Directory | Out-Null
  $browserLibRoots = @(
    (Join-Path $root '.browser_libs\at-spi2-atk'),
    (Join-Path $root '.browser_libs\at-spi2-core')
  )
  foreach ($libRoot in $browserLibRoots) {
    if (Test-Path $libRoot) {
      Copy-Item -Path $libRoot -Destination $browserLibsDir -Recurse -Force
    }
  }
  if (Test-Path (Join-Path $browserLibsDir 'at-spi2-atk')) {
    $browserLibBundlePath = Join-Path $tmpDir 'browser_libs.tgz'
    if (Test-Path $browserLibBundlePath) {
      Remove-Item -Path $browserLibBundlePath -Force
    }
    tar.exe -czf $browserLibBundlePath --format=ustar -C $browserLibsDir .
    if ($LASTEXITCODE -ne 0) {
      throw 'Failed to create browser libs bundle.'
    }
    Invoke-Upload $browserLibBundlePath "${Server}:$browserRemoteRoot/browser_libs.tgz" 'browser libs bundle'
    Invoke-Remote @"
rm -rf $browserRemoteLibs && mkdir -p $browserRemoteLibs && tar --warning=no-unknown-keyword -xzf $browserRemoteRoot/browser_libs.tgz -C $browserRemoteLibs --no-same-owner --no-same-permissions --no-overwrite-dir && rm -f $browserRemoteRoot/browser_libs.tgz
if ! grep -q '^WHATSAPP_LD_LIBRARY_PATH=' $remoteEnvPath; then echo 'WHATSAPP_LD_LIBRARY_PATH=$browserRemoteLibs/at-spi2-atk:$browserRemoteLibs/at-spi2-core' >> $remoteEnvPath; else sed -i 's#^WHATSAPP_LD_LIBRARY_PATH=.*#WHATSAPP_LD_LIBRARY_PATH=$browserRemoteLibs/at-spi2-atk:$browserRemoteLibs/at-spi2-core#' $remoteEnvPath; fi
"@
  } else {
    Write-Warning 'Browser shared-library bundle not found locally; WhatsApp browser may still fail if host lacks GTK accessibility libs.'
  }
  Write-Host "Linux Chrome bundle deployed to $browserRemoteExecutable"
  Set-RemoteMeta 'browser.sha256' $browserInputHash
  Set-RemoteMeta 'browser.path' $browserRemoteExecutable

  if ([string]::IsNullOrWhiteSpace($chromeProbe)) {
    Write-Host '[9.1/14] Attempting bundled Chromium bootstrap for WhatsApp automation...'
    try {
      Invoke-Remote "cd $RemoteRoot/server && npx --yes puppeteer browsers install chrome"
    } catch {
      Write-Warning "Bundled Chromium bootstrap failed. WhatsApp automation will still require a valid browser binary. $($_.Exception.Message)"
    }
  }
} else {
  $browserRemoteExecutable = $remoteBrowserPathMeta
  Write-Host "Skipped Linux Chrome bundle deploy (unchanged existing browser at $browserRemoteExecutable)."
}

Write-Host '[10/14] PM2 rolling reload (apps office-api-a:5002 / office-api-b:5003)...'
Invoke-Remote @"
set -euo pipefail
cd $RemoteRoot
export PM2_HOME="`${PM2_HOME:-/home/officemgt/.pm2}"
export PATH="${remoteNodeBin}:/usr/local/bin:/usr/bin:/bin"
PM2_BIN="`$(command -v pm2 2>/dev/null || ls -1 /home/officemgt/.nvm/versions/node/*/bin/pm2 2>/dev/null | tail -n 1 || echo pm2)"
health_ok() {
  curl -fsS -m 10 "http://127.0.0.1:`$1/api/health/ready" >/dev/null 2>&1
}
if `$PM2_BIN pid office-api-a >/dev/null 2>&1 && `$PM2_BIN pid office-api-b >/dev/null 2>&1; then
  `$PM2_BIN reload ecosystem.config.js --only office-api-a --env production --update-env >/dev/null
  sleep 4
  health_ok 5002 || { echo 'office-api-a failed readiness after reload'; exit 1; }
  `$PM2_BIN reload ecosystem.config.js --only office-api-b --env production --update-env >/dev/null
  sleep 4
  health_ok 5003 || { echo 'office-api-b failed readiness after reload'; exit 1; }
else
  `$PM2_BIN start ecosystem.config.js --only office-api-a,office-api-b --env production --update-env >/dev/null
  sleep 6
fi
if `$PM2_BIN describe whatsapp-worker >/dev/null 2>&1; then
  `$PM2_BIN reload ecosystem.config.js --only whatsapp-worker --env production --update-env >/dev/null
else
  `$PM2_BIN start ecosystem.config.js --only whatsapp-worker --env production --update-env >/dev/null
fi
sleep 3
`$PM2_BIN describe whatsapp-worker >/dev/null 2>&1 || { echo 'PM2 app not online: whatsapp-worker (missing after ensure)'; exit 1; }
`$PM2_BIN save >/dev/null
for app in office-api-a office-api-b whatsapp-worker; do
  app_pid="`$(`$PM2_BIN pid "`$app" 2>/dev/null | tail -n 1)"
  if [[ -z "`$app_pid" || "`$app_pid" == "0" ]]; then echo "PM2 app not online: `$app"; exit 1; fi
  echo "PM2 online: `$app (pid `$app_pid)"
done
"@

Write-Host '[11/14] Installing failover + watchdog + synthetic monitors...'
# NOTE: $switchScript / $watchdogScript / $syntheticScript / $monitorEnv are generated
# earlier (right after remote meta fetch) so the deploy plan can report scripts status.
$switchLocalPath = Join-Path $tmpDir 'switch_api_upstream.sh'
$watchdogLocalPath = Join-Path $tmpDir 'office_health_watchdog.sh'
$syntheticLocalPath = Join-Path $tmpDir 'synthetic_30s_monitor.sh'
$monitorEnvLocalPath = Join-Path $tmpDir '.monitor.env'
Write-Utf8NoBom -path $switchLocalPath -content ($switchScript -replace "`r", "")
Write-Utf8NoBom -path $watchdogLocalPath -content ($watchdogScript -replace "`r", "")
Write-Utf8NoBom -path $syntheticLocalPath -content ($syntheticScript -replace "`r", "")
Write-Utf8NoBom -path $monitorEnvLocalPath -content ($monitorEnv -replace "`r", "")
# NOTE: $scriptsInputHash / $shouldDeployScripts / $scriptsReason are computed earlier
# (right after remote meta fetch) so the deploy plan can report scripts status.

if ($shouldDeployScripts) {
  $scriptsTmpDir = Join-Path $tmpDir 'scripts_staging'
  if (Test-Path $scriptsTmpDir) { Remove-Item -Path $scriptsTmpDir -Recurse -Force }
  New-Item -Path $scriptsTmpDir -ItemType Directory | Out-Null

  # Copy generated scripts to the temporary folder with their target names
  Copy-Item -Path $switchLocalPath -Destination (Join-Path $scriptsTmpDir 'switch_api_upstream.sh') -Force
  Copy-Item -Path $watchdogLocalPath -Destination (Join-Path $scriptsTmpDir 'office_health_watchdog.sh') -Force
  Copy-Item -Path $syntheticLocalPath -Destination (Join-Path $scriptsTmpDir 'synthetic_30s_monitor.sh') -Force
  Copy-Item -Path $dailyReportLocalPath -Destination (Join-Path $scriptsTmpDir 'uptime_daily_report.sh') -Force

  $scriptsBundlePath = Join-Path $tmpDir 'scripts_bundle.tgz'
  if (Test-Path $scriptsBundlePath) { Remove-Item -Path $scriptsBundlePath -Force }

  Write-Host "Creating local scripts archive..."
  tar.exe -czf $scriptsBundlePath --format=ustar -C $scriptsTmpDir .
  
  # Clean up local temporary copies immediately
  Remove-Item -Path $scriptsTmpDir -Recurse -Force

  if ($LASTEXITCODE -ne 0) { throw 'Failed to create scripts bundle.' }

  Write-Host "Uploading scripts archive..."
  Invoke-Upload $scriptsBundlePath "${Server}:$remoteTmp/scripts_bundle.tgz" 'scripts bundle'

  Write-Host "Extracting scripts on remote server..."
  Invoke-Remote @"
cd $RemoteRoot && tar -xzf $remoteTmp/scripts_bundle.tgz -C $RemoteRoot/scripts/ && rm -f $remoteTmp/scripts_bundle.tgz
[ -f $monitorEnvRemotePath ] || cat > $monitorEnvRemotePath <<'EOF'
$monitorEnv
EOF
chmod +x $switchRemotePath $watchdogRemotePath $syntheticRemotePath $dailyReportRemotePath && chmod 600 $monitorEnvRemotePath
mkdir -p $RemoteRoot/backups && crontab -l > $RemoteRoot/backups/crontab-`$(date +%F).bak 2>/dev/null || true
(crontab -l 2>/dev/null | sed '/# BEGIN office-deploy/,/# END office-deploy/d'; echo '# BEGIN office-deploy'; echo '* * * * * for i in 0 10 20 30 40 50; do (sleep `$i; $watchdogRemotePath) & done; wait'; echo '* * * * * $syntheticRemotePath'; echo '* * * * * sleep 30; $syntheticRemotePath'; echo '5 0 * * * $dailyReportRemotePath'; echo '30 2 * * * bash $backupScriptRemotePath >> $RemoteRoot/backups/backup.log 2>&1'; echo '45 2 * * * bash $filesBackupScriptRemotePath >> $RemoteRoot/backups/backup.log 2>&1'; echo '@reboot sleep 10 && cd /home/officemgt/office_app && $remoteNodeBin/pm2 resurrect > /dev/null 2>&1'; echo '# END office-deploy') | crontab -
"@
  Set-RemoteMeta 'scripts.sha256' $scriptsInputHash
} else {
  Write-Host 'Skipped failover/watchdog/synthetic script upload (unchanged generated content).'
}

Write-Host '[12/14] Post-deploy health gate (dual backend + nginx reverse proxy)...'
$healthOut = Invoke-Remote "echo H5002=`$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5002/api/health/ready || true); echo H5003=`$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5003/api/health/ready || true); echo HNGX=`$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/api/health/ready || true); curl -sS -m 12 http://127.0.0.1:5002/api/health"
$health5002 = ([regex]::Match($healthOut, 'H5002=(\S+)').Groups[1].Value).Trim()
$health5003 = ([regex]::Match($healthOut, 'H5003=(\S+)').Groups[1].Value).Trim()
$healthNginx = ([regex]::Match($healthOut, 'HNGX=(\S+)').Groups[1].Value).Trim()
if ($health5002 -ne '200' -or $health5003 -ne '200' -or $healthNginx -ne '200') {
  throw "Post-deploy health gate failed. 5002=$health5002 5003=$health5003 nginx=$healthNginx"
}
$healthPayload = $healthOut
if ($healthPayload -notmatch '"status"\s*:\s*"OK"') {
  throw "Unexpected API health after deploy: $healthPayload"
}

Write-Host '[13/14] Incident-correlation baseline snapshot (7-day window)...'
$incidentCmd = @"
{
  export PATH="${remoteNodeBin}:/usr/local/bin:/usr/bin:/bin"
  export PM2_HOME="`${PM2_HOME:-/home/officemgt/.pm2}"
  date -Iseconds | sed 's/^/generated_at=/'
  echo '--- pm2 status ---'
  pm2 status office-api-a office-api-b
  echo '--- recent restarts ---'
  pm2 jlist | sed -n '1,200p'
  echo '--- 5xx samples (nginx access log) ---'
  tail -n 5000 /var/log/nginx/access.log 2>/dev/null | grep -E 'HTTP/1\.[01]" 5[0-9][0-9]' | tail -n 200 || true
} > $incidentReportPath
"@
Invoke-Remote $incidentCmd

Write-Host '[14/14] Verification and cleanup...'
$remoteIndex = Invoke-Remote "sed -n '1,40p' $RemoteRoot/client/dist/index.html"
$remoteBundle = [regex]::Match($remoteIndex, 'assets\/index-[^"]+\.js').Value
if (-not $remoteBundle) {
  throw 'Unable to detect remote frontend bundle from remote dist/index.html'
}
if ($remoteBundle -ne $localMainJs) {
  throw "Frontend bundle mismatch. Local=$localMainJs Remote=$remoteBundle."
}
$logoExistsInDist = (Invoke-Remote "test -f $RemoteRoot/client/dist/logo-b.png && echo yes || echo no").Trim()
if ($logoExistsInDist -ne 'yes') {
  throw "Frontend logo missing in deployed dist: $RemoteRoot/client/dist/logo-b.png"
}

if (Test-Path $tmpDir) {
  Remove-Item -Path $tmpDir -Recurse -Force
}

Write-Host 'DONE: Zero-downtime stabilization deploy completed (dual API + failover + monitors + gates).'
