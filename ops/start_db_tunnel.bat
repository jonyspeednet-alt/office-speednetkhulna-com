@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start_db_tunnel.ps1" %*
exit /b %ERRORLEVEL%
