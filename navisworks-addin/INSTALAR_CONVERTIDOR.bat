@echo off
chcp 65001 >nul
echo Instalando BIM Loading - Convertidor NWC a GLB...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar-convertidor.ps1"
