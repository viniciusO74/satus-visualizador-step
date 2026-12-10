@echo off
rem Instala o SATUS Conversor STEP para o usuario atual (sem administrador).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1"
pause
