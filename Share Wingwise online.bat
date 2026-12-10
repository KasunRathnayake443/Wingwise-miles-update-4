@echo off
setlocal
rem Runs Wingwise on this laptop and gives it a public https link your client can open.
rem Free, no account, no card: uses a Cloudflare "quick tunnel". The link works while this window is open.
cd /d "%~dp0"
title Wingwise - shared online

if not exist "keys.txt" (
  echo   Double-click "Start Wingwise" first to set up keys.txt.
  pause
  exit /b 1
)

set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 set "NODE_EXE=%~dp0runtime\node.exe"
if not exist "%NODE_EXE%" if not "%NODE_EXE%"=="node" (
  echo   Getting Node.js, about 30 MB, only once...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\get-node.ps1"
  if errorlevel 1 ( echo   Please install Node.js LTS from https://nodejs.org & pause & exit /b 1 )
)

set "CF_EXE=%~dp0runtime\cloudflared.exe"
if not exist "%CF_EXE%" (
  echo   Getting Cloudflare's tunnel tool from github.com/cloudflare, about 60 MB, only once...
  if not exist "%~dp0runtime" mkdir "%~dp0runtime"
  powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile '%CF_EXE%'"
  if not exist "%CF_EXE%" ( echo   The download didn't work. Check your internet and try again. & pause & exit /b 1 )
)

rem Visitors on the public link must never be treated as "this computer" (keys panel stays locked).
set "PUBLIC_SHARE=1"
set "PORT=3000"
start "Wingwise server" /min "%NODE_EXE%" server.js
timeout /t 3 /nobreak >nul

echo.
echo   ============================================================
echo    Look below for a line ending in  .trycloudflare.com
echo    That https link is your public Wingwise site. Send it to
echo    your client. It works while this window and the laptop
echo    stay on. Close this window to stop sharing.
echo   ============================================================
echo.
"%CF_EXE%" tunnel --no-autoupdate --url http://localhost:3000
taskkill /fi "WINDOWTITLE eq Wingwise server*" >nul 2>nul
