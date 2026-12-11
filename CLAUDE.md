# SATUS Visualizador STEP: contexto para o Claude

Leia este arquivo antes de alterar o projeto. Ele resume decisões, estado atual e pendências até 11/12/2026 (visualizador v1.5.1, conversor 2.0.0). Documentação completa em `docs/`.

## O que é

Ferramenta interna da SATUS para abrir STEP, medir e pesar, em duas partes:
- `visualizador/`: **HTML único** (cerca de 11 MB), abre no Edge ou Chrome sem internet. Versão **1.5.1** (11/12/2026).
- `conversor/`: **SATUS Conversor STEP**, programa Windows em **C++** com OpenCASCADE 8.0.2 sem VTK (conda-forge), em segundo plano, serviço em `127.0.0.1:47812`. O HTML usa o conversor quando ele está ativo (abre mais rápido e com volume/área/CG exatos); sem ele, lê no navegador (WASM) como antes. Versão **2.0.0**: cerca de 50 MB instalados, cerca de 13 MB de memória parado (Windows).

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
- Acesso online do cliente: **não implementar sem liberação** (ver Pendências).

## Arquitetura

Detalhes em `docs/ARQUITETURA.md`; formato da malha em `docs/FORMATO_MALHA.md`.

- `visualizador/src/core.js`: núcleo, roda em Web Worker. Leitura pelo occt-import-js (WASM) ou pela malha SATUS do conversor (`processarMalhaSatus`); caminho comum `processarResultado` (materiais `lerMateriais`, estrutura `lerProdutos`/`lerEstrutura`, árvore `reconstruirArvore`, arestas e áreas `processarMalha`); `aplicarExato` troca volume/área/CG pelos exatos do conversor.
- `visualizador/src/app.js`: interface e visor 3D (three.js, three-mesh-bvh com `indirect: true`, pois a ordem dos triângulos define a face). Modos Corpo, Distância, Aresta, Área e Ângulo. Conversor: `verificarConversor`, `converterLocal` (recua para o WASM se falhar, exceto arquivo inválido, 422).
- `visualizador/src/template.html`: página e estilos (tokens do Manual de Marca). `build.mjs` gera `dist/SATUS_Visualizador_STEP.html`.
- `conversor/src/` (C++17): dois executáveis.
  - `SATUS_Conversor_STEP` (`servico.cpp`, `processo.cpp`, `bandeja.cpp`, `registro.cpp`): HTTP local (cpp-httplib), CORS só origem `null`, locais e `SATUS_ORIGENS`; uma conversão por vez; ícone na bandeja; log em `%LOCALAPPDATA%\SATUS\ConversorSTEP`. Não carrega o OpenCASCADE.
  - `satus_motor` (`motor.cpp`, `conversao.cpp`): um processo por arquivo. STEPCAFControl, árvore completa, malha de peças únicas numa chamada paralela (deflexão relativa à diagonal do modelo), extração e BRepGProp em paralelo, grava SATUSMSH v1 direto no arquivo. Progresso na saída padrão: `P fr texto`, `OK ...`, `ERRO 1|0 msg` (1 = arquivo inválido, código 2).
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

Desempenho (STEP sintético 41 MB, 1.000 peças, 2 núcleos, Normal): navegador 87 s; conversor C++ 23 s até a tela (motor 19 s: leitura 4 s, transferência 6 s, malha 7 s, extração 2 s); pico de memória do motor 0,8 GB (liberada ao terminar); serviço parado cerca de 13 MB no Windows (5 MB no Linux). Instalado no Windows: 51,6 MB; pacote zip 24,3 MB.

## Pendências

1. **Releases no GitHub:** o envio de tags pela sessão do Claude é recusado (403 do proxy). Criar pela interface: `v1.3.1` (commit `2e363b6`), `v1.4.0` (`4404767`), `v1.5.0` (`b481562`), `v1.5.1` e `conversor-v2.0.0` (último commit da `main`). Não criar `conversor-v1.0.0` (versão Python, substituída). Os workflows anexam o HTML e o pacote zip.
2. **Validar na máquina do usuário (Windows):** instalação do pacote (feita em 11/12/2026, após desativar o Controle Inteligente de Aplicativos), aviso de antivírus/SmartScreen, permissão de rede local no Edge, arrastar arquivo, botão Copiar, árvore e peso com o STEP real do Inventor (C126015-C051001, comparar 5.806,2 kg com o Inventor) nos dois modos.
3. **Workflow `conversor.yml` verde (11/12/2026, commit `b4e76aa`)**: compila em Release, verifica com dumpbin que não há DLL de depuração nem DLL ausente, testa, instala o pacote num Windows e converte. O `gh` funciona nesta sessão para ler execuções (`gh run list/view/watch`); baixar artifacts e criar releases não (proxy e proteção). Lição: o runner tem Visual Studio, então só a verificação de dependências pega erro de runtime.
4. **Acesso online do cliente (aguarda liberação; não implementar sem pedido):** hospedar só a malha SATUS (não o STEP), ex.: Cloudflare R2 em link não listado, de preferência em subdomínio da SATUS; falta modo "abrir por link" sem opção de abrir arquivo. Informações necessárias: nome do bucket e endereço público.
5. **Assinatura digital (prioritária antes de instalar nas outras máquinas):** 11/12/2026, o Controle Inteligente de Aplicativos (Windows 11) bloqueou o conversor sem assinatura; na primeira máquina (perfil `abili`) foi desativado para o teste. Azure Artifact Signing não atende o Brasil (só EUA, Canadá, UE, Reino Unido). Falta o usuário decidir comprar certificado OV de AC; depois, assinar no workflow.
6. **Possíveis melhorias:** a leitura do STEP (cerca de 10 s no teste) é a etapa mais lenta e roda em um núcleo só.

## Regras do usuário que valem aqui

- Respostas curtas, em tópicos, em português; sistema métrico.
- Nunca criar arquivo em pasta não indicada por ele.
- Ao revisar código que ele vai trocar, entregar o arquivo inteiro.
- Não incluir arquivos STEP de clientes no repositório.
- Novas versões só na pasta de trabalho indicada e no repositório.
