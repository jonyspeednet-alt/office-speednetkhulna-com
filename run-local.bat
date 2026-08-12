@echo off
cd /d "%~dp0"
title Speed Net - Local Development

echo.
echo  ==========================================
echo   Speed Net - Local Dev Startup
echo  ==========================================
echo.

:: ── Load credentials from .env ──────────────────────────
set "SSH_HOST="
set "SSH_PASSWORD="
set "SSH_PORT=${SSH_PORT}"
set "SSH_USER=speeuvmq"

:: Try .env first, then ops\deploy.env as fallback
if exist ".env" (
    for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
        if "%%A"=="SSH_HOST" if not defined SSH_HOST set "SSH_HOST=%%B"
        if "%%A"=="SSH_PASSWORD" if not defined SSH_PASSWORD set "SSH_PASSWORD=%%B"
        if "%%A"=="SSH_PORT" if "%%B" NEQ "" set "SSH_PORT=%%B"
        if "%%A"=="SSH_USER" if "%%B" NEQ "" set "SSH_USER=%%B"
    )
)
if exist "ops\deploy.env" (
    for /f "usebackq tokens=1,* delims==" %%A in ("ops\deploy.env") do (
        if "%%A"=="SSH_HOST" if not defined SSH_HOST set "SSH_HOST=%%B"
        if "%%A"=="SSH_PASSWORD" if not defined SSH_PASSWORD set "SSH_PASSWORD=%%B"
        if "%%A"=="SSH_PORT" if "%%B" NEQ "" set "SSH_PORT=%%B"
        if "%%A"=="SSH_USER" if "%%B" NEQ "" set "SSH_USER=%%B"
    )
)

if not defined SSH_HOST (
    echo  [ERROR] SSH_HOST not found in .env or ops\deploy.env
    echo  Create a .env file with: SSH_HOST=${PROD_IP}
    echo                           SSH_PASSWORD=your_password
    pause
    exit /b 1
)
if not defined SSH_PASSWORD (
    echo  [ERROR] SSH_PASSWORD not found in .env or ops\deploy.env
    echo  Create a .env file with: SSH_HOST=${PROD_IP}
    echo                           SSH_PASSWORD=your_password
    pause
    exit /b 1
)

:: ── 1. DB Tunnel (plink) ──────────────────────────────
netstat -ano | findstr ":5433 .*LISTENING" >nul 2>&1
if errorlevel 1 (
    echo  [1/4] Starting DB tunnel via plink...
    if exist "ops\plink.exe" (
        start /min "DB-Tunnel" "ops\plink.exe" -ssh -batch -P %SSH_PORT% -l %SSH_USER% -pw "%SSH_PASSWORD%" -hostkey "SHA256:/sbt3HuY0mLj/N5SX1x/BGX2j8xvTiZuiwHOkZXUZc0" -N -L 5433:127.0.0.1:5432 %SSH_HOST%
    ) else (
        echo  [SKIP] plink.exe not found at ops\plink.exe
    )
    echo  Waiting for tunnel...
    set /a _tries=0
    :wait_tunnel
    timeout /t 1 /nobreak >nul
    netstat -ano | findstr ":5433 .*LISTENING" >nul 2>&1
    if not errorlevel 1 goto tunnel_ok
    set /a _tries+=1
    if %_tries% lss 10 goto wait_tunnel
    echo  [WARN] Tunnel not confirmed after 10s, continuing anyway...
    goto tunnel_done
    :tunnel_ok
    echo  [OK] DB tunnel ready on :5433
    :tunnel_done
) else (
    echo  [1/4] DB tunnel already running on :5433
)

:: ── 2. Backend (port 5000) ────────────────────────────
netstat -ano | findstr ":5000 .*LISTENING" >nul 2>&1
if errorlevel 1 (
    echo  [2/4] Starting API server (node index.js)...
    start /min "Backend" cmd /c "cd /d server && node index.js"
    echo  Waiting for server...
    set /a _tries=0
    :wait_backend
    timeout /t 1 /nobreak >nul
    netstat -ano | findstr ":5000 .*LISTENING" >nul 2>&1
    if not errorlevel 1 goto backend_ok
    set /a _tries+=1
    if %_tries% lss 10 goto wait_backend
    echo  [WARN] Backend not confirmed after 10s
    goto backend_done
    :backend_ok
    echo  [OK] Backend running on :5000
    :backend_done
) else (
    echo  [2/4] Backend already running on :5000
)

:: ── 3. Frontend (port 5173) ───────────────────────────
netstat -ano | findstr ":5173 .*LISTENING" >nul 2>&1
if errorlevel 1 (
    echo  [3/4] Starting React client...
    start /min "Frontend" cmd /c "cd /d client && npx vite --host"
    echo  Waiting for Vite...
    set /a _tries=0
    :wait_frontend
    timeout /t 1 /nobreak >nul
    netstat -ano | findstr ":5173 .*LISTENING" >nul 2>&1
    if not errorlevel 1 goto frontend_ok
    set /a _tries+=1
    if %_tries% lss 10 goto wait_frontend
    echo  [WARN] Frontend not confirmed after 10s
    goto frontend_done
    :frontend_ok
    echo  [OK] Frontend running on :5173
    :frontend_done
) else (
    echo  [3/4] Frontend already running on :5173
)

:: ── 4. Summary ────────────────────────────────────────
echo.
echo  [4/4] Service status:
echo  ------------------------------------------
netstat -ano | findstr ":5433 .*LISTENING" >nul 2>&1 && echo   [OK] DB Tunnel    :5433 || echo   [--] DB Tunnel    :5433 (not running)
netstat -ano | findstr ":5000 .*LISTENING" >nul 2>&1 && echo   [OK] Backend     :5000 || echo   [--] Backend     :5000 (not running)
netstat -ano | findstr ":5173 .*LISTENING" >nul 2>&1 && echo   [OK] Frontend    :5173 || echo   [--] Frontend    :5173 (not running)
echo  ------------------------------------------
echo.
echo   URL: http://localhost:5173
echo.
echo  ==========================================
echo.

start http://localhost:5173
