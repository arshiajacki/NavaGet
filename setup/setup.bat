@echo off
chcp 65001 >nul
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup\setup.ps1"
if errorlevel 1 echo Setup failed.
pause
