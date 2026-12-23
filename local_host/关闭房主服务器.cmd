@echo off
chcp 65001 >nul
cd /d "%~dp0"
node server.cjs --stop
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8787 " ^| findstr "LISTENING"') do taskkill /F /PID %%a >nul 2>nul
echo [SkyRally] LAN host server stopped.
pause
