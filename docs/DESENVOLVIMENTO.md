# Desenvolvimento, testes e versões

## Requisitos

- Node.js 22, para o visualizador.
- Python 3.13, para o conversor. No Windows, para gerar o executável, também o PyInstaller (já em `requirements-dev.txt`).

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
pip install -r requirements-dev.txt
python -m unittest discover -s tests -v              # valores exatos, árvore, formato, serviço
python iniciar.py servir                             # serviço sem ícone, para testar com o visualizador
python iniciar.py converter arquivo.step -q normal   # gera arquivo.satusmalha
pyinstaller empacotamento/satus_conversor.spec --noconfirm   # no Windows: gera dist/SATUS_Conversor_STEP
```

Os arquivos de teste ficam em `visualizador/test/` e são gerados por scripts (`gerar_*.py`, com OCP). **Não incluir STEP de clientes no repositório.**

## Integração contínua (GitHub Actions)

| Fluxo | Quando roda | O que faz |
|---|---|---|
| `visualizador.yml` | Push na `main` ou PR que mexa em `visualizador/`; tags `v*` | Testes, build do HTML, artifact; em tag, publica em Releases |
| `conversor.yml` | Push na `main` ou PR que mexa em `conversor/` ou `visualizador/`; tags `conversor-v*` | Testes no Linux e no Windows; gera o executável e o pacote zip; **instala o pacote num Windows**, testa `/estado` e uma conversão, e desinstala; em tag, publica em Releases |

## Versões

Versionamento semântico (MAJOR.MINOR.PATCH), separado por parte:

| Parte | Onde mudar a versão | Tag |
|---|---|---|
| Visualizador | `visualizador/package.json` e `APP` em `visualizador/src/app.js` | `vX.Y.Z` |
| Conversor | `conversor/satus_conversor/__init__.py` e `conversor/empacotamento/versao_windows.txt` | `conversor-vX.Y.Z` |
| Formato da malha | `VERSAO` em `formato.py` e verificação em `core.js` | (ver FORMATO_MALHA.md) |

Para publicar uma versão:
1. Atualize a versão e o [CHANGELOG](../CHANGELOG.md).
2. Faça o commit na `main`.
3. Crie a release pelo GitHub (Releases > Draft a new release > nova tag). O Actions anexa os arquivos.

## Rotina de manutenção

- **Dependências:** atualizar `cadquery-ocp` e `occt-import-js` só com motivo (correção ou desempenho), rodando os testes dos dois lados. As versões estão fixas de propósito.
- **Ao mudar a lógica de medição:** os testes comparam com os valores exatos do kernel (`exato.json`) e têm tolerâncias; não afrouxar sem registrar o motivo.
- **Alterações:** em branch própria com pull request (modelo em `.github/pull_request_template.md`). A `main` deve sempre gerar pacote verde no Actions.

## Configurações recomendadas no GitHub

Só o dono pode fazer estas configurações, em Settings:
- Branches > proteção da `main`: exigir pull request e as verificações "Visualizador" e "Conversor".
- Collaborators: adicionar o Abilio como mantenedor quando a responsabilidade passar a ele. Atualizar `.github/CODEOWNERS` com o usuário dele.
