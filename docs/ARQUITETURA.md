# Arquitetura

```
 Navegador (Edge/Chrome)                           Mesma máquina (127.0.0.1:47812)
 ┌─────────────────────────────────────────┐       ┌──────────────────────────────────────┐
 │ SATUS_Visualizador_STEP.html            │ STEP  │ SATUS_Conversor_STEP.exe (C++)        │
 │  app.js   interface e visor (three.js)  │ ────▶ │  serviço HTTP + ícone, ~13 MB parado   │
 │  core.js  medições (Web Worker)         │ ◀──── │        │ um processo por arquivo      │
 │  occt-import-js (WASM): leitura reserva │ malha │        ▼                              │
 └─────────────────────────────────────────┘ SATUS │  satus_motor.exe: OpenCASCADE nativo  │
                                                    │  (leitura, malha paralela, medidas)   │
                                                    └──────────────────────────────────────┘
```

## Fluxo ao abrir um STEP

1. `app.js` consulta `GET /estado`, ao iniciar e a cada vez que a janela volta ao foco.
2. **Com o conversor ativo:**
   - `POST /converter?qualidade=...&etapas=1` com o arquivo (Blob, sem cópia). Durante a conversão, `GET /progresso` a cada 0,7 s mostra a etapa e o tempo.
   - **Abertura escalonada:** o conversor manda primeiro a malha SATUS e depois as medidas exatas (`SATUSMED`), calculadas enquanto isso (ver [FORMATO_MALHA.md](FORMATO_MALHA.md)). `converterLocal` lê a resposta aos poucos e entrega a malha assim que ela termina.
   - O Web Worker trabalha em duas fases: **fase 1** (`malhaParaVer`, mensagem `ver`) devolve só posições, triângulos, caixa e cores, e a página desenha o modelo (`montarCena`); **fase 2** (`processarResultado`, mensagem `ok`) calcula materiais, árvore, arestas e áreas, e a página completa a cena sem refazer o desenho (`completarCena`).
   - Quando as medidas exatas chegam, `aplicarExatas` troca volume, área, área de cada face e CG pelos valores do kernel.
   - Abrir outro arquivo durante as fases seguintes: o worker é encerrado e recriado, a resposta é abortada e `POST /cancelar` encerra o motor.
3. **Sem o conversor**, ou se ele falhar com algo diferente de "arquivo inválido": a leitura é feita no navegador pelo occt-import-js (WASM), também em duas fases (o modelo aparece antes das arestas e medidas).
4. IGES e BREP vão sempre pela leitura no navegador.

## Conversor (conversor/src, C++17)

| Arquivo | Função |
|---|---|
| `servico.cpp` | `SATUS_Conversor_STEP.exe`. Servidor HTTP local (cpp-httplib) com `/estado`, `/progresso`, `/converter` e `/cancelar`, uma conversão por vez, controle de origem (CORS) e cabeçalho de rede privada. Passa o STEP recebido direto para a entrada do motor, repassa a saída dele à resposta à medida que sai (envio em partes) e lê o progresso da saída de erro, sem arquivos temporários. **Não carrega o OpenCASCADE**: parado, cerca de 13 MB de memória no Windows. |
| `motor.cpp`, `conversao.cpp` | `satus_motor.exe`, um processo por arquivo. Lê o STEP com `STEPCAFControl_Reader` (nomes, cores e estrutura completa). Faz a malha de todas as peças únicas numa só chamada paralela (`BRepMesh_IncrementalMesh`, deflexão relativa à diagonal do modelo, igual ao navegador). Extrai os triângulos por face e calcula volume, área de cada face (a do corpo é a soma) e CG (`BRepGProp`) em paralelo. As cores por face vêm de uma tabela montada uma vez por peça. Peças sem nome de produto recebem o nome do conjunto pai. Monta a árvore aplicando a posição de cada instância e grava a malha SATUS instância a instância. Com `--etapas`, grava a malha antes de calcular as medidas e as medidas depois (`SATUSMED`). Libera o modelo STEP lido logo após a montagem da geometria e o documento após a árvore. Lê o STEP da entrada padrão e grava a malha na saída padrão (`satus_motor - -`), informa o progresso na saída de erro e termina, devolvendo toda a memória ao sistema. |
| `processo.cpp` | Executa o motor e lê a saída dele (Windows e Linux). |
| `bandeja.cpp` | Ícone na área de notificação, com versão, porta, "Abrir pasta de registros" e "Sair". Recoloca o ícone se o Explorer reiniciar. |
| `registro.cpp` | Registro em `%LOCALAPPDATA%\SATUS\ConversorSTEP\conversor.log` (até 4 arquivos de 2 MB). |

Peças repetidas são malhadas e medidas uma vez só; cada instância recebe a transformação da montagem.

Corpos de uma peça:
- Cada sólido vira um corpo.
- As faces fora de sólidos (superfícies) formam um corpo aberto.

Bibliotecas: OpenCASCADE 8.0.2 do conda-forge na variante **sem VTK**. O `cmake --install` copia só as DLLs que o motor carrega (cerca de 60, 48 MB).

## Visualizador (visualizador/src)

