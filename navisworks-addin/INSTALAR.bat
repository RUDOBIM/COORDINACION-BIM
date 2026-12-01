@echo off
chcp 65001 >nul
echo Instalando BIM Loading - Web to XML para Navisworks Manage 2025 / 2026 / 2027...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1"
