# SATUS Visualizador STEP: contexto para o Claude

Leia este arquivo antes de alterar o projeto. Ele resume decisões, estado atual e pendências até 14/12/2026 (visualizador v1.7.1, conversor 2.2.0). Documentação completa em `docs/`.

## O que é

Ferramenta interna da SATUS para abrir STEP, medir e pesar, em duas partes:
- `visualizador/`: **HTML único** (cerca de 11 MB), abre no Edge ou Chrome sem internet. Versão **1.7.1** (16/12/2026).
- `conversor/`: **SATUS Conversor STEP**, programa Windows em **C++** com OpenCASCADE 8.0.2 sem VTK (conda-forge), em segundo plano, serviço em `127.0.0.1:47812`. O HTML usa o conversor quando ele está ativo (abre mais rápido e com volume/área/CG exatos); sem ele, lê no navegador (WASM) como antes. Versão **2.2.0**: cerca de 50 MB instalados, cerca de 13 MB de memória parado (Windows), sem arquivos temporários.

Responsável: Vinícius Oliveira (Diretor). Manutenção a ser passada ao Abilio (TI/SGI); instalação: Vinícius na máquina dele, Abilio nas demais (10 a 20).

- Repositório oficial: `viniciusO74/satus-visualizador-step` (privado, branch `main`).
- Cópia de trabalho: `L:\Drives compartilhados\SATUS_DIREÇÃO\ESTUDOS\2026-12_VISUALIZADOR-STEP` (Drive compartilhado SATUS_DIREÇÃO).
- Identidade visual: kit em `L:\Drives compartilhados\SATUS_SGI\EDITÁVEIS\_APOIO\IDENTIDADE_VISUAL` e Manual de Marca STS-SG-MN-003, seção 11 "Aplicações digitais". Mesmo padrão da SATUS Calculadora Técnica (`viniciusO74/satus-calculadora-tecnica`).

## Decisões tomadas pelo usuário

- Formato HTML local leve (medidas pela malha), no lugar de Python compilado com kernel exato. O usuário aceitou a perda de precisão em superfícies curvas.
- Peso por corpo com **material e densidade importados do STEP**. A densidade única foi descartada; ela só vale como "densidade padrão" para corpos sem material.
- Interface: barras laterais recolhíveis por **seta nas bordas** (sem botões no cabeçalho); pesquisa na estrutura; botão Recolher/Expandir tudo; ações Mostrar tudo, Ocultar seleção e Isolar seleção como botões com ícone.
- Código em GitHub privado com build automático (GitHub Actions).
- 10/12/2026: **conversor local instalado** aceito; o HTML continua como visualizador, para integrar com o Atlas e permitir visualização pelo cliente (só ver e medir, sem abrir arquivos). Colab/Kaggle descartados para o dia a dia.
- 11/12/2026: conversor **reescrito em C++** para enxugar a instalação (de cerca de 1 GB para cerca de 50 MB) mantendo a qualidade e com pouca memória em segundo plano. Versão Python (1.0.0) removida do repositório (fica no histórico do git).
- 14/12/2026: modelos reais da SATUS: grandes 60-80 MB, muito grandes 200-300 MB (layouts com até 30 mil corpos). Precisão automática aprovada: até 30 MB Normal, até 150 MB Leve, acima Muito leve; níveis também sem o conversor (com aviso de peso aproximado). Norton comum (sem console central) em todas as máquinas.
- 14/12/2026: **abertura escalonada** aprovada e implantada (1.7.0 / 2.2.0): modelo na tela primeiro; arestas, materiais e medidas exatas depois. Armazenamento online sugerido para a fase do cliente: Cloudflare R2 (sem custo de saída), aguardando liberação.
- Acesso online do cliente: **não implementar sem liberação** (ver Pendências).

## Arquitetura

Detalhes em `docs/ARQUITETURA.md`; formato da malha em `docs/FORMATO_MALHA.md`.

