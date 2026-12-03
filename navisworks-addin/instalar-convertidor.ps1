# BIM Loading · Convertidor NWC a GLB — instalador
# Compila el convertidor en esta PC contra la API de automatización de Navisworks Manage (2025 / 2026 / 2027),
# lo copia a %LOCALAPPDATA%\BIMLoading\NwcAGlb y crea accesos directos en el Escritorio y en el menú Inicio.
# Si falta el complemento «BIM Loading» (Exportar GLB), lo instala también.
param([switch]$Silencioso)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$titulo = 'BIM Loading · Convertidor NWC a GLB'
function Fin($msg, $icon) { if ($Silencioso) { Write-Output $msg; return }; [System.Windows.Forms.MessageBox]::Show($msg, $titulo, 'OK', $icon) | Out-Null }

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { Fin "No se encontró el compilador de .NET Framework 4.8 en esta PC:`n$csc" 'Error'; exit 1 }

# Navisworks más reciente instalado
$nw = $null; $year = $null
foreach ($y in '2027', '2026', '2025') {
  $d = "C:\Program Files\Autodesk\Navisworks Manage $y"
  if (Test-Path "$d\Autodesk.Navisworks.Automation.dll") { $nw = $d; $year = $y; break }
}
if (-not $nw) { Fin 'No se encontró Navisworks Manage 2025, 2026 o 2027. El convertidor necesita Navisworks instalado (no hace falta abrirlo).' 'Error'; exit 1 }

# el convertidor usa el exportador del complemento BIM Loading: si no está para esta versión, se instala
$bundle = Join-Path $env:ProgramData "Autodesk\ApplicationPlugins\BIMLoading.WebToXml.bundle\Contents\$year\BIMLoading.WebToXml.dll"
$addin = ''
if (-not (Test-Path $bundle)) {
  if (Get-Process Roamer -ErrorAction SilentlyContinue) {
    Fin "Para instalar también el complemento «BIM Loading» (Exportar GLB), cierra Navisworks y vuelve a ejecutar INSTALAR_CONVERTIDOR.bat." 'Warning'; exit 1
  }
  & (Join-Path $here 'instalar.ps1') -Silencioso | Out-Null
  $addin = "`nTambién se instaló el complemento «BIM Loading» para Navisworks (pestaña BIM Loading)."
}

$dest = Join-Path $env:LOCALAPPDATA 'BIMLoading\NwcAGlb'
New-Item -ItemType Directory -Force $dest | Out-Null
$exe = Join-Path $dest 'BIMLoading.NwcAGlb.exe'
Get-Process 'BIMLoading.NwcAGlb' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
$ico = Join-Path $here 'convertidor\NwcAGlb.ico'
$res = & $csc /nologo /codepage:65001 /target:winexe /optimize+ /platform:x64 "/out:$exe" "/win32icon:$ico" "/r:$nw\Autodesk.Navisworks.Automation.dll" /r:System.Windows.Forms.dll /r:System.Drawing.dll (Join-Path $here 'convertidor\NwcAGlb.cs') 2>&1
if ($LASTEXITCODE -ne 0) { Fin ("Error al compilar el convertidor:`n" + ($res -join "`n")) 'Error'; exit 1 }
[IO.File]::WriteAllText((Join-Path $dest 'navisworks.txt'), $nw)
Copy-Item $ico $dest -Force

# accesos directos
$sh = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'BIM Loading'))) {
  New-Item -ItemType Directory -Force $dir | Out-Null
  $lnk = $sh.CreateShortcut((Join-Path $dir 'NWC a GLB - BIM Loading.lnk'))
  $lnk.TargetPath = $exe; $lnk.WorkingDirectory = $dest; $lnk.IconLocation = "$exe,0"
  $lnk.Description = 'Convierte NWC a GLB ligeros para la plataforma de coordinación BIM Loading'
  $lnk.Save()
}
Fin ("Convertidor NWC a GLB instalado (Navisworks Manage $year).$addin`n`nÁbrelo con el acceso directo «NWC a GLB - BIM Loading» del Escritorio.") 'Information'
