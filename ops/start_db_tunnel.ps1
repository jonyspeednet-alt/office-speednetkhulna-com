param(
  [string]$PlinkPath,
  [string]$LogPath
)

if (-not $PlinkPath -or -not (Test-Path $PlinkPath)) {
  throw "Plink not found: $PlinkPath"
}

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

# ── Load SSH credentials: .env first, then deploy.env as fallback ──
$sshHost = $null
$sshPort = '${SSH_PORT}'
$sshUser = 'officemgt'
$sshPassword = $null

$envPath = Join-Path $root '.env'
$deployConfigPath = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'deploy.env'

foreach ($cfgFile in @($envPath, $deployConfigPath)) {
  if (Test-Path $cfgFile) {
    Get-Content $cfgFile | ForEach-Object {
      $line = $_.Trim()
      if ($line.StartsWith('#') -or [string]::IsNullOrWhiteSpace($line)) { return }
      if ($line -match '^([A-Z_]+)=(.*)$') {
        $key = $Matches[1]
        $val = $Matches[2]
        switch ($key) {
          'SSH_HOST'     { if (-not $sshHost) { $sshHost = $val } }
          'SSH_SERVER'   { if (-not $sshHost) { if ($val -match '^([^@]+)@(.+)$') { if ($sshUser -eq 'officemgt') { $sshUser = $Matches[1] }; $sshHost = $Matches[2] } else { $sshHost = $val } } }
          'SSH_PORT'     { if ($sshPort -eq '${SSH_PORT}') { $sshPort = $val } }
          'SSH_USER'     { if ($sshUser -eq 'officemgt') { $sshUser = $val } }
          'SSH_PASSWORD' { if (-not $sshPassword) { $sshPassword = $val } }
        }
      }
    }
    Write-Host "[Config] Loaded credentials from $cfgFile"
  }
}

# Env var fallbacks
if (-not $sshHost -and $env:SSH_HOST) { $sshHost = $env:SSH_HOST }
if (-not $sshPassword -and $env:SSH_PASSWORD) { $sshPassword = $env:SSH_PASSWORD }
if (-not $sshHost) { throw "No SSH host configured. Set SSH_HOST or SSH_SERVER in .env / ops/deploy.env or `$env:SSH_HOST environment variable." }

$sshKeyFile = $env:SSH_KEY_FILE
if (-not $sshKeyFile) { $sshKeyFile = Join-Path $root 'secrets\ssh_key' }
$useSshKey = $env:USE_SSH_KEY -eq '1' -and (Test-Path $sshKeyFile)
$sshExe = Get-Command -Name 'ssh.exe' -ErrorAction SilentlyContinue

$args = @(
  '-ssh',
  '-batch',
  '-P',
  $sshPort,
  '-l',
  $sshUser,
  '-pw',
  $(if ($sshPassword) { $sshPassword } else { '[REDACTED]' }),
  '-hostkey', 'SHA256:/s0WMjqRbngnyZoelbD+m66omOJGuGxiQYZLV9LJXpU',
  '-N',
  '-L',
  '5433:127.0.0.1:5432',
  $sshHost
)

$errLog = $LogPath + '.err'
if ($useSshKey -and $sshExe) {
  $sshArgs = @(
    '-N',
    '-L', '5433:127.0.0.1:5432',
    '-p', $sshPort,
    '-i', $sshKeyFile,
    '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ServerAliveInterval=60',
    "$sshUser@$sshHost"
  )
  Start-Process -WindowStyle Hidden -FilePath $sshExe.Source -ArgumentList $sshArgs -RedirectStandardOutput $LogPath -RedirectStandardError $errLog
}
else {
  Start-Process -WindowStyle Hidden -FilePath $PlinkPath -ArgumentList $args -RedirectStandardOutput $LogPath -RedirectStandardError $errLog
}
