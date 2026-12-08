# SATUS Visualizador STEP

Visualizador de arquivos STEP (.step, .stp), IGES e BREP de uso interno da SATUS, em HTML (arquivo único). Abre direto no navegador (Edge ou Chrome), sem instalação e sem internet. O modelo é lido no próprio computador.

- `dist/SATUS_Visualizador_STEP.html`: o aplicativo (gerado; cerca de 11 MB, com leitor STEP, logo, fonte Figtree e ícone embutidos).
- Identidade visual: `SATUS_SGI/EDITÁVEIS/_APOIO/IDENTIDADE_VISUAL` e Manual de Marca STS-SG-MN-003, seção 11 "Aplicações digitais". Mesmo padrão da SATUS Calculadora Técnica.

## O que faz (v1.4)

- Estrutura da montagem em árvore com todos os níveis de subconjuntos (como no CAD), com pesquisa por nome, recolher e expandir tudo, mostrar, ocultar e isolar.
- Vistas padrão, enquadrar, ortogonal ou perspectiva, arestas, transparência, eixo vertical Y ou Z, tema claro e escuro.
- **Corpo**: volume, peso, área de superfície, centro de gravidade e caixa envolvente, do modelo inteiro ou da seleção.
- **Distância**: entre vértices, pontos médios, centros de círculo e faces planas (perpendicular).
- **Aresta**: comprimento, com raio, diâmetro e ângulo em círculos e arcos; soma de várias arestas.
- **Área**: área e perímetro de faces; soma de várias faces.
- **Ângulo**: entre arestas retas e faces planas.
- Peso por corpo com o material e a densidade gravados no STEP (propriedade `material property` por peça); corpos sem material usam a densidade padrão informada. Tabela de materiais por escopo e CG ponderado pela massa.
- Barras laterais recolhíveis pela seta em cada borda (estrutura e painel) para ampliar o visor; tecla B alterna as duas; com o painel oculto, o resultado atual aparece sobre o visor.

## Precisão

Volume, área e centro de gravidade são calculados pela malha de triângulos, não pela geometria exata do CAD. Faces planas, arestas retas e círculos são exatos. Erro de volume medido contra o kernel CAD (OpenCASCADE via `cadquery-ocp`):

| Precisão | Peças de teste (duto, cone, esfera) |
|---|---|
| Rápida | até 2,7% |
| Normal | até 0,2% |
| Alta | até 0,05% |

Em seis arquivos STEP de referência (CAx-IF), o erro na precisão Normal ficou entre 0,001% e 0,07%. Para valor contratual ou de fabricação, confirmar no CAD de origem.

## Limites conhecidos

- Leitura mais lenta que a de um CAD: no ambiente de teste, um STEP de 32 MB com 1.000 corpos levou cerca de 1 minuto. Arquivos de centenas de MB podem não abrir.
- A árvore com vários níveis é refeita a partir da estrutura do STEP. Se a contagem ou os nomes dos corpos não conferirem, aquele conjunto fica como lista plana (todas as peças no primeiro nível), sem afetar medidas e pesos.
- Instâncias repetidas aparecem com o nome da peça, sem o número da ocorrência (ex.: ":1", ":2").
- Não edita nem salva o modelo. Não mede distância mínima entre superfícies curvas.
- A importação de material depende de o CAD de origem gravar nome e densidade no STEP; a ligação com os corpos é feita pelo nome da peça.

## Gerar o HTML

Requer Node.js 22.

```
npm ci
npm test
npm run build
```

O arquivo sai em `dist/SATUS_Visualizador_STEP.html`. No GitHub, o fluxo `.github/workflows/build.yml` roda a cada tag `vX.Y` e publica o HTML em Releases.

## Estrutura

- `src/core.js`: núcleo de leitura e medição (roda em Web Worker): solda de vértices, arestas, classificação reta/círculo/curva, áreas, volume e CG.
- `src/app.js`: interface e visor 3D (three.js).
- `src/template.html`: página e estilos.
- `build.mjs`: empacota tudo em um único HTML.
- `assets/`: logos e fontes oficiais do kit de identidade visual.
- `test/nucleo.test.cjs`: teste automático do núcleo contra valores exatos (`exato.json`, gerado por `gerar_montagem_teste.py`) e da árvore em vários níveis (`teste_hierarquia.step`, gerado por `gerar_hierarquia_teste.py`).
- `test/e2e.mjs`: teste opcional com cliques reais no navegador (Playwright).

## Componentes de terceiros

occt-import-js e Open CASCADE Technology (LGPL 2.1), three.js e three-mesh-bvh (MIT), Figtree (SIL OFL 1.1, em `assets/OFL.txt`).

## Histórico

- v1.4.0 (08/12/2026): árvore da estrutura com todos os níveis de subconjuntos (antes, os níveis abaixo do primeiro chegavam achatados); clicar no nome de um subconjunto soma peso, volume e CG dele.
- v1.3.1 (01/12/2026): validado com STEP do Inventor 2024 (AP203); corpos que chegam sem o nome da peça (peça com sólido e esboço) passam a ser identificados pela posição na estrutura da montagem.
- v1.3 (01/12/2026): importação de material e densidade do STEP, por peça; tabela de materiais; CG ponderado pela massa.
- v1.2 (01/12/2026): pesquisa na estrutura, recolher e expandir tudo, ações de visibilidade com ícone, setas nas bordas no lugar dos botões do cabeçalho.
- v1.1 (01/12/2026): barras laterais recolhíveis e resumo do resultado sobre o visor.
- v1.0 (01/12/2026): emissão inicial.
