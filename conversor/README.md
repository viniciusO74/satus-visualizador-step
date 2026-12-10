# SATUS Conversor STEP

Programa para Windows que roda em segundo plano, com o ícone SATUS perto do relógio. Converte STEP em malha para o [visualizador](../visualizador/), usando OpenCASCADE nativo em vários núcleos.

- **Rapidez:** no teste com 41 MB e 1.000 peças, 27 s contra 83 s só no navegador.
- **Medidas exatas:** volume, área, área de cada face e centro de gravidade vêm do kernel CAD.
- **Árvore completa:** todos os níveis de subconjuntos, com nomes e cores.
- **Segurança:** atende só o próprio computador (`127.0.0.1:47812`) e só o visualizador; nenhum arquivo sai da máquina.

Instalação: [docs/INSTALACAO.md](../docs/INSTALACAO.md). Funcionamento: [docs/ARQUITETURA.md](../docs/ARQUITETURA.md). Formato de saída: [docs/FORMATO_MALHA.md](../docs/FORMATO_MALHA.md).

## Linha de comando

```
SATUS_Conversor_STEP.exe                         serviço com ícone na bandeja (padrão)
SATUS_Conversor_STEP.exe servir [--porta N]      só o serviço
SATUS_Conversor_STEP.exe converter ARQ.step [-o SAIDA.satusmalha] [-q rapida|normal|alta]
SATUS_Conversor_STEP.exe versao
```

Em desenvolvimento, troque `SATUS_Conversor_STEP.exe` por `python iniciar.py`.

## Estrutura

```
satus_conversor/   conversao.py, formato.py, servico.py, bandeja.py, __main__.py, satus.ico
tests/             testes (python -m unittest discover -s tests -v)
empacotamento/     PyInstaller (.spec, versão do executável) e instalador (instalar/desinstalar .cmd/.ps1, LEIA-ME)
iniciar.py         ponto de entrada
```

Componentes de terceiros: Open CASCADE Technology (LGPL 2.1) via cadquery-ocp (Apache 2.0), VTK (BSD), NumPy (BSD), pystray (LGPL 3), Pillow (MIT-CMU).
