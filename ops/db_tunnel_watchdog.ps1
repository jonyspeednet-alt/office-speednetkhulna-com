param(
  [string]$PlinkPath,
  [string]$LogPath,
  [int]$Port = 5433,
  [int]$CheckIntervalSeconds = 180
)

function Test-LocalPort($p) {
  $out = netstat -ano | Select-String -Pattern ":$p .*LISTENING"
  return [bool]$out
}

while ($true) {
  if (-not (Test-LocalPort $Port)) {
    try {
      & (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'start_db_tunnel.ps1') -PlinkPath $PlinkPath -LogPath $LogPath -LocalPort $Port | Out-Null
    } catch {
      Write-Warning $_.Exception.Message
    }
  }
  Start-Sleep -Seconds ([Math]::Max(10, $CheckIntervalSeconds))
}
