@echo off
cd /d "%~dp0"

echo Starting SSH Tunnel + API Server...
start /min "Server" cmd /c "cd /d server && node dev.js"

timeout /t 8 /nobreak >nul

echo Starting React Client...
start /min "Client" cmd /c "cd /d client && npm run dev"

timeout /t 3 /nobreak >nul

echo.
echo ========================================
echo  Local Development Running!
echo  Frontend: http://localhost:5173
echo  API:      http://localhost:5001
echo ========================================
echo.
pause