- `visualizador/src/core.js`: núcleo, roda em Web Worker. Leitura pelo occt-import-js (WASM) ou pela malha SATUS do conversor (`processarMalhaSatus`); caminho comum `processarResultado` (materiais `lerMateriais`, estrutura `lerProdutos`/`lerEstrutura`, árvore `reconstruirArvore`, arestas e áreas `processarMalha`); `aplicarExato` troca volume/área/CG pelos exatos do conversor (resposta sem etapas). **Duas fases** (`etapas: true` na mensagem): `malhaParaVer` → mensagem `ver` (só posições/triângulos/caixa/cores, para desenhar) e depois `ok` (resultado completo, sem pos/idx/nor, que a página já tem). O arquivo chega ao worker como Blob (`d.arq`).
- `visualizador/src/app.js`: interface e visor 3D. **Desenho agrupado**: um `THREE.BatchedMesh` para todos os corpos (instância i = corpo i; `setColorAt`/`setVisibleAt`; `pintar(c)` aplica cor base, realce e hover) e um `LineSegments` para todas as arestas (`refazerArestas` ao ocultar). Seleção: three-mesh-bvh `computeBatchedBoundsTree(i, {indirect: true})` (a ordem dos triângulos define a face); triângulo local = `faceIndex - lote.triIni[i]`. `durantePasso` tira arestas e resolução durante a interação (giro leve): automático em modelos pesados e **adaptativo** (1.7.1: `medirQuadro`, mediana de 10 quadros > 30 ms → `GIRO.nivel` 1, depois 2 com resolução 0,6). `PLACA` = placa de vídeo do navegador (mostrada em Sobre; aviso se software). O código gasta < 1 ms de CPU por quadro: lentidão no giro é placa de vídeo ou aceleração desligada. Níveis: `NIVEIS`, `nivelAuto`, `E.qualidade` (preferência, padrão `auto`) e `E.nivel` (usado no arquivo aberto); botão Refinar. Modos Corpo, Distância, Aresta, Área e Ângulo. Conversor: `verificarConversor`, `converterLocal` (recua para o WASM se falhar, exceto arquivo inválido, 422; lê a resposta em fluxo: malha SATUSMSH, depois `SATUSMED`; `/cancelar` ao abrir outro arquivo). **Abertura escalonada**: `carregar` → `montarCena` (fase 1, sem arestas) → `completarCena` (fase 2: arestas, materiais, árvore final se mudou) → `aplicarExatas`. Estado: `E.fase2`, `E.aguardaExato`, `E.completo` (testes esperam `E.completo`); `medindo()` mostra "calculando…" no painel; `trabalho` descarta respostas de abertura anterior.
  - `core.js` devolve os pontos das arestas de cada corpo num só `cadPts` (vistas por cadeia): transferir um bloco por aresta travava o navegador (90 s no layout de 9.639 corpos).
- `visualizador/src/template.html`: página e estilos (tokens do Manual de Marca). `build.mjs` gera `dist/SATUS_Visualizador_STEP.html`.
- `conversor/src/` (C++17): dois executáveis.
  - `SATUS_Conversor_STEP` (`servico.cpp`, `processo.cpp`, `bandeja.cpp`, `registro.cpp`): HTTP local (cpp-httplib), CORS só origem `null`, locais e `SATUS_ORIGENS`; uma conversão por vez; ícone na bandeja; log em `%LOCALAPPDATA%\SATUS\ConversorSTEP`. Não carrega o OpenCASCADE. Chama `satus_motor - - -q NIVEL`: STEP pela entrada padrão, malha pela saída padrão, progresso pela saída de erro (sem arquivos temporários).
  - `satus_motor` (`motor.cpp`, `conversao.cpp`): um processo por arquivo. `--etapas` (o serviço passa quando o visualizador pede `etapas=1`): grava a malha, depois calcula e grava as medidas (`SATUSMED`, docs/FORMATO_MALHA.md). Libera o leitor STEP após `Transfer` e fecha o documento após a árvore. STEPCAFControl, árvore completa, malha de peças únicas numa chamada paralela (deflexão relativa à diagonal do modelo), extração e BRepGProp em paralelo (área do corpo = soma das faces; cores por face numa tabela por peça), nomes genéricos ("COMPOUND"...) trocados pelo do conjunto pai. Níveis: alta, normal, leve (= rapida), muito_leve (0,003; 0,9). Saída de erro: `P fr texto`, `OK ...`, `ERRO 1|0 msg` (1 = arquivo inválido, código 2).
  - Versão em `src/versao.hpp` (e `project VERSION` no CMakeLists). Dependências fixas em `conversor/ambiente.yml` (`occt=8.0.2=novtk*`, `cpp-httplib=0.69.0`). Manter a variante `novtk`.
