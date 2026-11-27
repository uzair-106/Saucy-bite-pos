@echo off
setlocal
title Saucy Bite POS - Release & Auto-Update Builder
cd /d "%~dp0"

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\publish-update.ps1"

echo.
pause
