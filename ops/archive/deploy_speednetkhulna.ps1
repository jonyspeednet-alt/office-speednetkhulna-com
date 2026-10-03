# ═══════════════════════════════════════════════════════════════════
# DEPRECATED — ARCHIVED. Do NOT use for office deploys.
# The old Apache/proxy.php flow (public_html) is superseded by
# ops/deploy_all_full.ps1 (PM2 + nginx, /home/officemgt/office_app).
# Kept for reference only.
# ═══════════════════════════════════════════════════════════════════
param(
  [string]$Server = $null,
  [int]$Port = ${SSH_PORT},
  [string]$Password = $null,
  [switch]$Pull,
  [switch]$Push,
  [switch]$Status,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

# ── Load deploy config from ops/deploy.env ──
$script:SshHostkey = '""'
$deployConfigPath = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'deploy.env'
if (Test-Path $deployConfigPath) {
  Get-Content $deployConfigPath | ForEach-Object {
    $line = $_.Trim()
    if ($line.StartsWith('#') -or [string]::IsNullOrWhiteSpace($line)) { return }
    if ($line -match '^([A-Z_]+)=(.*)$') {
      $key = $Matches[1]
      $val = $Matches[2]
      switch ($key) {
        'SSH_SERVER'   { $script:SshServer = $val }
        'SSH_PORT'     { $script:SshPort = $val }
        'SSH_PASSWORD' { if (-not $Password) { $script:Password = $val } }
        'SSH_HOSTKEY'  { $script:SshHostkey = $val }
      }
    }
  }
  if ($script:SshServer)   { $Server = $script:SshServer }
  if ($script:SshPort)     { $Port = [int]$script:SshPort }
  Write-Host "[Config] Loaded deploy config from $deployConfigPath"
} elseif (-not $Password) {
  Write-Warning "No deploy.env found and -Password not provided."
}
if (-not $Password -and $script:Password) { $Password = $script:Password }
if (-not $Server -and $env:SSH_HOST) { $Server = "officemgt@$($env:SSH_HOST)" }
if (-not $Server) { throw "No SSH server configured. Set SSH_SERVER in deploy.env or pass -Server parameter." }

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$siteDir = Join-Path $root 'speednetkhulna.com'
$tmpDir = Join-Path $root '.deploy_tmp'
$remotePublicHtml = '/home/officemgt/public_html'
$remoteTmp = '/tmp'

$pscp = 'C:\Program Files\PuTTY\pscp.exe'
$plink = 'C:\Program Files\PuTTY\plink.exe'
if (-not (Test-Path $pscp)) { $pscp = Join-Path $root 'ops\pscp.exe' }
if (-not (Test-Path $plink)) { $plink = Join-Path $root 'ops\plink.exe' }

$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'

function Assert-Tool([string]$path, [string]$name) {
  if (-not (Test-Path $path)) { throw "$name not found at: $path" }
}

function Invoke-Remote([string]$cmd) {
  $cmd = $cmd -replace "`r", ""
  $oldEAP = $ErrorActionPreference
  $ErrorActionPreference = 'SilentlyContinue'
  $output = & $plink -batch -hostkey "$SshHostkey" -ssh -P $Port -pw $Password $Server $cmd 2>&1
  $ErrorActionPreference = $oldEAP
  if ($LASTEXITCODE -ne 0) {
    $txt = ($output | Out-String).Trim()
    if ($txt) { throw "Remote command failed: $cmd`n$txt" }
    throw "Remote command failed: $cmd"
  }
  return ($output | Out-String)
}

function Get-SiteFingerprint([string]$path) {
  if (-not (Test-Path $path)) { return 'missing' }
  $files = Get-ChildItem -Path $path -Recurse -File | Where-Object {
    $_.Name -ne '*.bak' -and $_.Name -ne '*.bak_*' -and $_.Name -ne 'assets.zip'
  } | Sort-Object FullName
  $parts = @()
  foreach ($f in $files) {
    $rel = $f.FullName.Substring($path.Length + 1)
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $f.FullName).Hash.ToLowerInvariant()
    $parts += "$rel|$hash"
  }
  $combined = $parts -join "`n"
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($combined)
    return ([System.BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant()
  } finally { $sha.Dispose() }
}

# ── Validate ──
Assert-Tool -path $pscp -name 'pscp'
Assert-Tool -path $plink -name 'plink'
if (-not (Test-Path $siteDir)) { throw "Site directory not found: $siteDir" }

# ── Determine mode ──
if (-not $Pull -and -not $Push -and -not $Status) {
  Write-Host "Usage: .\deploy_speednetkhulna.ps1 -Pull | -Push | -Status"
  Write-Host ""
  Write-Host "Options:"
  Write-Host "  -Pull      Download site from server to local speednetkhulna.com/"
  Write-Host "  -Push      Upload local speednetkhulna.com/ to server"
  Write-Host "  -Status    Show local vs remote fingerprint"
  Write-Host "  -DryRun    Show what would be done without executing"
  exit 0
}

# ═══════════════════════════════════════
# STATUS
# ═══════════════════════════════════════
if ($Status) {
  Write-Host "=== speednetkhulna.com Status ==="
  Write-Host "Local dir: $siteDir"
  Write-Host "Remote:    ${Server}:${remotePublicHtml}"
  Write-Host ""

  $localHash = Get-SiteFingerprint $siteDir
  Write-Host "Local fingerprint:  $localHash"

  try {
    $remoteHash = (Invoke-Remote "cd $remotePublicHtml && find . -type f ! -name '*.bak' ! -name '*.bak_*' ! -name 'assets.zip' -exec sha256sum {} + 2>/dev/null | sort | sha256sum | cut -d' ' -f1").Trim()
    Write-Host "Remote fingerprint: $remoteHash"
  } catch {
    Write-Warning "Could not fetch remote fingerprint: $($_.Exception.Message)"
  }

  $localFileCount = (Get-ChildItem -Path $siteDir -Recurse -File | Measure-Object).Count
  Write-Host "Local file count:   $localFileCount"
  Write-Host ""
  if ($localHash -eq $remoteHash) {
    Write-Host "[OK] Local and remote are in sync." -ForegroundColor Green
  } else {
    Write-Host "[DIFF] Local and remote differ. Use -Pull or -Push to sync." -ForegroundColor Yellow
  }
  exit 0
}

# ═══════════════════════════════════════
# PULL — Server → Local
# ═══════════════════════════════════════
if ($Pull) {
  Write-Host "=== PULL speednetkhulna.com ==="
  Write-Host "From: ${Server}:${remotePublicHtml}"
  Write-Host "To:   $siteDir"
  Write-Host ""

  if ($DryRun) {
    Write-Host "[DRY RUN] Would download from $remotePublicHtml to $siteDir"
    exit 0
  }

  # Create tar on server
  Write-Host "[1/3] Creating archive on server..."
  Invoke-Remote "cd $remotePublicHtml && tar czf $remoteTmp/speednetkhulna_pull_$stamp.tar.gz --exclude='*.bak' --exclude='*.bak_*' --exclude='assets.zip' ."
  Write-Host "      Archive created."

  # Download
  Write-Host "[2/3] Downloading..."
  New-Item -ItemType Directory -Path $tmpDir -Force | Out-Null
  $bundlePath = Join-Path $tmpDir "speednetkhulna_pull_$stamp.tar.gz"
  & $pscp -batch -hostkey "$SshHostkey" -P $Port -pw $Password "${Server}:${remoteTmp}/speednetkhulna_pull_$stamp.tar.gz" $bundlePath
  if ($LASTEXITCODE -ne 0) { throw 'Failed to download bundle' }

  # Extract locally
  Write-Host "[3/3] Extracting to $siteDir..."
  if (Test-Path $siteDir) { Remove-Item -Path $siteDir -Recurse -Force }
  New-Item -ItemType Directory -Path $siteDir -Force | Out-Null
  tar -xzf $bundlePath -C $siteDir
  if ($LASTEXITCODE -ne 0) { throw 'Failed to extract bundle' }

  # Cleanup
  Remove-Item -Path $bundlePath -Force -ErrorAction SilentlyContinue
  Invoke-Remote "rm -f $remoteTmp/speednetkhulna_pull_$stamp.tar.gz"

  $fileCount = (Get-ChildItem -Path $siteDir -Recurse -File | Measure-Object).Count
  $size = (Get-ChildItem -Path $siteDir -Recurse -File | Measure-Object -Property Length -Sum).Sum
  $sizeMB = [math]::Round($size / 1MB, 2)
  Write-Host ""
  Write-Host "[DONE] Pulled $fileCount files ($sizeMB MB) to $siteDir" -ForegroundColor Green
  exit 0
}

# ═══════════════════════════════════════
# PUSH — Local → Server
# ═══════════════════════════════════════
if ($Push) {
  Write-Host "=== PUSH speednetkhulna.com ==="
  Write-Host "From: $siteDir"
  Write-Host "To:   ${Server}:${remotePublicHtml}"
  Write-Host ""

  if ($DryRun) {
    Write-Host "[DRY RUN] Would upload $siteDir to $remotePublicHtml"
    exit 0
  }

  # Backup on server first
  Write-Host "[1/4] Creating server backup..."
  Invoke-Remote "cd /home/officemgt && tar czf ${remoteTmp}/speednetkhulna_backup_$stamp.tar.gz --exclude='*.bak' --exclude='*.bak_*' --exclude='assets.zip' public_html/ 2>/dev/null || true"
  Write-Host "      Backup: /tmp/speednetkhulna_backup_$stamp.tar.gz"

  # Create local bundle
  Write-Host "[2/4] Creating local archive..."
  New-Item -ItemType Directory -Path $tmpDir -Force | Out-Null
  $bundlePath = Join-Path $tmpDir "speednetkhulna_push_$stamp.tar.gz"
  tar -czf $bundlePath -C $siteDir .
  if ($LASTEXITCODE -ne 0) { throw 'Failed to create bundle' }

  # Upload
  Write-Host "[3/4] Uploading..."
  & $pscp -batch -hostkey "$SshHostkey" -P $Port -pw $Password $bundlePath "${Server}:${remoteTmp}/speednetkhulna_push_$stamp.tar.gz"
  if ($LASTEXITCODE -ne 0) { throw 'Failed to upload bundle' }

  # Extract on server
  Write-Host "[4/4] Extracting on server..."
  Invoke-Remote @"
cd $remotePublicHtml && \
rm -f index.html desk_data.php proxy.php favicon.ico Speednet1.png Speednet2.png .htaccess_backup error_log && \
rm -rf assets .well-known && \
cd $remotePublicHtml && tar -xzf ${remoteTmp}/speednetkhulna_push_$stamp.tar.gz && \
rm -f ${remoteTmp}/speednetkhulna_push_$stamp.tar.gz && \
chmod 644 index.html desk_data.php proxy.php favicon.ico Speednet1.png Speednet2.png 2>/dev/null; \
find $remotePublicHtml/assets -type f -exec chmod 644 {} \; 2>/dev/null; \
find $remotePublicHtml/assets -type d -exec chmod 755 {} \; 2>/dev/null; \
echo 'Deploy complete'
"@

  # Cleanup local
  Remove-Item -Path $bundlePath -Force -ErrorAction SilentlyContinue

  $fileCount = (Get-ChildItem -Path $siteDir -Recurse -File | Measure-Object).Count
  $size = (Get-ChildItem -Path $siteDir -Recurse -File | Measure-Object -Property Length -Sum).Sum
  $sizeMB = [math]::Round($size / 1MB, 2)
  Write-Host ""
  Write-Host "[DONE] Pushed $fileCount files ($sizeMB MB) to server" -ForegroundColor Green
  Write-Host "       Backup saved: /tmp/speednetkhulna_backup_$stamp.tar.gz"
  exit 0
}
