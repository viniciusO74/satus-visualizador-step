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
if (-not (Test-Path (Join-Path $pacote 'SATUS_Conversor_STEP.exe'))) {
  # erro comum: rodar o instalador de dentro do código-fonte (conversor\empacotamento\instalador), que não tem o programa compilado
  Write-Host ''
  Write-Host 'O programa compilado (pasta SATUS_Conversor_STEP) não está ao lado deste instalador.' -ForegroundColor Red
  Write-Host 'Use o PACOTE de instalação, não o código-fonte:' -ForegroundColor Yellow
  Write-Host '  1. GitHub > satus-visualizador-step > Releases > conversor-vX.Y.Z > SATUS_Conversor_STEP_vX.Y.Z.zip'
  Write-Host '     (ou Actions > Conversor > última execução > Artifacts).'
  Write-Host '  2. Extraia o zip inteiro numa pasta local (ex.: Downloads) e rode instalar.cmd de lá.'
  Write-Host ''
  throw 'Pacote incompleto: pasta SATUS_Conversor_STEP não encontrada.'
}

# fecha o conversor (e motores presos, ex.: janela de erro aberta) e espera os arquivos serem liberados
function Parar-Conversor {
  $p = Get-Process -Name 'SATUS_Conversor_STEP', 'satus_motor' -ErrorAction SilentlyContinue
  if ($p) {
    $p | Stop-Process -Force -ErrorAction SilentlyContinue
    $p | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
  }
}
# repete a ação por até 30 s: arquivo em uso por processo que está fechando ou pelo antivírus examinando a pasta
function Repetir([scriptblock]$acao, [string]$oque) {
  for ($i = 1; $i -le 15; $i++) {
    try { & $acao; return }
    catch {
      if ($i -eq 15) {
        throw "Não foi possível $oque ($($_.Exception.Message)). Feche o SATUS Conversor STEP (ícone perto do relógio > Sair, ou Gerenciador de Tarefas > SATUS_Conversor_STEP e satus_motor), feche janelas de erro abertas e confira se o antivírus bloqueou a pasta $destino. Depois rode o instalador de novo."
      }
      Start-Sleep -Seconds 2
      Parar-Conversor
    }
  }
}

try {
Write-Host "Instalando $nome em $destino"
Parar-Conversor
if (Test-Path $destino) { Repetir { Remove-Item $destino -Recurse -Force } 'remover a versão anterior' }
New-Item -ItemType Directory -Path $destino -Force | Out-Null
Repetir { Copy-Item (Join-Path $pacote '*') $destino -Recurse -Force } 'copiar os arquivos do programa'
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

} catch {
  Write-Host ''
  Write-Host "ERRO: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}

if ($SemIniciar) { Write-Host 'Instalado. O conversor inicia no próximo login.'; exit 0 }
Start-Process $exe
$ok = $false; $r = $null
for ($i = 0; $i -lt 40 -and -not $ok; $i++) {
  Start-Sleep -Seconds 1
  try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:47812/estado' -TimeoutSec 2; $ok = ($r.formato -eq 1) } catch { }
}
if ($ok) { Write-Host "OK: $nome $($r.versao) ativo nesta máquina (ícone perto do relógio)." -ForegroundColor Green }
else { Write-Host "ATENÇÃO: o conversor foi instalado, mas não respondeu. Veja o registro em $env:LOCALAPPDATA\SATUS\ConversorSTEP\conversor.log" -ForegroundColor Yellow; exit 1 }
