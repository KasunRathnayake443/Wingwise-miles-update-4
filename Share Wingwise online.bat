@echo off
setlocal
rem Runs Wingwise on this laptop and gives it a public https link your client can open.
rem Free, no account, no card: uses a Cloudflare "quick tunnel". The link works while this window is open.
cd /d "%~dp0"
title Wingwise - shared online

set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 set "NODE_EXE=%~dp0runtime\node.exe"
if not "%NODE_EXE%"=="node" if not exist "%NODE_EXE%" (
  echo   Getting Node.js, about 30 MB, only once...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\get-node.ps1"
  if errorlevel 1 ( echo   Please install Node.js LTS from https://nodejs.org & pause & exit /b 1 )
)

"%NODE_EXE%" scripts\bring-keys.js
if not exist "keys.txt" (
  echo   Double-click "Start Wingwise" once first to set up keys.txt, then close it.
  pause
  exit /b 1
)

set "CF_EXE=%~dp0runtime\cloudflared.exe"
if not exist "%CF_EXE%" (
  echo   Getting Cloudflare's tunnel tool from github.com/cloudflare, about 60 MB, only once...
  if not exist "%~dp0runtime" mkdir "%~dp0runtime"
  powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile '%CF_EXE%'"
  if not exist "%CF_EXE%" ( echo   The download didn't work. Check your internet and try again. & pause & exit /b 1 )
)

set "PORT=3000"
set "HEALTH=powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:3000/api/health; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1""

rem Is Wingwise already running (e.g. from "Start Wingwise")? Then share that one.
%HEALTH% >nul 2>nul
if not errorlevel 1 (
  echo   Wingwise is already running on this laptop - sharing that copy.
  goto tunnel
)

rem Start Wingwise in the background. Visitors on the public link are never treated as "this computer".
set "PUBLIC_SHARE=1"
if not exist "%~dp0runtime" mkdir "%~dp0runtime"
echo   Starting Wingwise...
start "Wingwise server" /min cmd /c ""%NODE_EXE%" server.js > "%~dp0runtime\server.log" 2>&1"

rem Wait up to 40 seconds for it to answer before making the public link.
set /a TRIES=0
:wait
timeout /t 2 /nobreak >nul
%HEALTH% >nul 2>nul
if not errorlevel 1 goto tunnel
set /a TRIES+=1
if %TRIES% lss 20 goto wait
echo.
echo   Wingwise did not start, so no public link was made. Here is what it said:
echo   -----------------------------------------------------------
type "%~dp0runtime\server.log"
echo   -----------------------------------------------------------
echo   Send a photo of this window to whoever set up Wingwise.
pause
exit /b 1

:tunnel
echo.
echo   ============================================================
echo    Wingwise is running. Look below for a line ending in
echo    .trycloudflare.com  - that https link is your public site.
echo    It works while this window and the laptop stay on.
echo    Close this window to stop sharing.
echo   ============================================================
echo.
"%CF_EXE%" tunnel --no-autoupdate --url http://127.0.0.1:3000
taskkill /fi "WINDOWTITLE eq Wingwise server*" /t /f >nul 2>nul
