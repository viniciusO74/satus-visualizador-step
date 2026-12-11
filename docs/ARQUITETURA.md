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
   - `POST /converter?qualidade=...` com os bytes do STEP. Durante a conversão, `GET /progresso` a cada 0,7 s mostra a etapa e o tempo.
   - O conversor devolve a malha SATUS (ver [FORMATO_MALHA.md](FORMATO_MALHA.md)).
   - O Web Worker (`core.js`, `processarMalhaSatus`) transforma a malha na mesma estrutura que a biblioteca do navegador produz e segue o caminho comum (`processarResultado`): materiais, árvore, arestas e áreas.
   - Por fim, `aplicarExato` troca volume, área, área de cada face e CG pelos valores exatos do kernel.
3. **Sem o conversor**, ou se ele falhar com algo diferente de "arquivo inválido": a leitura é feita no navegador pelo occt-import-js (WASM), como na v1.4.
4. IGES e BREP vão sempre pela leitura no navegador.

## Conversor (conversor/src, C++17)

| Arquivo | Função |
|---|---|
| `servico.cpp` | `SATUS_Conversor_STEP.exe`. Servidor HTTP local (cpp-httplib) com `/estado`, `/progresso` e `/converter`, uma conversão por vez, controle de origem (CORS) e cabeçalho de rede privada. Grava o STEP recebido em arquivo temporário, chama o motor, repassa o progresso e envia a malha em blocos. **Não carrega o OpenCASCADE**: parado, cerca de 13 MB de memória no Windows. |
| `motor.cpp`, `conversao.cpp` | `satus_motor.exe`, um processo por arquivo. Lê o STEP com `STEPCAFControl_Reader` (nomes, cores e estrutura completa). Faz a malha de todas as peças únicas numa só chamada paralela (`BRepMesh_IncrementalMesh`, deflexão relativa à diagonal do modelo, igual ao navegador). Extrai os triângulos por face e calcula volume, área, área de cada face e CG (`BRepGProp`) em paralelo. Monta a árvore aplicando a posição de cada instância e grava a malha SATUS direto no arquivo, instância a instância. Informa o progresso na saída padrão e termina, devolvendo toda a memória ao sistema. |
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
- `template.html`: página e estilos com os tokens do Manual de Marca STS-SG-MN-003, seção 11.
- `build.mjs`: embute WASM, núcleo, fontes e logos num só HTML.

## Desempenho medido (ambiente de teste, 2 núcleos)

STEP sintético de 41 MB, 1.000 peças em 3 níveis, precisão Normal:

| Etapa | Navegador (WASM) | Conversor 1.0 (Python) | Conversor 2.0 (C++) |
|---|---|---|---|
| Leitura e montagem do STEP | 66 s | 8 s | 10 s |
| Malha | cerca de 13 s | 7 s | 7 s |
| Extração de triângulos e medidas exatas | n/a | 6 s | 2 s |
| Visualizador (arestas, materiais, cena) | 4 s | 4 s | 3 s |
| **Total até o modelo na tela** | **87 s** | **27 s** | **23 s** |
| Instalação | n/a | cerca de 1 GB | cerca de 50 MB |
| Memória parado | n/a | Python + OpenCASCADE carregados | cerca de 13 MB (Windows) |

Em máquinas com mais núcleos, a malha e a extração ficam proporcionalmente mais rápidas.

## Próximos passos previstos

- **Atlas:** o visualizador pode ser servido pelo Atlas e chamar o conversor local da máquina, liberando a origem em `SATUS_ORIGENS`.
- **Acesso do cliente (pendente de liberação):** o cliente só visualiza e mede. A malha SATUS, e não o STEP, seria hospedada (ex.: Cloudflare R2, link não listado) e aberta por link num modo do visualizador sem a opção de abrir arquivo. O formato já tem versão e cabeçalho próprios para isso.
- **Leitura do STEP:** é a etapa mais lenta que sobrou (cerca de 10 s no teste) e roda em um núcleo só, dentro do OpenCASCADE.
