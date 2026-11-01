param(
  [string]$PlinkPath,
  [string]$LogPath,
  [int]$LocalPort = 5433,
  [int]$ReadyTimeoutSeconds = 30
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

function Test-LocalListener([int]$Port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $result = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    if (-not $result.AsyncWaitHandle.WaitOne(500)) { return $false }
    $client.EndConnect($result)
    return $true
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

function Resolve-Plink([string]$RequestedPath) {
  $commandPath = Get-Command plink.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
  $candidates = @(
    $RequestedPath,
    (Join-Path $root 'ops\plink.exe'),
    'C:\Program Files\PuTTY\plink.exe',
    'C:\Program Files (x86)\PuTTY\plink.exe',
    $commandPath
  ) | Where-Object { $_ } | Select-Object -Unique
  foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate -PathType Leaf) {
      return (Resolve-Path -LiteralPath $candidate).Path
    }
  }
  throw 'PuTTY plink.exe was not found. Install PuTTY or place plink.exe in ops\.'
}

if (Test-LocalListener $LocalPort) {
  Write-Host "[OK] Database tunnel already listening on 127.0.0.1:$LocalPort"
  exit 0
}

if (-not $LogPath) { $LogPath = Join-Path $root 'logs\db_tunnel.log' }
$logDirectory = Split-Path -Parent $LogPath
if ($logDirectory -and -not (Test-Path -LiteralPath $logDirectory)) {
  New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
}
$errorLog = "$LogPath.err"

$sshHost = $null
$sshPort = $null
$sshUser = $null
$sshPassword = $null
$sshHostKey = $null
$configFiles = @((Join-Path $root 'ops\deploy.env'), (Join-Path $root '.env'))
foreach ($configFile in $configFiles) {
  if (-not (Test-Path -LiteralPath $configFile)) { continue }
  foreach ($rawLine in Get-Content -LiteralPath $configFile) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith('#') -or $line -notmatch '^([A-Z_]+)=(.*)$') { continue }
    $key = $Matches[1]
    $value = $Matches[2].Trim()
    switch ($key) {
      'SSH_HOST' { if (-not $sshHost) { $sshHost = $value } }
      'SSH_SERVER' {
        if (-not $sshHost) {
          if ($value -match '^([^@]+)@(.+)$') { if (-not $sshUser) { $sshUser = $Matches[1] }; $sshHost = $Matches[2] }
          else { $sshHost = $value }
        }
      }
      'SSH_PORT' { if (-not $sshPort) { $sshPort = [int]$value } }
      'SSH_USER' { if (-not $sshUser) { $sshUser = $value } }
      'SSH_PASSWORD' { if (-not $sshPassword) { $sshPassword = $value } }
      'SSH_HOSTKEY' { if (-not $sshHostKey) { $sshHostKey = $value } }
    }
  }
}

if (-not $sshHost -and $env:SSH_HOST) { $sshHost = $env:SSH_HOST }
if (-not $sshPassword -and $env:SSH_PASSWORD) { $sshPassword = $env:SSH_PASSWORD }
if (-not $sshHostKey -and $env:SSH_HOSTKEY) { $sshHostKey = $env:SSH_HOSTKEY }
if (-not $sshHost) { throw 'SSH host is not configured in .env or ops\deploy.env.' }
if (-not $sshHostKey) { throw 'SSH_HOSTKEY is required; unpinned SSH connections are not allowed.' }
$sshPort = if ($sshPort) { $sshPort } else { 22 }
$sshUser = if ($sshUser) { $sshUser } else { 'officemgt' }
$sshHostKeySpec = if ($sshHostKey -match '(SHA256:[A-Za-z0-9+/=]+)') { $Matches[1] } else { $sshHostKey }

$sshKeyFile = if ($env:SSH_KEY_FILE) { $env:SSH_KEY_FILE } else { Join-Path $root 'secrets\ssh_key' }
$useSshKey = $env:USE_SSH_KEY -eq '1' -and (Test-Path -LiteralPath $sshKeyFile)
$sshExe = Get-Command ssh.exe -ErrorAction SilentlyContinue
$nodeExe = Get-Command node.exe -ErrorAction SilentlyContinue
$ssh2TunnelScript = Join-Path $root 'ops\db_tunnel_ssh2.cjs'
$process = $null

if ($nodeExe -and (Test-Path -LiteralPath $ssh2TunnelScript)) {
  $process = Start-Process -WindowStyle Hidden -PassThru -FilePath $nodeExe.Source -ArgumentList @($ssh2TunnelScript, $LocalPort) -RedirectStandardOutput $LogPath -RedirectStandardError $errorLog
} elseif ($useSshKey -and $sshExe) {
  $sshArgs = @('-N', '-L', "$LocalPort`:127.0.0.1:5432", '-p', $sshPort, '-i', $sshKeyFile, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ServerAliveInterval=60', "$sshUser@$sshHost")
  $process = Start-Process -WindowStyle Hidden -PassThru -FilePath $sshExe.Source -ArgumentList $sshArgs -RedirectStandardOutput $LogPath -RedirectStandardError $errorLog
} else {
  if (-not $sshPassword) { throw 'SSH password is not configured and key authentication is not enabled.' }
  $resolvedPlink = Resolve-Plink $PlinkPath
  $plinkArgs = @('-ssh', '-batch', '-P', $sshPort, '-l', $sshUser, '-pw', $sshPassword, '-hostkey', $sshHostKeySpec, '-N', '-L', "$LocalPort`:127.0.0.1:5432", $sshHost)
  $process = Start-Process -WindowStyle Hidden -PassThru -FilePath $resolvedPlink -ArgumentList $plinkArgs -RedirectStandardOutput $LogPath -RedirectStandardError $errorLog
}

$deadline = (Get-Date).AddSeconds([Math]::Max(3, $ReadyTimeoutSeconds))
do {
  Start-Sleep -Milliseconds 250
  if (Test-LocalListener $LocalPort) {
    Write-Host "[OK] Database tunnel ready on 127.0.0.1:$LocalPort (PID $($process.Id))"
    exit 0
  }
  if ($process.HasExited) { break }
} while ((Get-Date) -lt $deadline)

if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue }
$detail = if (Test-Path -LiteralPath $errorLog) { (Get-Content -LiteralPath $errorLog -Tail 8) -join ' ' } else { 'No SSH error output was produced.' }
throw "Database tunnel failed to start: $detail"
