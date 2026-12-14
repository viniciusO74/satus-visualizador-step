# Formato da malha SATUS (`.satusmalha`), versão 1

Arquivo binário com a geometria pronta para o visualizador: triângulos por face, árvore da montagem, cores e propriedades exatas.

Uso:
- Hoje: resposta do conversor local ao visualizador.
- Previsto: arquivo hospedado para o Atlas e para a visualização pelo cliente (sem o STEP).

Gravação: `conversor/src/conversao.cpp`. Leitura: `visualizador/src/core.js` (`lerMalhaSatus`) e `conversor/tests/test_conversor.py` (`ler_malha`).

## Estrutura

| Posição | Tamanho | Conteúdo |
|---|---|---|
| 0 | 8 bytes | Assinatura ASCII `SATUSMSH` |
| 8 | uint32 LE | Versão do formato (`1`) |
| 12 | uint32 LE | Tamanho N do cabeçalho JSON |
| 16 | N bytes | Cabeçalho JSON em UTF-8, completado com espaços até N múltiplo de 4 |
| 16+N | resto | Blocos binários little-endian, referenciados no cabeçalho por `[deslocamento, tamanho]`, contados a partir de 16+N |

## Cabeçalho JSON

```json
{
  "formato": "satus-malha", "versao": 1, "gerador": "SATUS Conversor STEP 2.2.0",
  "unidade": "mm", "qualidade": "normal",   // alta | normal | leve | muito_leve
  "etapas": true,                            // só na resposta em etapas: medidas na 2a parte (SATUSMED)
  "raiz": { "name": "", "meshes": [], "children": [ { "name": "CONJ_A", "meshes": [0, 1], "children": [] } ] },
  "malhas": [
    {
      "nome": "PECA_A1", "cor": [0.6, 0.6, 0.65],
      "pos": [0, 5376], "idx": [5376, 5328], "fIni": [10704, 40], "fFim": [10744, 40],
      "fArea": [10784, 80], "fCor": { "3": [1, 0, 0] },
      "exato": { "volume": 1000000.0, "area": 60000.0, "cg": [50, 50, 50], "solido": true }
    }
  ],
  "tempos": { "leitura": 3.6, "transferencia": 6.3, "malha": 7.3, "extracao": 2.0, "montagem": 0.0, "gravacao": 0.0, "total": 19.3 }
}
```

| Campo | Significado |
|---|---|
| `raiz` | Árvore completa. `meshes` são índices em `malhas`; os nomes são os das peças e conjuntos (PRODUCT do STEP). |
| `nome`, `cor` | Nome da peça; cor RGB linear de 0 a 1, ou `null`. |
| `pos` | float32 × 3 por vértice, em mm, já na posição da montagem. |
| `idx` | uint32 × 3 por triângulo, com índices em `pos`. Orientação para fora do sólido. |
| `fIni`, `fFim` | uint32 por face: primeiro e último triângulo da face (inclusive). Os triângulos de uma face são contíguos. |
| `fArea` | float64 por face: área exata (kernel CAD), em mm². Opcional. |
| `fCor` | Cor por face (índice da face → RGB), só quando o CAD gravou. Opcional. |
| `exato` | Volume (mm³), área (mm²) e CG (mm) exatos do corpo; `solido` = corpo fechado. Opcional. |

## Resposta em etapas (conversor 2.2, `POST /converter?...&etapas=1` ou `satus_motor --etapas`)

A resposta traz duas partes em sequência:

1. A malha SATUS acima, com `"etapas": true` e **sem** `fArea` e `exato`. O tamanho dela é `16 + N + maior (deslocamento + tamanho)` dos blocos: assim o visualizador sabe onde ela termina e já mostra o modelo.
2. As medidas exatas, calculadas depois:

| Posição | Tamanho | Conteúdo |
|---|---|---|
| 0 | 8 bytes | Assinatura ASCII `SATUSMED` |
| 8 | uint32 LE | Versão (`1`) |
| 12 | uint32 LE | Tamanho N do cabeçalho JSON (múltiplo de 4) |
| 16 | N bytes | `{"formato":"satus-medidas","versao":1,"malhas":[{"volume","area","cg","solido","fArea":[desl, tam]}, ...],"tempos":{...}}`, na mesma ordem das malhas da 1a parte |
| 16+N | resto | float64 por face (área exata, mm²), blocos referenciados por `fArea` |

Se a 2a parte não chegar (conversão interrompida ou falha no cálculo), o visualizador usa as medidas da malha e avisa.

## Regras de compatibilidade

- Campo novo e opcional: a versão continua 1, e os leitores ignoram o que não conhecem.
- Mudança que quebra leitura antiga (blocos, tipos, significado): a versão sobe para 2. O visualizador recusa versões que não conhece e pede atualização.
- Para hospedar o arquivo (Atlas ou cliente), a compressão deve ser feita no transporte (gzip ou br do servidor), sem mudar o formato.
