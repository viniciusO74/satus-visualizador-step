# SATUS Visualizador STEP

Ferramenta interna da SATUS para abrir arquivos STEP, medir distâncias, arestas, áreas e ângulos e calcular o peso por material. Tem duas partes:

| Parte | O que é | Versão |
|---|---|---|
| [`visualizador/`](visualizador/) | Visualizador em **HTML único** (cerca de 11 MB): abre no Edge ou Chrome, sem internet. | 1.7.1 |
| [`conversor/`](conversor/) | **SATUS Conversor STEP**: programa para Windows (C++) que roda em segundo plano e converte o STEP com OpenCASCADE nativo, em vários núcleos. Cerca de 50 MB instalados e 13 MB de memória parado. O visualizador usa o conversor quando ele está ativo na máquina. | 2.2.0 |

Com o conversor, volume, área e centro de gravidade vêm exatos do kernel CAD, e os arquivos grandes abrem bem mais rápido: um layout real de 216 MB com 30.185 corpos abriu em 157 s (ambiente de teste com 2 núcleos). O visor desenha tudo em poucos pedidos à placa de vídeo, para girar e dar zoom sem travar. A precisão da malha se ajusta ao tamanho do arquivo. Sem o conversor, o visualizador funciona como antes.

O arquivo nunca sai do computador: o conversor atende só o próprio computador (`127.0.0.1`).

## Documentação

- [Instalação nas máquinas](docs/INSTALACAO.md), para quem instala e dá suporte
- [Arquitetura](docs/ARQUITETURA.md): como as partes conversam
- [Formato da malha SATUS](docs/FORMATO_MALHA.md), também a base para o Atlas e o acesso do cliente
- [Desenvolvimento e versões](docs/DESENVOLVIMENTO.md): gerar, testar, publicar
- [Decisões](docs/DECISOES.md): o que foi decidido e por quê
- [Histórico de versões](CHANGELOG.md)

## Uso rápido

1. Instale o pacote `SATUS_Conversor_STEP_vX.Y.Z.zip` (ver [Instalação](docs/INSTALACAO.md)).
2. Abra **SATUS Visualizador STEP** no Menu Iniciar > SATUS. Abaixo de "Precisão da malha" deve aparecer "Conversor local ativo".
3. Abra ou arraste o arquivo STEP para o visor.

## Estrutura do repositório

```
visualizador/   HTML único: interface (three.js), núcleo de medição, testes, build (Node.js 22)
conversor/      SATUS Conversor STEP: C++17 + OpenCASCADE 8 (conda-forge, sem VTK), serviço local, instalador
docs/           documentação
.github/        GitHub Actions (testes e pacotes) e modelos de issue e pull request
```

## Responsáveis

Vinícius Oliveira (Diretor), responsável pelo produto. Manutenção técnica a ser transferida para Abilio (TI/SGI), ver [Desenvolvimento](docs/DESENVOLVIMENTO.md).

Uso interno da SATUS. Não incluir arquivos STEP de clientes no repositório.
