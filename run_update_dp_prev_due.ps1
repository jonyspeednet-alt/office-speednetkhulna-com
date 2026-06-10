$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$deployScript = Join-Path $root 'ops/deploy_all_full.ps1'
$content = Get-Content -Raw $deployScript
function Get-DefaultParam([string]$name) {
  $pattern = "\[string\]\`$$name\s*=\s*'([^']+)'"
  $m = [regex]::Match($content, $pattern)
  if (-not $m.Success) { throw "Unable to read parameter: $name" }
  return $m.Groups[1].Value
}
function Get-DefaultIntParam([string]$name) {
  $pattern = "\[int\]\`$$name\s*=\s*([0-9]+)"
  $m = [regex]::Match($content, $pattern)
  if (-not $m.Success) { throw "Unable to read parameter: $name" }
  return [int]$m.Groups[1].Value
}
$Server = Get-DefaultParam 'Server'
$Port = Get-DefaultIntParam 'Port'
$Password = Get-DefaultParam 'Password'
$RemoteRoot = Get-DefaultParam 'RemoteRoot'
$plink = 'C:\Program Files\PuTTY\plink.exe'
$pscp  = 'C:\Program Files\PuTTY\pscp.exe'
$localRunner = Join-Path $root 'run_update_dp_prev_due.js'
& $pscp -batch -P $Port -pw $Password -hostkey "SHA256:/sbt3HuY0mLj/N5SX1x/BGX2j8xvTiZuiwHOkZXUZc0" $localRunner "${Server}:/tmp/run_update_dp_prev_due.js" | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Upload failed' }
$ErrorActionPreference = 'Continue'
$output = & $plink -batch -ssh -P $Port -pw $Password -hostkey "SHA256:/sbt3HuY0mLj/N5SX1x/BGX2j8xvTiZuiwHOkZXUZc0" $Server "cp /tmp/run_update_dp_prev_due.js $RemoteRoot/server/ && cd $RemoteRoot/server && APP_ENV=production node run_update_dp_prev_due.js && rm -f run_update_dp_prev_due.js /tmp/run_update_dp_prev_due.js" 2>&1
$ErrorActionPreference = 'Stop'
Write-Host ($output | Out-String)
