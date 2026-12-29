@echo off
rem Puts the saved copy of the Aether profile back. The current profile is renamed, not deleted.
chcp 65001 >nul
title Aether: profile restore
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0check-profile.ps1" -Restore %*
set CODE=%ERRORLEVEL%
echo.
pause
exit /b %CODE%
