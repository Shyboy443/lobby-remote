@echo off
rem Lobby Remote: starts the helper that serves the phone app, and links this PC's League client to it.
rem Double-click to run. Close this window to stop. (Port 8787 taken? set LR_PORT to another port first.)
setlocal
cd /d "%~dp0"
title Lobby Remote
set "LRDATA=%APPDATA%\league-remote"

echo.
echo   ================  LOBBY REMOTE  ================
echo     Control League on this PC from your phone.
echo   ================================================
echo.

rem Use the Node.js that ships in the release zip, or one that is installed.
set "NODE=node"
set "NPM=npm"
if exist "%~dp0node\node.exe" (
  set "NODE=%~dp0node\node.exe"
  set "NPM=%~dp0node\npm.cmd"
)
"%NODE%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Something is missing. Download LobbyRemote-windows.zip again, unzip it,
  echo and double-click start.bat inside the unzipped folder.
  pause
  exit /b 1
)

if not exist "node_modules\ws" (
  echo Installing the one library this needs...
  call "%NPM%" install --omit=dev --no-audit --no-fund
  if errorlevel 1 ( pause & exit /b 1 )
)

if not exist "mobile\dist\index.html" (
  echo The phone app is missing. Download LobbyRemote-windows.zip again and unzip it
  echo ^(developers: cd mobile, npm install, npm run build:web^).
  pause
  exit /b 1
)

rem A desktop shortcut, made once (made again only if this folder moves).
rem (no ( ) blocks around the folder path: a folder like "LobbyRemote (1)" would break them)
set "MADE="
if exist "%LRDATA%\shortcut.txt" set /p MADE=<"%LRDATA%\shortcut.txt"
if /i "%MADE%"=="%~dp0" goto shortcut_done
set "LR_DIR=%~dp0"
powershell -NoProfile -Command "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'Lobby Remote.lnk')); $s.TargetPath=(Join-Path $env:LR_DIR 'start.bat'); $s.WorkingDirectory=$env:LR_DIR; $s.IconLocation=(Join-Path $env:LR_DIR 'lobby-remote.ico'); $s.Description='Control League from your phone'; $s.Save(); $m=Join-Path $env:APPDATA 'league-remote'; New-Item -ItemType Directory -Force $m | Out-Null; Set-Content -NoNewline -Path (Join-Path $m 'shortcut.txt') -Value $env:LR_DIR" >nul 2>&1
if errorlevel 1 goto shortcut_done
echo Added a "Lobby Remote" shortcut to your desktop. Next time, just double-click that.
echo.
:shortcut_done

rem Password: chosen once, remembered after that (change-password.bat picks a new one).
set "PASSARG="
if exist "%LRDATA%\serve.json" findstr /c:"\"password\"" "%LRDATA%\serve.json" >nul && goto run
echo First time setup: choose a password for your phone.
echo It stops other people on your Wi-Fi from controlling your League.
echo Use 6 to 32 letters and numbers, no spaces ^(for example: pizza123^).
:ask
set "PW="
set /p "PW=Password: "
if not defined PW goto ask
"%NODE%" -e "process.exit(/^[A-Za-z0-9]{6,32}$/.test(process.argv[1]) ? 0 : 1)" "%PW%" >nul 2>&1
if errorlevel 1 (
  echo That password won't work. Use 6 to 32 letters and numbers only, no spaces.
  goto ask
)
set "PASSARG=--password %PW%"
echo.

:run
rem The helper runs inside this window (closing the window stops it too); its log goes to a file.
set "LOG_FILE=%LRDATA%\helper.log"
if not defined LR_PORT set "LR_PORT=8787"
set "RELAY_PORT=%LR_PORT%"
start "" /b "%NODE%" relay\src\server.ts
ping -n 3 127.0.0.1 >nul
echo If Windows Firewall asks about Node.js: tick "Private networks" and click "Allow".
echo.
"%NODE%" connector\src\cli.ts serve --relay ws://localhost:%LR_PORT%/ws --open-setup %PASSARG%
pause
