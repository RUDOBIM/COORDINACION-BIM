@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "Remove-Item -Recurse -Force \"$env:ProgramData\Autodesk\ApplicationPlugins\BIMLoading.WebToXml.bundle\" -ErrorAction SilentlyContinue; Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show('Complemento Web to XML desinstalado.','BIM Loading') | Out-Null"
