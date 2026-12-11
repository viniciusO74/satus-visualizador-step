# Desenvolvimento, testes e versões

## Requisitos

- Node.js 22, para o visualizador.
- Conversor: compilador C++17 (Visual Studio 2022 no Windows; g++ no Linux), CMake 3.21 ou superior e as dependências do conda-forge em `conversor/ambiente.yml` (OpenCASCADE 8.0.2 sem VTK e cpp-httplib), instaladas com micromamba ou conda.
- Python 3, só para os testes do conversor (biblioteca padrão).

## Visualizador

```
cd visualizador
npm ci
npm test          # núcleo contra valores exatos, materiais e árvore em vários níveis
npm run build     # gera dist/SATUS_Visualizador_STEP.html
```

`test/e2e.mjs` (opcional) testa cliques reais com Playwright e Chrome: `npm i -D playwright && node test/e2e.mjs`.

## Conversor

```
cd conversor
micromamba create -f ambiente.yml && micromamba activate satus-conversor
# Windows: rodar no "x64 Native Tools Command Prompt for VS 2022" e usar -DCMAKE_PREFIX_PATH=%CONDA_PREFIX%\Library
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH=$CONDA_PREFIX -DCMAKE_INSTALL_PREFIX=build/instalado
cmake --build build
cmake --install build                                # executáveis + só as DLLs que eles usam, em build/instalado
python tests/test_conversor.py build/instalado       # valores exatos, árvore, formato, serviço, memória parado
build/instalado/SATUS_Conversor_STEP --sem-bandeja --console   # serviço, para testar com o visualizador
build/instalado/satus_motor arquivo.step -q normal   # gera arquivo.satusmalha
```

O `cmake --install` copia só as bibliotecas que os executáveis carregam e, no Windows, o runtime do Visual C++ de distribuição. **Sempre compilar em Release**: o executável Debug exige DLLs de depuração (MSVCP140D, VCRUNTIME140D, ucrtbased) que só existem em máquinas com o Visual Studio. O workflow verifica isso com `dumpbin /dependents` antes de montar o pacote.

Os arquivos de teste ficam em `visualizador/test/` e são gerados por scripts (`gerar_*.py`, com OCP). **Não incluir STEP de clientes no repositório.**

## Integração contínua (GitHub Actions)

| Fluxo | Quando roda | O que faz |
|---|---|---|
| `visualizador.yml` | Push na `main` ou PR que mexa em `visualizador/`; tags `v*` | Testes, build do HTML, artifact; em tag, publica em Releases |
| `conversor.yml` | Push na `main` ou PR que mexa em `conversor/` ou `visualizador/`; tags `conversor-v*` | Compila e testa no Linux e no Windows; gera o pacote zip; **instala o pacote num Windows**, testa `/estado`, uma conversão e a memória do serviço, e desinstala; em tag, publica em Releases |

## Versões

Versionamento semântico (MAJOR.MINOR.PATCH), separado por parte:

| Parte | Onde mudar a versão | Tag |
|---|---|---|
| Visualizador | `visualizador/package.json` e `APP` em `visualizador/src/app.js` | `vX.Y.Z` |
| Conversor | `conversor/src/versao.hpp` (`SATUS_VERSAO` e `SATUS_VERSAO_RC`) e `project(... VERSION)` em `conversor/CMakeLists.txt` | `conversor-vX.Y.Z` |
| Formato da malha | `SATUS_FORMATO_MALHA` em `versao.hpp` e verificação em `core.js` | (ver FORMATO_MALHA.md) |

Para publicar uma versão:
1. Atualize a versão e o [CHANGELOG](../CHANGELOG.md).
2. Faça o commit na `main`.
3. Crie a release pelo GitHub (Releases > Draft a new release > nova tag). O Actions anexa os arquivos.

## Rotina de manutenção

- **Dependências:** atualizar o OpenCASCADE (`ambiente.yml`) e o `occt-import-js` só com motivo (correção ou desempenho), rodando os testes dos dois lados. As versões estão fixas de propósito. Manter a variante `novtk` do OpenCASCADE: a outra traz cerca de 300 MB de bibliotecas VTK.
- **Ao mudar a lógica de medição:** os testes comparam com os valores exatos do kernel (`exato.json`) e têm tolerâncias; não afrouxar sem registrar o motivo.
- **Alterações:** em branch própria com pull request (modelo em `.github/pull_request_template.md`). A `main` deve sempre gerar pacote verde no Actions.

## Configurações recomendadas no GitHub

Só o dono pode fazer estas configurações, em Settings:
- Branches > proteção da `main`: exigir pull request e as verificações "Visualizador" e "Conversor".
- Collaborators: adicionar o Abilio como mantenedor quando a responsabilidade passar a ele. Atualizar `.github/CODEOWNERS` com o usuário dele.
