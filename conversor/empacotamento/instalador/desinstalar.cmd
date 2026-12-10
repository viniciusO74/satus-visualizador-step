@echo off
rem Remove o SATUS Conversor STEP do usuario atual.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0desinstalar.ps1"
pause
