@echo off
chcp 65001 >nul
title SkyRally LAN Host v2.0
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found! Install from https://nodejs.org
  pause
  exit /b 1
)
node server.cjs --stop >nul 2>nul
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8787 " ^| findstr "LISTENING"') do taskkill /F /PID %%a >nul 2>nul
timeout /t 1 /nobreak >nul
echo [SkyRally] Starting latest LAN host server v2.0...
node server.cjs --open
pause
