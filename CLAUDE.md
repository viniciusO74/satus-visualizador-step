# SATUS Visualizador STEP: contexto para o Claude

Leia este arquivo antes de alterar o projeto. Ele resume decisões, estado atual e pendências até 08/12/2026.

## O que é

Visualizador de arquivos STEP de uso interno da SATUS, em **HTML único** (cerca de 11 MB): abre no Edge ou Chrome, sem instalação e sem internet. Responsável: Vinícius Oliveira (Diretor). Versão atual: **v1.3.1** (01/12/2026).

- Repositório oficial: `viniciusO74/satus-visualizador-step` (privado, branch `main`).
- Cópia de trabalho: `L:\Drives compartilhados\SATUS_DIREÇÃO\ESTUDOS\2026-12_VISUALIZADOR-STEP` (Drive compartilhado SATUS_DIREÇÃO).
- Identidade visual: kit em `L:\Drives compartilhados\SATUS_SGI\EDITÁVEIS\_APOIO\IDENTIDADE_VISUAL` e Manual de Marca STS-SG-MN-003, seção 11 "Aplicações digitais". Mesmo padrão da SATUS Calculadora Técnica (`viniciusO74/satus-calculadora-tecnica`).

## Decisões tomadas pelo usuário

- Formato HTML local leve (medidas pela malha), no lugar de Python compilado com kernel exato. O usuário aceitou a perda de precisão em superfícies curvas.
- Peso por corpo com **material e densidade importados do STEP**. A densidade única foi descartada; ela só vale como "densidade padrão" para corpos sem material.
- Interface: barras laterais recolhíveis por **seta nas bordas** (sem botões no cabeçalho); pesquisa na estrutura; botão Recolher/Expandir tudo; ações Mostrar tudo, Ocultar seleção e Isolar seleção como botões com ícone.
- Código em GitHub privado com build automático (GitHub Actions).
- Acesso online do cliente: **não alterar o programa por enquanto** (ver Pendências).

## Arquitetura

- `src/core.js`: núcleo, roda em Web Worker. Lê STEP/IGES/BREP com occt-import-js (OpenCASCADE em WASM); solda vértices; extrai arestas vivas e as classifica (reta, círculo/arco, curva); calcula área, volume e CG por corpo e área e perímetro por face; lê materiais e densidades do texto do STEP (`lerMateriais`).
- `src/app.js`: interface e visor 3D (three.js, three-mesh-bvh com `indirect: true`, pois a ordem dos triângulos define a face). Modos Corpo, Distância, Aresta, Área e Ângulo.
- `src/template.html`: página e estilos (tokens do Manual de Marca).
- `build.mjs`: empacota tudo (WASM, núcleo, fontes, logos) em `dist/SATUS_Visualizador_STEP.html`.
- `assets/`: logos e fontes oficiais do kit.

## Leitura de materiais (validada com STEP do Inventor 2024, AP203)

- O Inventor grava, por peça, `PROPERTY_DEFINITION('material property','material name'|'density of part', #PRODUCT_DEFINITION)`, com densidade em g/cm³ e unidade derivada declarada.
- A ligação material → corpo é feita pelo nome da peça (PRODUCT). Peças exportadas com sólido e esboço chegam com o nome "SOLID"; elas são localizadas pela posição na estrutura (NEXT_ASSEMBLY_USAGE_OCCURRENCE e contagem de sólidos por peça).
- Caso real (conjunto C126015-C051001, 343 corpos): 339 P265GH e 4 HARDOX 450, todos a 7.850 kg/m³, total de 5.806,2 kg. **Pendente:** o usuário comparar esse total com a massa do Inventor.
- Peças sem sólido (skeleton, layout) podem ter material "Genérico" (1.000 kg/m³) ou densidade zero; não entram no peso.

## Precisão medida (erro de volume contra o kernel exato)

- Peças de teste: Rápida até 2,7%, Normal até 0,2%, Alta até 0,05%.
- Seis arquivos CAx-IF de referência: de 0,001% a 0,07% na precisão Normal.
- Faces planas, arestas retas e círculos: exatos.

## Gerar e testar

Requer Node.js 22.

```
npm ci
npm test          # núcleo contra valores exatos e leitura de materiais
npm run build     # gera dist/SATUS_Visualizador_STEP.html
```

`test/e2e.mjs` é opcional: testa os cliques reais com Playwright e Chrome.

## Pendências

1. **Release v1.3.1 no GitHub:** a tag não foi enviada. Criar a release `v1.3.1` pela interface do GitHub; o fluxo `build.yml` anexa o HTML.
2. **Árvore com vários níveis:** a biblioteca achata subconjuntos abaixo do primeiro nível (ex.: C126015-C01001 contém C01002, C01003 e C01005). É possível reconstruir pela estrutura lida em `lerMateriais`. Aguarda decisão do usuário.
3. **Acesso online do cliente (aguarda liberação; não implementar sem pedido):**
   - O cliente só visualiza e mede; o STEP continua indo pelo SharePoint.
   - Hospedar só a **malha convertida** (não o STEP) no Cloudflare R2, em link não listado (nome longo e aleatório), de preferência em subdomínio da SATUS ligado ao bucket.
   - Falta: modo "abrir por link" no visualizador, formato de malha convertida e script local que converte, envia ao R2 (API compatível com S3) e devolve o link.
   - Informações necessárias do usuário: nome do bucket e endereço público.
4. Testar em Windows: arrastar o arquivo para o visor e o botão Copiar ainda não foram verificados na máquina do usuário.

## Regras do usuário que valem aqui

- Respostas curtas, em tópicos, em português; sistema métrico.
- Nunca criar arquivo em pasta não indicada por ele.
- Ao revisar código que ele vai trocar, entregar o arquivo inteiro.
- Não incluir arquivos STEP de clientes no repositório.