- `conversor/empacotamento/instalador/`: instalador por usuário (`instalar.ps1`/`.cmd`, sem admin; atalhos e início com o Windows). Pacote gerado e testado em Windows pelo workflow `conversor.yml` (micromamba + MSVC + CMake).

## Leitura de materiais (validada com STEP do Inventor 2024, AP203)

- O Inventor grava, por peça, `PROPERTY_DEFINITION('material property','material name'|'density of part', #PRODUCT_DEFINITION)`, com densidade em g/cm³ e unidade derivada declarada.
- A ligação material → corpo é feita pelo nome da peça (PRODUCT). Peças exportadas com sólido e esboço chegam com o nome "SOLID"; elas são localizadas pela posição na estrutura (NEXT_ASSEMBLY_USAGE_OCCURRENCE e contagem de sólidos por peça).
- Caso real (conjunto C126015-C051001, 343 corpos): 339 P265GH e 4 HARDOX 450, todos a 7.850 kg/m³, total de 5.806,2 kg. **Pendente:** o usuário comparar esse total com a massa do Inventor.
- Peças sem sólido (skeleton, layout) podem ter material "Genérico" (1.000 kg/m³) ou densidade zero; não entram no peso.

## Precisão medida (leitura no navegador; com o conversor volume/área/CG são exatos)

- Peças de teste: Rápida até 2,7%, Normal até 0,2%, Alta até 0,05%.
- Seis arquivos CAx-IF de referência: de 0,001% a 0,07% na precisão Normal.
- Faces planas, arestas retas e círculos: exatos.

## Gerar e testar

Node.js 22; para o conversor, compilador C++17, CMake e o ambiente conda de `conversor/ambiente.yml`. Detalhes em `docs/DESENVOLVIMENTO.md`.

```
cd visualizador && npm ci && npm test && npm run build
cd conversor && cmake -S . -B build -G Ninja -DCMAKE_PREFIX_PATH=$CONDA_PREFIX -DCMAKE_INSTALL_PREFIX=build/instalado && cmake --build build && cmake --install build && python3 tests/test_conversor.py build/instalado
```

No ambiente do Claude (sem conda): baixar os pacotes `.conda` direto de conda.anaconda.org (occt novtk e dependências, cpp-httplib) e extrair; usar `-DCMAKE_PREFIX_PATH` para a pasta extraída. github.com e prefix.dev são bloqueados pelo proxy.

Desempenho com abertura escalonada (1.7.0/2.2.0): modelo na tela / tudo calculado: C126021 35 / 45 s; layout 195 MB 88 / 119 s; layout 216 MB 107 / 156 s. Pico do motor 0,8 / 2,8 GB (C126021 / 216 MB); navegador até 3,8 GB no 216 MB (RSS, inclui desenho por software). No ambiente de 8 GB, motor e navegador ao mesmo tempo chegaram perto do limite: se voltar a faltar memória, olhar primeiro o navegador (texto do STEP para materiais).
Desempenho anterior (1.6.0/2.1.0, 14/12/2026, ambiente de 2 núcleos, Chrome, automático): C126021 65 MB, 2.864 corpos, Leve: 53 s até a tela (conversor 40 s); layout 195 MB, 9.639 corpos, Muito leve: 111 s (conversor 99 s; na máquina do usuário a v2.0 levava 303 s); layout 216 MB, 30.185 corpos, Muito leve: 157 s (conversor 111 s). 11 pedidos de desenho por quadro em todos (antes: cerca de 5.700 no C126021). Pico de memória do motor: 1,1 / 3,4 / 3,8 GB; navegador até 1,1 GB. Gargalo restante: transferência da geometria no OpenCASCADE (24 a 63 s, um núcleo). Serviço parado cerca de 13 MB no Windows. Instalado no Windows: 51,6 MB; pacote zip 24,3 MB. Testes com os arquivos reais: Playwright não consegue arquivos acima de cerca de 200 MB (limite de texto); usar Puppeteer (protocolTimeout: 0) e servir o arquivo por HTTP local.

