@echo off
rem Checks the move of a real Aether profile on a copy. Nothing here changes the real profile.
chcp 65001 >nul
title Aether: profile check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0check-profile.ps1" %*
set CODE=%ERRORLEVEL%
echo.
pause
exit /b %CODE%
