# SATUS Visualizador STEP (HTML)

Visualizador em arquivo HTML único (cerca de 11 MB, com leitor STEP, logo, fonte Figtree e ícone embutidos). Abre no Edge ou Chrome, sem internet. Lê STEP (.step, .stp), IGES e BREP.

Quando o [SATUS Conversor STEP](../conversor/) está ativo na máquina, os STEP são convertidos por ele: abrem mais rápido e vêm com medidas exatas. Sem o conversor, a leitura é feita no próprio navegador.

## O que faz

- Estrutura da montagem em árvore com todos os níveis de subconjuntos (como no CAD), com pesquisa
- Precisão da malha automática pelo tamanho do arquivo (Normal, Leve, Muito leve) e botão "Refinar malha"
- Desenho agrupado: montagens com dezenas de milhares de corpos giram e dão zoom sem travar por nome, recolher e expandir tudo, mostrar, ocultar e isolar.
- Vistas padrão, enquadrar, ortogonal ou perspectiva, arestas, transparência, eixo vertical Y ou Z, tema claro e escuro.
- **Corpo**: volume, peso, área de superfície, centro de gravidade e caixa envolvente, do modelo inteiro ou da seleção.
- **Distância**: entre vértices, pontos médios, centros de círculo e faces planas (perpendicular).
- **Aresta**: comprimento, com raio, diâmetro e ângulo em círculos e arcos; soma de várias arestas.
- **Área**: área e perímetro de faces; soma de várias faces.
- **Ângulo**: entre arestas retas e faces planas.
- Peso por corpo com o material e a densidade gravados no STEP (propriedade `material property` por peça); corpos sem material usam a densidade padrão informada. Tabela de materiais por escopo e CG ponderado pela massa.
- Barras laterais recolhíveis pela seta em cada borda (estrutura e painel) para ampliar o visor; tecla B alterna as duas; com o painel oculto, o resultado atual aparece sobre o visor.

## Precisão

Com o **SATUS Conversor STEP** ativo na máquina, volume, área de superfície, área de cada face e centro de gravidade vêm **exatos** do kernel CAD; distâncias, arestas e ângulos continuam pela malha.

Sem o conversor (leitura no navegador), volume, área e centro de gravidade são calculados pela malha de triângulos, não pela geometria exata do CAD. Faces planas, arestas retas e círculos são exatos. Erro de volume medido contra o kernel CAD (OpenCASCADE via `cadquery-ocp`):

| Precisão | Peças de teste (duto, cone, esfera) |
|---|---|
| Rápida | até 2,7% |
| Normal | até 0,2% |
| Alta | até 0,05% |

Em seis arquivos STEP de referência (CAx-IF), o erro na precisão Normal ficou entre 0,001% e 0,07%. Para valor contratual ou de fabricação, confirmar no CAD de origem.

## Limites conhecidos

- Sem o conversor, a leitura é lenta: no ambiente de teste, um STEP de 41 MB com 1.000 corpos levou 83 s no navegador e 27 s com o conversor. Arquivos de centenas de MB podem não abrir no navegador.
- Na leitura pelo navegador, a árvore com vários níveis é refeita a partir da estrutura do STEP (com o conversor, ela já vem completa). Se a contagem ou os nomes dos corpos não conferirem, aquele conjunto fica como lista plana (todas as peças no primeiro nível), sem afetar medidas e pesos.
- Instâncias repetidas aparecem com o nome da peça, sem o número da ocorrência (ex.: ":1", ":2").
- Não edita nem salva o modelo. Não mede distância mínima entre superfícies curvas.
- A importação de material depende de o CAD de origem gravar nome e densidade no STEP; a ligação com os corpos é feita pelo nome da peça.

## Gerar e testar

```
npm ci
npm test
npm run build      # dist/SATUS_Visualizador_STEP.html
```

Detalhes em [docs/DESENVOLVIMENTO.md](../docs/DESENVOLVIMENTO.md). Identidade visual: kit `SATUS_SGI/EDITÁVEIS/_APOIO/IDENTIDADE_VISUAL` e Manual de Marca STS-SG-MN-003, seção 11 "Aplicações digitais".
