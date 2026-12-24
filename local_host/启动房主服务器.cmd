@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PORT=8788"
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
"%NODE%" --version >nul 2>nul
if errorlevel 1 (
  echo 请先安装 Node.js，或把 node.exe 放在本目录。
  pause
  exit /b 1
)
title Sky Rally LAN
"%NODE%" server.cjs --open
if errorlevel 1 pause
