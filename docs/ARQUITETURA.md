# Arquitetura

```
 Navegador (Edge/Chrome)                                 Mesma máquina
 ┌──────────────────────────────────────────┐            ┌───────────────────────────────────┐
 │ SATUS_Visualizador_STEP.html             │  POST STEP │ SATUS Conversor STEP (Python)      │
 │  app.js   interface e visor (three.js)   │ ─────────▶ │  servico.py   HTTP 127.0.0.1:47812  │
 │  core.js  medições (Web Worker)          │ ◀───────── │  conversao.py OpenCASCADE nativo    │
 │  occt-import-js (WASM): leitura reserva  │  malha     │  formato.py   malha SATUS (bin.)    │
 └──────────────────────────────────────────┘  SATUS     └───────────────────────────────────┘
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

## Conversor (conversor/satus_conversor)

| Módulo | Função |
|---|---|
| `conversao.py` | Lê o STEP com `STEPCAFControl_Reader` (nomes, cores e estrutura completa). Faz a malha de todas as peças únicas numa só chamada, em paralelo (`BRepMesh_IncrementalMesh`, deflexão relativa à diagonal do modelo, igual ao navegador). Extrai os triângulos por face. Calcula volume, área e CG com `BRepGProp` por peça única. Monta a árvore aplicando a posição de cada instância. |
| `formato.py` | Grava e lê o formato binário `SATUSMSH` versão 1. |
| `servico.py` | Servidor HTTP local: `/estado`, `/progresso`, `/converter`. Uma conversão por vez; controle de origem (CORS) e cabeçalho de rede privada. |
| `bandeja.py` | Ícone na área de notificação (pystray), com as opções "Abrir pasta de registros" e "Sair". |
| `__main__.py` | Linha de comando: `bandeja` (padrão), `servir`, `converter ARQ.step`, `versao`. Registro em `%LOCALAPPDATA%\SATUS\ConversorSTEP`. |

Peças repetidas são malhadas e medidas uma vez só; cada instância recebe a transformação da montagem.

Corpos de uma peça:
- Cada sólido vira um corpo.
- As faces fora de sólidos (superfícies) formam um corpo aberto.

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

| Etapa | Navegador (WASM) | Conversor |
|---|---|---|
| Leitura e montagem do STEP | 66 s | 8 s |
| Malha | cerca de 13 s | 7 s |
| Extração de triângulos e medidas exatas | n/a | 6 s |
| Visualizador (arestas, materiais, cena) | 4 s | 4 s |
| **Total até o modelo na tela** | **83 s** | **27 s** |

Em máquinas com mais núcleos, a etapa de malha do conversor fica proporcionalmente mais rápida.

## Próximos passos previstos

- **Atlas:** o visualizador pode ser servido pelo Atlas e chamar o conversor local da máquina, liberando a origem em `SATUS_ORIGENS`.
- **Acesso do cliente (pendente de liberação):** o cliente só visualiza e mede. A malha SATUS, e não o STEP, seria hospedada (ex.: Cloudflare R2, link não listado) e aberta por link num modo do visualizador sem a opção de abrir arquivo. O formato já tem versão e cabeçalho próprios para isso.
- **Extração mais rápida:** a extração de triângulos (6 s no teste) ainda é feita em Python. Pode ir para código nativo se for preciso.
