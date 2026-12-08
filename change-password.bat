@echo off
rem Forgets the saved phone password and starts Lobby Remote, which asks for a new one.
rem After this, enter the new password on your phone too.
cd /d "%~dp0"
if exist "%APPDATA%\league-remote\serve.json" del "%APPDATA%\league-remote\serve.json"
call "%~dp0start.bat"
