# SATUS Conversor STEP

Programa para Windows que roda em segundo plano, com o ícone SATUS perto do relógio. Converte STEP em malha para o [visualizador](../visualizador/), com OpenCASCADE nativo em vários núcleos. Escrito em C++.

- **Rapidez:** um layout real de 216 MB com 30.185 corpos converte em cerca de 111 s (ambiente de teste com 2 núcleos); no teste com 41 MB e 1.000 peças, abriu em 23 s, contra 87 s só no navegador.
- **Medidas exatas:** volume, área, área de cada face e centro de gravidade vêm do kernel CAD.
- **Árvore completa:** todos os níveis de subconjuntos, com nomes e cores.
- **Leve:**
  - cerca de 50 MB instalados;
  - parado, o serviço usa cerca de 13 MB de memória;
  - a conversão roda num processo separado (`satus_motor`), que devolve toda a memória ao terminar;
  - nada é gravado em disco durante a conversão.
- **Seguro:** atende só o próprio computador (`127.0.0.1:47812`) e só o visualizador; nenhum arquivo sai da máquina.

Instalação: [docs/INSTALACAO.md](../docs/INSTALACAO.md). Funcionamento: [docs/ARQUITETURA.md](../docs/ARQUITETURA.md). Formato de saída: [docs/FORMATO_MALHA.md](../docs/FORMATO_MALHA.md). Compilação: [docs/DESENVOLVIMENTO.md](../docs/DESENVOLVIMENTO.md).

## Executáveis

| Arquivo | Função |
|---|---|
| `SATUS_Conversor_STEP.exe` | Serviço com ícone na bandeja: `[--porta N] [--sem-bandeja] [--console]`. Não carrega o OpenCASCADE. |
| `satus_motor.exe` | Conversão de um arquivo: `satus_motor ENTRADA.step [SAIDA.satusmalha] [-q alta\|normal\|leve\|muito_leve]`. Com `satus_motor - -`, lê o STEP da entrada padrão e grava a malha na saída padrão (modo usado pelo serviço, sem arquivos temporários). O progresso vai para a saída de erro. Também serve para uso direto no prompt de comando. |

## Estrutura

```
src/conversao.cpp   leitura XCAF, malha paralela, medidas exatas (BRepGProp), gravação do formato SATUSMSH
src/motor.cpp       satus_motor: linha de comando, progresso na saída padrão
src/servico.cpp     SATUS_Conversor_STEP: HTTP local (cpp-httplib), origem permitida, fila de uma conversão
src/processo.cpp    execução do motor como processo filho (Windows e Linux)
src/bandeja.cpp     ícone na área de notificação (Windows)
src/registro.cpp    registro em %LOCALAPPDATA%\SATUS\ConversorSTEP\conversor.log
recursos/           ícone SATUS e informações de versão dos executáveis
tests/              testes (Python, só biblioteca padrão)
empacotamento/      instalador por usuário (instalar/desinstalar .cmd/.ps1, LEIA-ME)
ambiente.yml        dependências de compilação (conda-forge), com versões fixas
```

Componentes de terceiros: Open CASCADE Technology 8.0 (LGPL 2.1 com exceção), cpp-httplib (MIT), FreeImage e FreeType (bibliotecas usadas pelo OpenCASCADE, distribuídas pelo conda-forge).
