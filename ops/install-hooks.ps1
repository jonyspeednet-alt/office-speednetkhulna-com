#!/usr/bin/env pwsh
# Install canonical pre-commit hook from .github/hooks/pre-commit
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$hookSrc = Join-Path $root '.github/hooks/pre-commit'
$hookDst = Join-Path $root '.git/hooks/pre-commit'

if (-not (Test-Path $hookSrc)) {
  Write-Error "Source hook not found: $hookSrc"
  exit 1
}

Copy-Item -Path $hookSrc -Destination $hookDst -Force
Write-Host "✅ Installed pre-commit hook to $hookDst"

# Check for deploy.env
$deployEnv = Join-Path $root 'ops/deploy.env'
if (-not (Test-Path $deployEnv)) {
  Write-Warning "⚠️  ops/deploy.env not found. Copy ops/deploy.env.example to ops/deploy.env and fill in secrets."
}

Write-Host "✅ Pre-commit hook installed. Secrets will now be blocked from commits."