## Pendências

1. **Releases no GitHub (o usuário cria pela interface do GitHub):** o envio de tags pela sessão do Claude é recusado (403 do proxy) e a API recusa criar releases neste tipo de sessão ("not permitted for this session type", 15/12/2026, mesmo com aprovação do usuário). Criar a release pela interface com tag nova no commit indicado dispara o workflow, que anexa o HTML ou o pacote. Criar: `v1.3.1` (commit `2e363b6`), `v1.4.0` (`4404767`), `v1.5.0` (`b481562`), `v1.6.0` (`0228a36`), `conversor-v2.1.0` (`0228a36`), `v1.7.0` e `conversor-v2.2.0` (último commit da `main`); `v1.5.1` e `conversor-v2.0.0` são opcionais. Não criar `conversor-v1.0.0` (versão Python, substituída). Os workflows anexam o HTML e o pacote zip.
2. **Validar na máquina do usuário (Windows):** instalação do pacote (feita em 11/12/2026, após desativar o Controle Inteligente de Aplicativos), aviso de antivírus/SmartScreen, permissão de rede local no Edge, arrastar arquivo, botão Copiar, árvore e peso com o STEP real do Inventor (C126015-C051001, comparar 5.806,2 kg com o Inventor) nos dois modos.
3. **Workflow `conversor.yml` verde (11/12/2026, commit `b4e76aa`)**: compila em Release, verifica com dumpbin que não há DLL de depuração nem DLL ausente, testa, instala o pacote num Windows e converte. O `gh` funciona nesta sessão para ler execuções (`gh run list/view/watch`); baixar artifacts e criar releases não (proxy e proteção). Lição: o runner tem Visual Studio, então só a verificação de dependências pega erro de runtime.
4. **Acesso online do cliente (aguarda liberação; não implementar sem pedido):** hospedar só a malha SATUS (não o STEP), ex.: Cloudflare R2 em link não listado, de preferência em subdomínio da SATUS; falta modo "abrir por link" sem opção de abrir arquivo. Informações necessárias: nome do bucket e endereço público.
5. **Norton:** resolvido em parte na 2.1 (sem temporários). Exclusão da pasta do programa no Norton comum descrita em docs/INSTALACAO.md.
6. **Assinatura digital (prioritária antes de instalar nas outras máquinas):** 11/12/2026, o Controle Inteligente de Aplicativos (Windows 11) bloqueou o conversor sem assinatura; na primeira máquina (perfil `abili`) foi desativado para o teste. Azure Artifact Signing não atende o Brasil (só EUA, Canadá, UE, Reino Unido). Falta o usuário decidir comprar certificado OV de AC; depois, assinar no workflow.
7. **Possíveis melhorias:** formato da malha v2 com peça única + posições (memória e transferência em montagens com muitas peças repetidas); a montagem da geometria do STEP é a etapa mais lenta e roda em um núcleo só.

## Regras do usuário que valem aqui

- Respostas curtas, em tópicos, em português; sistema métrico.
- Nunca criar arquivo em pasta não indicada por ele.
- Ao revisar código que ele vai trocar, entregar o arquivo inteiro.
- Não incluir arquivos STEP de clientes no repositório.
- Novas versões só na pasta de trabalho indicada e no repositório.