- `core.js`:
  - Leitura (WASM ou malha SATUS).
  - Solda de vértices, arestas vivas e classificação em reta, círculo ou curva.
  - Áreas e perímetros por face.
  - Materiais e estrutura lidos do texto do STEP (`lerMateriais`, `lerEstrutura`).
  - Reconstrução da árvore em vários níveis no modo navegador (`reconstruirArvore`).
- `app.js`: interface, visor 3D, modos de medição, árvore, painel e integração com o conversor (`verificarConversor`, `converterLocal`).
  - **Desenho agrupado** (`montarCena`): todos os corpos num `THREE.BatchedMesh` (cor, visibilidade e seleção por corpo com `setColorAt`/`setVisibleAt`) e todas as arestas num só `LineSegments`, com índice refeito ao ocultar ou mostrar corpos (`refazerArestas`). A seleção usa as árvores de aceleração da three-mesh-bvh por corpo (`computeBatchedBoundsTree`, modo `indirect`); o triângulo dentro do corpo é `faceIndex - triIni`.
  - Modelo pesado (mais de 1,5 milhão de triângulos ou 3.000 corpos): durante a interação, sem arestas e com resolução 1 (`durantePasso`).
  - Níveis de precisão: `nivelAuto` (até 30 MB Normal, até 150 MB Leve, acima Muito leve) e o botão Refinar (`proximoNivel`).
- `template.html`: página e estilos com os tokens do Manual de Marca STS-SG-MN-003, seção 11.
- `build.mjs`: embute WASM, núcleo, fontes e logos num só HTML.

## Desempenho medido

**Abertura escalonada (14/12/2026, mesmo ambiente; visualizador 1.7.0 e conversor 2.2.0, precisão automática):**

| Arquivo | Modelo na tela | Tudo calculado (arestas e medidas exatas) | Antes (1.6.0 / 2.1.0) | Pico do motor |
|---|---|---|---|---|
| C126021 (65 MB) | 35 s | 45 s | 53 s | 0,8 GB (antes 1,1) |
| Layout simplificado (195 MB) | 88 s | 119 s | 111 s | n/m |
| Layout completo (216 MB) | 107 s | 156 s | 157 s | 2,8 GB (antes 3,8) |

- Com 2 núcleos, o motor (medidas) e o navegador (arestas) disputam o processador na fase final; em máquinas com mais núcleos, o "tudo calculado" tende a ficar mais perto do "na tela".
- Navegador: até cerca de 3,8 GB de memória no layout de 216 MB (inclui o desenho por software do ambiente de teste).

**Arquivos reais (14/12/2026, ambiente de teste com 2 núcleos e 8 GB, Chrome; visualizador 1.6.0 e conversor 2.1.0):**

| Arquivo | Corpos | Nível automático | Triângulos | Conversor | Total até a tela | Pedidos de desenho por quadro |
|---|---|---|---|---|---|---|
| C126021 (65 MB) | 2.864 | Leve | 1,3 milhão | 40 s | 53 s | 11 (antes: cerca de 5.700) |
| Layout simplificado (195 MB) | 9.639 | Muito leve | 1,4 milhão | 99 s | 111 s | 11 |
| Layout completo (216 MB) | 30.185 | Muito leve | 3,6 milhões | 111 s | 157 s | 11 |

- Na máquina do usuário, com a versão 2.0 em Normal, o C126021 levou de 96 a 167 s e o layout simplificado 303 s (Leve).
- A etapa mais longa que sobrou é a montagem da geometria do STEP pelo OpenCASCADE (de 24 a 63 s nesses arquivos). Ela roda em um núcleo só e não depende da precisão.

**Arquivo sintético** (41 MB, 1.000 peças em 3 níveis, precisão Normal):

| Etapa | Navegador (WASM) | Conversor 1.0 (Python) | Conversor 2.0 (C++) |
|---|---|---|---|
| Leitura e montagem do STEP | 66 s | 8 s | 10 s |
| Malha | cerca de 13 s | 7 s | 7 s |
| Extração de triângulos e medidas exatas | n/a | 6 s | 2 s |
| Visualizador (arestas, materiais, cena) | 4 s | 4 s | 3 s |
| **Total até o modelo na tela** | **87 s** | **27 s** | **23 s** |
| Instalação | n/a | cerca de 1 GB | cerca de 50 MB |

## Próximos passos previstos

- **Atlas:** o visualizador pode ser servido pelo Atlas e chamar o conversor local da máquina, liberando a origem em `SATUS_ORIGENS`.
- **Acesso do cliente (pendente de liberação):** o cliente só visualiza e mede. A malha SATUS, e não o STEP, seria hospedada (ex.: Cloudflare R2, link não listado) e aberta por link num modo do visualizador sem a opção de abrir arquivo. O formato já tem versão e cabeçalho próprios para isso.
- **Montagem da geometria do STEP:** é a etapa mais lenta que sobrou (24 a 63 s nos arquivos reais) e roda em um núcleo só, dentro do OpenCASCADE.
- **Peças repetidas:** o formato da malha manda cada instância com as coordenadas já posicionadas. Um formato com peça única mais posições (versão 2 do formato) reduziria a memória e a transferência em montagens com muitas peças iguais.
