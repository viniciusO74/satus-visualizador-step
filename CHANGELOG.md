# Histórico de versões

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/); versionamento semântico, separado para o visualizador (`vX.Y.Z`) e o conversor (`conversor-vX.Y.Z`).

## Visualizador 1.7.1 (16/12/2026)

- **Giro adaptativo:** o visualizador mede os quadros durante o giro, zoom e deslocamento; se a placa de vídeo não acompanha (mediana acima de 30 ms por quadro), passa sozinho a girar sem arestas e com resolução menor (nível 1) e, se ainda lento, com resolução ainda menor (nível 2). Volta ao normal ao parar. Antes, isso só valia acima de 1,5 milhão de triângulos ou 3.000 corpos (o C126021, com 2.864 corpos e 1,3 milhão de triângulos, ficava de fora).
- Pede a placa de vídeo dedicada em notebooks com duas placas (`powerPreference: high-performance`).
- "Sobre" mostra a placa de vídeo usada pelo navegador; aviso quando o navegador desenha sem aceleração por hardware.

## Visualizador 1.7.0 (14/12/2026)

- **Abertura escalonada:** o modelo aparece assim que a malha está pronta; arestas, áreas, volumes e materiais são calculados em seguida, com o modelo já na tela (girar, ocultar, selecionar). Com o conversor, as medidas exatas chegam por último. Enquanto isso, o painel mostra "calculando…", a linha de estado indica a etapa e os modos de medição pedem para aguardar.
- Tempo até o modelo na tela (ambiente de teste, 2 núcleos): C126021 de 53 s para 35 s; layout de 195 MB de 111 s para 88 s; layout de 216 MB de 157 s para 107 s. O tempo até tudo calculado ficou igual ou menor.
- O arquivo vai ao conversor e ao processamento sem cópias na memória (antes, até três cópias do STEP no navegador).
- Abrir outro arquivo (ou refinar) durante os cálculos interrompe os do anterior, também no conversor.
- Compatível com o conversor 2.1 (medidas exatas chegam junto com a malha, como antes).

## Visualizador 1.6.0 (14/12/2026)

- **Desenho agrupado:** todos os corpos num só objeto (BatchedMesh) e todas as arestas num só traço. O número de pedidos de desenho por quadro passa de cerca de 5.700 (2.864 corpos) para 11, o que deixa o giro e o zoom fluidos em montagens grandes. Seleção, destaque, ocultar e isolar continuam por corpo.
- Em modelos pesados (mais de 1,5 milhão de triângulos ou 3.000 corpos), durante o giro, o zoom e o deslocamento, as arestas somem e a resolução cai; ao parar, voltam.
- **Precisão da malha em níveis:** Automática (padrão: Normal até 30 MB, Leve até 150 MB e Muito leve acima), Alta, Normal, Leve e Muito leve. O botão **"Refinar malha"** reabre o arquivo um nível acima.
- Sem o conversor, nos níveis Leve e Muito leve, o painel avisa que o peso é aproximado (erro de volume de até 2,7% e 7,3%).
- Arestas de cada corpo devolvidas num só bloco de memória: no layout de 9.639 corpos, a etapa do navegador caiu de 90 s para 14 s.
- Limite para leitura de materiais no navegador elevado de 250 MB para 700 MB.

## Conversor 2.2.0 (14/12/2026)

- **Resposta em etapas** (quando o visualizador pede, `etapas=1`): primeiro a malha, depois as medidas exatas (`SATUSMED`, ver docs/FORMATO_MALHA.md), calculadas enquanto o visualizador já mostra o modelo. A resposta é enviada aos poucos, sem guardar a malha inteira na memória do serviço. Sem `etapas=1` (visualizador 1.6), a resposta é a mesma da 2.1.
- `satus_motor --etapas` grava as duas partes em sequência.
- Novo `POST /cancelar`: encerra na hora a conversão em andamento (o visualizador chama ao abrir outro arquivo).
- Memória do motor: o modelo STEP lido é liberado logo após a montagem da geometria, e o documento após a árvore. Pico no layout de 216 MB de 3,8 GB para 2,8 GB; no C126021 de 1,1 GB para 0,8 GB.

## Conversor 2.1.0 (14/12/2026)

- **Sem arquivos temporários:** o STEP vai do visualizador direto para o motor, e a malha volta da mesma forma. O antivírus deixa de reexaminar esses arquivos, e nada do cliente fica gravado no disco.
- Extração cerca de 3 a 10 vezes mais rápida: a cor por face passou a vir de uma tabela montada uma vez por peça (antes, uma consulta de 0,5 ms por face), e a área do corpo é a soma das faces, sem integrar duas vezes. No arquivo de 69 MB, a extração caiu de 18,8 s para 6 s; no layout de 195 MB, a conversão foi de 285 s (versão 2.0, máquina do usuário) para 99 s (ambiente de teste com 2 núcleos).
- Níveis de precisão `alta`, `normal`, `leve` e `muito_leve` (o nome `rapida` continua aceito como `leve`).
- Peças sem nome de produto (gravadas como "COMPOUND", "SOLID" etc.) recebem o nome do conjunto pai: aparecem legíveis na árvore e podem receber o material.
- Cores gravadas no sólido inteiro passam a ser lidas (antes se perdiam); quando todas as faces têm a mesma cor, ela vira a cor do corpo.
- O progresso do motor vai para a saída de erro; `satus_motor - -` lê o STEP da entrada padrão e grava a malha na saída padrão.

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
