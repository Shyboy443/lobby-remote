@echo off
rem Lobby Remote: starts the relay (serves the phone app) and links this PC's League client to it.
rem Double-click to run. Close this window to stop.
setlocal
cd /d "%~dp0"
title Lobby Remote

rem Use the Node.js that ships in the release zip, or one that is installed.
set "NODE=node"
set "NPM=npm"
if exist "%~dp0node\node.exe" (
  set "NODE=%~dp0node\node.exe"
  set "NPM=%~dp0node\npm.cmd"
)
"%NODE%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 or newer is needed. Download the release zip ^(it has Node inside^),
  echo or install Node.js 24 from https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules\ws" (
  echo Installing the one library this needs...
  call "%NPM%" install --omit=dev --no-audit --no-fund
  if errorlevel 1 ( pause & exit /b 1 )
)

if not exist "mobile\dist\index.html" (
  echo The phone app is not built. Download the release zip from GitHub ^(Releases^),
  echo or build it: cd mobile, npm install, npm run build:web
  pause
  exit /b 1
)

rem Password: asked the first time, remembered after that.
set "PASSARG="
set "SAVED="
if exist "%APPDATA%\league-remote\serve.json" findstr /c:"\"password\"" "%APPDATA%\league-remote\serve.json" >nul && set "SAVED=1"
:ask
set "PW="
if defined SAVED (
  set /p "PW=Password for your phone (Enter = keep the saved one): "
) else (
  set /p "PW=Choose a password for your phone (6-32 letters/digits): "
)
if not defined PW (
  if not defined SAVED goto ask
) else (
  set "PASSARG=--password %PW%"
)

echo Starting the relay in a second window...
start "Lobby Remote relay" /min "%NODE%" relay\src\server.ts
timeout /t 2 /nobreak >nul

echo Start League and log in. Keep this window open while you use the phone app.
"%NODE%" connector\src\cli.ts serve --relay ws://localhost:8787/ws %PASSARG%
pause
