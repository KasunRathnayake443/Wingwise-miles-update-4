@echo off
setlocal
rem Wingwise launcher for Windows: reads keys.txt, starts Wingwise, opens your browser.
cd /d "%~dp0"
title Wingwise

set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 set "NODE_EXE=%~dp0runtime\node.exe"
if not exist "%NODE_EXE%" if not "%NODE_EXE%"=="node" (
  echo.
  echo   Node.js is not installed. Downloading a private copy for Wingwise
  echo   from nodejs.org, about 30 MB. This happens only once...
  echo.
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\get-node.ps1"
  if errorlevel 1 (
    echo.
    echo   The download didn't work. Please install Node.js LTS from
    echo   https://nodejs.org and double-click "Start Wingwise" again.
    start "" https://nodejs.org
    pause
    exit /b 1
  )
)

rem A new version picks up the keys from your earlier Wingwise folder by itself.
"%NODE_EXE%" scripts\bring-keys.js

if not exist "keys.txt" (
  copy /y "keys.example.txt" "keys.txt" >nul
  echo.
  echo   I created keys.txt for you and opened it in Notepad.
  echo   Paste your API keys after each = sign, save, close Notepad,
  echo   then double-click "Start Wingwise" again.
  echo.
  start "" notepad "keys.txt"
  pause
  exit /b 0
)

rem Wingwise opens your browser itself once it is ready.
set "OPEN_BROWSER=1"
"%NODE_EXE%" server.js
echo.
echo   Wingwise stopped.
pause
