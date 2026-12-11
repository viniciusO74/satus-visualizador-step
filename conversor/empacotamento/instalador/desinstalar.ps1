# SATUS Conversor STEP: remove a instalação do usuário atual (programa e atalhos). Os registros (logs) ficam em %LOCALAPPDATA%\SATUS\ConversorSTEP.
$ErrorActionPreference = 'Continue'
$nome = 'SATUS Conversor STEP'
$p = Get-Process -Name 'SATUS_Conversor_STEP', 'satus_motor' -ErrorAction SilentlyContinue
if ($p) { $p | Stop-Process -Force -ErrorAction SilentlyContinue; $p | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue }
Remove-Item (Join-Path ([Environment]::GetFolderPath('Startup')) "$nome.lnk") -ErrorAction SilentlyContinue
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'SATUS'
Remove-Item (Join-Path $menu "$nome.lnk"), (Join-Path $menu 'SATUS Visualizador STEP.lnk') -ErrorAction SilentlyContinue
if ((Test-Path $menu) -and -not (Get-ChildItem $menu)) { Remove-Item $menu }
Remove-Item (Join-Path $env:LOCALAPPDATA 'Programs\SATUS\ConversorSTEP') -Recurse -Force -ErrorAction SilentlyContinue
Write-Host "$nome removido."
