# Histórico de versões

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/); versionamento semântico, separado para o visualizador (`vX.Y.Z`) e o conversor (`conversor-vX.Y.Z`).

## Visualizador 1.5.1 (11/12/2026)

- Texto "Sobre" atualizado para o conversor 2.0 (tempos e componentes). Sem mudança de funcionamento.

## Conversor 2.0.0 (11/12/2026)

- Reescrito em C++ com OpenCASCADE 8.0.2 sem VTK: instalação de cerca de 1 GB para cerca de 50 MB.
- Dois executáveis: `SATUS_Conversor_STEP.exe` (serviço e ícone, cerca de 13 MB de memória parado (Windows), sem OpenCASCADE) e `satus_motor.exe` (uma conversão por execução; a memória volta toda ao sistema ao terminar).
- Mesma saída da versão 1.0.0: mesma malha, árvore, cores e valores exatos (formato SATUSMSH versão 1, sem mudança no visualizador).
- Extração de triângulos e medidas em paralelo: arquivo de teste de 41 MB em 19 s no motor (versão 1.0.0: 22 s); 23 s até o modelo na tela.
- `satus_motor.exe` serve também para conversão manual pelo prompt de comando.

## Conversor 1.0.0 (10/12/2026)

- Primeira versão do SATUS Conversor STEP: conversão com OpenCASCADE nativo em vários núcleos, serviço local em `127.0.0.1:47812`, ícone na bandeja e registro em `%LOCALAPPDATA%\SATUS\ConversorSTEP`.
- Volume, área, área de cada face e centro de gravidade exatos do kernel.
- Árvore completa com todos os níveis, nomes e cores; peças repetidas malhadas uma vez.
- Formato binário da malha SATUS, versão 1 (`docs/FORMATO_MALHA.md`).
- Pacote de instalação por usuário (sem administrador), gerado e testado no GitHub Actions em Windows.

## Visualizador 1.5.0 (10/12/2026)

- Usa o SATUS Conversor STEP quando ele está ativo na máquina: abertura cerca de 3 vezes mais rápida no teste (27 s contra 83 s) e medidas exatas. Indicação do conversor abaixo de "Precisão da malha".
- Sem o conversor, ou se ele falhar, abre no navegador como antes, com aviso.
- Barra de estado e texto copiado informam a origem das medidas (conversor ou navegador).
- Repositório reorganizado em `visualizador/`, `conversor/` e `docs/`.

## Visualizador 1.4.0 (08/12/2026)

- Árvore da estrutura com todos os níveis de subconjuntos (antes, os níveis abaixo do primeiro chegavam achatados); clicar no nome de um subconjunto soma peso, volume e CG dele.

## Visualizador 1.3.1 (01/12/2026)

- Validado com STEP do Inventor 2024 (AP203); corpos que chegam sem o nome da peça (peça com sólido e esboço) passam a ser identificados pela posição na estrutura da montagem.

## Visualizador 1.3 (01/12/2026)

- Importação de material e densidade do STEP, por peça; tabela de materiais; CG ponderado pela massa.

## Visualizador 1.2 (01/12/2026)

- Pesquisa na estrutura, recolher e expandir tudo, ações de visibilidade com ícone, setas nas bordas no lugar dos botões do cabeçalho.

## Visualizador 1.1 (01/12/2026)

- Barras laterais recolhíveis e resumo do resultado sobre o visor.

## Visualizador 1.0 (01/12/2026)

- Emissão inicial.
