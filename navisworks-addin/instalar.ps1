# BIM Loading · Web to XML — instalador para Navisworks Manage 2025 / 2026 / 2027
# Compila el complemento en esta PC contra las DLL de cada Navisworks instalado y lo registra
# como paquete de aplicación (ApplicationPlugins), que es lo que carga Navisworks 2025-2027.
param([switch]$Silencioso)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $here 'src\*.cs'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$bundle = Join-Path $env:ProgramData 'Autodesk\ApplicationPlugins\BIMLoading.WebToXml.bundle'
$series = @{ '2025' = 'Nw22'; '2026' = 'Nw23'; '2027' = 'Nw24' }
$log = New-Object System.Text.StringBuilder
$instLog = Join-Path $env:APPDATA 'BIMLoading\instalacion.log'
New-Item -ItemType Directory -Force (Split-Path $instLog) | Out-Null
Set-Content -Path $instLog -Value "BIM Loading · instalación $(Get-Date -Format 'yyyy-MM-dd HH:mm')" -Encoding UTF8

function Fin($msg, $icon) { if ($Silencioso) { Write-Output $msg; return }; [System.Windows.Forms.MessageBox]::Show($msg, 'BIM Loading · Web to XML', 'OK', $icon) | Out-Null }

if (-not (Test-Path $csc)) { Fin "No se encontró el compilador de .NET Framework 4.8 en esta PC:`n$csc" 'Error'; exit 1 }
if (-not $Silencioso -and (Get-Process Roamer -ErrorAction SilentlyContinue)) {
  $r = [System.Windows.Forms.MessageBox]::Show("Navisworks está abierto. Ciérralo para instalar el complemento.`n`n¿Ya lo cerraste?", 'BIM Loading · Web to XML', 'OKCancel', 'Warning')
  if ($r -ne 'OK' -or (Get-Process Roamer -ErrorAction SilentlyContinue)) { Fin 'Instalación cancelada: Navisworks sigue abierto.' 'Warning'; exit 1 }
}

# instalación limpia
if (Test-Path $bundle) { Remove-Item -Recurse -Force $bundle }
New-Item -ItemType Directory -Force $bundle | Out-Null
$components = ''
$ok = @()
foreach ($y in '2025', '2026', '2027') {
  $nw = "C:\Program Files\Autodesk\Navisworks Manage $y"
  if (-not (Test-Path "$nw\Autodesk.Navisworks.Clash.dll")) { [void]$log.AppendLine("Navisworks Manage $y`: no instalado"); continue }
  $out = Join-Path $bundle "Contents\$y"
  New-Item -ItemType Directory -Force $out | Out-Null
  $refs = @("/r:$nw\Autodesk.Navisworks.Api.dll", "/r:$nw\Autodesk.Navisworks.Clash.dll", "/r:$nw\Autodesk.Navisworks.ComApi.dll", "/r:$nw\Autodesk.Navisworks.Interop.ComApi.dll", '/r:System.Windows.Forms.dll', '/r:System.Xml.dll', '/r:System.Drawing.dll', '/r:System.Web.Extensions.dll', '/r:System.Security.dll')
  # 1) completo: enlace directo con la plataforma (Publicar ronda, Traer seguimiento, Subir estatus, Panel en vivo)
  $res = & $csc /nologo /codepage:65001 /target:library /optimize+ /platform:x64 /define:BL_LINK "/out:$out\BIMLoading.WebToXml.dll" $refs $src 2>&1
  if ($LASTEXITCODE -ne 0) {
    # 2) respaldo: sin el enlace directo (Plataforma, Exportar GLB y Web to XML siguen funcionando)
    Add-Content -Path $instLog -Value "Navisworks Manage $y - error al compilar el enlace directo:`r`n$($res -join "`r`n")`r`n" -Encoding UTF8
    $res = & $csc /nologo /codepage:65001 /target:library /optimize+ /platform:x64 "/out:$out\BIMLoading.WebToXml.dll" $refs $src 2>&1
    if ($LASTEXITCODE -ne 0) { [void]$log.AppendLine("Navisworks Manage $y`: ERROR al compilar`n$($res -join "`n")"); continue }
    [void]$log.AppendLine("Navisworks Manage $y`: instalado SIN el enlace directo (ver $instLog)")
  }
  # cinta «BIM Loading»: diseño de la pestaña (por idioma) e íconos
  Copy-Item (Join-Path $here 'res\*') $out -Recurse -Force
  $components += @"
  <Components>
    <RuntimeRequirements OS="Win64" Platform="NAVMAN" SeriesMin="$($series[$y])" SeriesMax="$($series[$y])" />
    <ComponentEntry AppName="BIMLoading.WebToXml" Version="2.0.0" AppType="ManagedPlugin" ModuleName="./Contents/$y/BIMLoading.WebToXml.dll" AppDescription="Web to XML" />
  </Components>

"@
  $ok += $y
  if (-not ($log.ToString() -match "Manage $y`: instalado SIN")) { [void]$log.AppendLine("Navisworks Manage $y`: instalado") }
  # versiones anteriores del complemento en la carpeta antigua de usuario
  Remove-Item -Recurse -Force "$env:APPDATA\Autodesk Navisworks Manage $y\Plugins\BIMLoading.WebToXml" -ErrorAction SilentlyContinue
}
if (-not $ok.Count) {
  Remove-Item -Recurse -Force $bundle -ErrorAction SilentlyContinue
  Fin ("No se instaló en ninguna versión.`n`n" + $log.ToString()) 'Error'; exit 1
}
$xml = @"
<?xml version="1.0" encoding="utf-8"?>
<ApplicationPackage SchemaVersion="1.0" AutodeskProduct="Navisworks" Name="BIM Loading Web to XML" Description="Actualiza el Clash Detective con el XML Web to XML de la plataforma de coordinacion BIM Loading" AppVersion="2.0.0" FriendlyVersion="2.0.0" ProductType="Application" SupportedLocales="Enu|Esp" Author="BIM Loading" ProductCode="{6E1B7A52-3C1D-4F7A-9B8E-2B1C0A8E5D11}" UpgradeCode="{9A4D2E61-7F3B-4C8A-A1D5-6E2F9B3C7A22}">
  <CompanyDetails Name="BIM Loading" Url="https://www.bimloading.com" Email="" Phone="" />
$components</ApplicationPackage>
"@
[IO.File]::WriteAllText((Join-Path $bundle 'PackageContents.xml'), $xml, (New-Object System.Text.UTF8Encoding($false)))
Fin ("Complemento BIM Loading instalado.`n`n" + $log.ToString() + "`nAbre Navisworks Manage, ve a la pestaña «BIM Loading»:`n· Plataforma: Plataforma, Vincular proyecto, Panel en vivo`n· Coordinación: Publicar ronda, Traer seguimiento, Subir estatus`n· M3D: Exportar GLB · Importar: Web to XML · Cuenta: Sesión") 'Information'
