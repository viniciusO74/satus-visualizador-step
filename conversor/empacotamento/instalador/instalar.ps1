# SATUS Conversor STEP: instalação para o usuário atual, sem administrador.
# Uso: clique duas vezes em instalar.cmd, ou: powershell -NoProfile -ExecutionPolicy Bypass -File instalar.ps1 [-SemIniciar]
# Instala em %LOCALAPPDATA%\Programs\SATUS\ConversorSTEP, cria atalhos no Menu Iniciar, inicia com o Windows e abre o conversor.
param([switch]$SemIniciar)
$ErrorActionPreference = 'Stop'
$nome = 'SATUS Conversor STEP'
$origem = Split-Path -Parent $MyInvocation.MyCommand.Path
$destino = Join-Path $env:LOCALAPPDATA 'Programs\SATUS\ConversorSTEP'
$exe = Join-Path $destino 'SATUS_Conversor_STEP.exe'
$pacote = Join-Path $origem 'SATUS_Conversor_STEP'
if (-not (Test-Path (Join-Path $pacote 'SATUS_Conversor_STEP.exe'))) { throw "Pasta SATUS_Conversor_STEP não encontrada ao lado deste script. Extraia o zip inteiro antes de instalar." }

Write-Host "Instalando $nome em $destino"
Get-Process -Name 'SATUS_Conversor_STEP', 'satus_motor' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 800
if (Test-Path $destino) { Remove-Item $destino -Recurse -Force }
New-Item -ItemType Directory -Path $destino -Force | Out-Null
Copy-Item (Join-Path $pacote '*') $destino -Recurse -Force
$html = Join-Path $origem 'SATUS_Visualizador_STEP.html'
if (Test-Path $html) { Copy-Item $html $destino -Force }
Get-ChildItem $destino -Recurse -File | Unblock-File   # tira a marca de "baixado da internet"

$sh = New-Object -ComObject WScript.Shell
function Novo-Atalho($caminho, $alvo, $descricao) {
  $l = $sh.CreateShortcut($caminho); $l.TargetPath = $alvo; $l.WorkingDirectory = Split-Path $alvo
  $l.Description = $descricao; $l.IconLocation = "$exe,0"; $l.Save()
}
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'SATUS'
New-Item -ItemType Directory -Path $menu -Force | Out-Null
Novo-Atalho (Join-Path ([Environment]::GetFolderPath('Startup')) "$nome.lnk") $exe 'Inicia o SATUS Conversor STEP com o Windows'
Novo-Atalho (Join-Path $menu "$nome.lnk") $exe $nome
$htmlInst = Join-Path $destino 'SATUS_Visualizador_STEP.html'
if (Test-Path $htmlInst) { Novo-Atalho (Join-Path $menu 'SATUS Visualizador STEP.lnk') $htmlInst 'SATUS Visualizador STEP' }

if ($SemIniciar) { Write-Host 'Instalado. O conversor inicia no próximo login.'; exit 0 }
Start-Process $exe
$ok = $false; $r = $null
for ($i = 0; $i -lt 40 -and -not $ok; $i++) {
  Start-Sleep -Seconds 1
  try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:47812/estado' -TimeoutSec 2; $ok = ($r.formato -eq 1) } catch { }
}
if ($ok) { Write-Host "OK: $nome $($r.versao) ativo nesta máquina (ícone perto do relógio)." -ForegroundColor Green }
else { Write-Host "ATENÇÃO: o conversor foi instalado, mas não respondeu. Veja o registro em $env:LOCALAPPDATA\SATUS\ConversorSTEP\conversor.log" -ForegroundColor Yellow; exit 1 }
