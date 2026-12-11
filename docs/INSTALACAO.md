# Instalação do SATUS Conversor STEP

Guia para instalar e dar suporte nas máquinas da SATUS (10 a 20 estações Windows 10/11, 64 bits).

## Onde pegar o pacote

O GitHub Actions gera o pacote a cada alteração enviada à `main`:

1. No GitHub, abra o repositório > **Actions** > fluxo **Conversor**.
2. Abra a execução mais recente com marca verde.
3. Em **Artifacts**, baixe `SATUS_Conversor_STEP_vX.Y.Z`. É um zip que contém outro zip; extraia o de dentro.

Versões oficiais também ficam em **Releases** (tag `conversor-vX.Y.Z`).

O pacote contém:

```
SATUS_Conversor_STEP_vX.Y.Z/
  SATUS_Conversor_STEP/          programa: SATUS_Conversor_STEP.exe (serviço), satus_motor.exe (conversão) e DLLs do OpenCASCADE
  SATUS_Visualizador_STEP.html   visualizador da mesma versão
  instalar.cmd / instalar.ps1
  desinstalar.cmd / desinstalar.ps1
  LEIA-ME.txt
```

## Instalar em uma máquina

O conversor é instalado **por usuário**, sem administrador:

1. Copie o pacote para uma pasta local, por exemplo `C:\Temp`. Não rode de dentro do zip nem direto da unidade `L:`.
2. Clique duas vezes em `instalar.cmd`.
3. Confirme a mensagem verde "OK: SATUS Conversor STEP x.y.z ativo" e o ícone SATUS perto do relógio.

O que o instalador faz:

| Item | Onde |
|---|---|
| Programa | `%LOCALAPPDATA%\Programs\SATUS\ConversorSTEP` |
| Início com o Windows | atalho em `shell:startup` |
| Atalhos | Menu Iniciar > SATUS > "SATUS Conversor STEP" e "SATUS Visualizador STEP" |
| Registro (log) | `%LOCALAPPDATA%\SATUS\ConversorSTEP\conversor.log` (até 4 arquivos de 2 MB) |

Instalação sem interação, por exemplo em script de logon:

```
powershell -NoProfile -ExecutionPolicy Bypass -File \\caminho\pacote\instalar.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File \\caminho\pacote\instalar.ps1 -SemIniciar
```

Com `-SemIniciar`, o conversor só inicia no próximo login.

Para atualizar, rode o `instalar.cmd` da versão nova: ele fecha o conversor, substitui os arquivos e inicia de novo. Para remover, use `desinstalar.cmd`.

## Verificar

- **No navegador:** abra `http://127.0.0.1:47812/estado`. A resposta deve ser `{"nome": "SATUS Conversor STEP", "versao": "...", "formato": 1, ...}`.
- **No visualizador:** abaixo de "Precisão da malha" deve aparecer "Conversor local ativo" com ponto verde. Depois de abrir um arquivo, a barra inferior termina com "conversor local, medidas exatas".

## Problemas conhecidos e solução

| Sintoma | Causa provável | Solução |
|---|---|---|
| "Uma política de Controle de Aplicativo bloqueou este arquivo" ao iniciar | Controle Inteligente de Aplicativos (Smart App Control) do Windows 11 ativo, ou política App Control da TI: só deixam rodar programas assinados. Os executáveis ainda não têm assinatura digital. | Solução definitiva: assinar os executáveis (certificado de assinatura de código; ver DECISOES.md). Provisório, usado em 11/12/2026 na primeira máquina: Segurança do Windows > Controle de aplicativos e navegador > Controle Inteligente de Aplicativos > Desativado. Atenção: em várias versões do Windows 11 ele só volta a ser ativado reinstalando o Windows; não usar como padrão nas estações. Política da TI: incluir regra liberando os executáveis. |
| Antivírus ou SmartScreen bloqueia `SATUS_Conversor_STEP.exe` ou `satus_motor.exe` | Executáveis sem assinatura digital | Liberar a pasta `%LOCALAPPDATA%\Programs\SATUS\ConversorSTEP` no antivírus. Solução definitiva: assinar o executável (certificado de assinatura de código). |
| Edge ou Chrome pede permissão para "acessar dispositivos da rede local" | Proteção do navegador para páginas que falam com `127.0.0.1` | Clicar em **Permitir**. Para todas as máquinas: política `LocalNetworkAccessAllowedForUrls` com `file://*` (Edge e Chrome, por GPO ou Intune). |
| Visualizador mostra "Conversor local não encontrado" | Conversor fechado ou não iniciado | Menu Iniciar > SATUS > SATUS Conversor STEP. Se não abrir, ver o log. |
| Log: "Porta 47812 ocupada" | Outra cópia aberta ou outro programa na porta | Fechar pelo ícone (Sair) e abrir de novo; ver `netstat -ano \| findstr 47812`. |
| Arquivo abre, mas "leitura no navegador" | Conversor ocupado com outro arquivo, ou erro na conversão | Ver o aviso na tela e o log. O visualizador volta sozinho para a leitura no navegador. |
| Conversão manual, para diagnóstico | | No prompt: `"%LOCALAPPDATA%\Programs\SATUS\ConversorSTEP\satus_motor.exe" arquivo.step` (mostra as etapas e os tempos). |

## Requisitos

- Windows 10 ou 11, 64 bits.
- Cerca de 60 MB livres em disco, mais espaço temporário em `%LOCALAPPDATA%\SATUS\ConversorSTEP\tmp` do tamanho do STEP aberto.
- Memória parado: cerca de 13 MB (medido no Windows; 5 MB no Linux). Durante a conversão o `satus_motor.exe` usa memória proporcional ao arquivo (no teste, 0,8 GB para 41 MB) e a libera ao terminar. 8 GB atendem arquivos de até cerca de 100 MB; acima disso, 16 GB.
- Edge ou Chrome atualizado.

## Segurança

- O serviço escuta só em `127.0.0.1:47812`: outras máquinas da rede não o alcançam.
- Ele aceita pedidos só do visualizador aberto do disco (origem `null`) e de páginas locais. Outras origens são recusadas (código 403). Para liberar o Atlas no futuro, use a variável de ambiente `SATUS_ORIGENS=https://atlas.satusequipamentos.com.br`.
- O STEP recebido e a malha gerada ficam em arquivos temporários em `%LOCALAPPDATA%\SATUS\ConversorSTEP\tmp`, apagados ao fim de cada conversão (e na inicialização, se sobrar algum). Nada é enviado à internet.
