"""Formato binário da malha SATUS (.satusmalha), versão 1. Especificação em docs/FORMATO_MALHA.md.

    0   8 bytes  assinatura b'SATUSMSH'
    8   uint32   versão do formato (1)
    12  uint32   tamanho do cabeçalho JSON em bytes (N)
    16  N bytes  cabeçalho JSON em UTF-8, completado com espaços até múltiplo de 4
    ... blocos binários (little-endian), na ordem e nos deslocamentos indicados no cabeçalho
"""
from __future__ import annotations

import json
import struct

import numpy as np

ASSINATURA = b'SATUSMSH'
VERSAO = 1


def gravar(res: dict, gerador: str, extra: dict | None = None) -> bytes:
    blocos, malhas, ofs = [], [], 0

    def bloco(arr: np.ndarray) -> list:
        nonlocal ofs
        b = np.ascontiguousarray(arr).tobytes()
        blocos.append(b)
        ini = ofs
        ofs += len(b)
        return [ini, len(b)]

    for m in res['malhas']:
        nf = len(m['faces'])
        f_ini = np.fromiter((f[0] for f in m['faces']), dtype=np.uint32, count=nf)
        f_fim = np.fromiter((f[1] for f in m['faces']), dtype=np.uint32, count=nf)
        cores = {i: f[2] for i, f in enumerate(m['faces']) if f[2] is not None}
        ex = m.get('exato')
        reg = {
            'nome': m['nome'], 'cor': m['cor'],
            'pos': bloco(m['pos'].astype('<f4')), 'idx': bloco(m['idx'].astype('<u4')),
            'fIni': bloco(f_ini.astype('<u4')), 'fFim': bloco(f_fim.astype('<u4')),
        }
        if cores:
            reg['fCor'] = {str(k): v for k, v in cores.items()}
        if ex:
            reg['exato'] = {'volume': ex['volume'], 'area': ex['area'], 'cg': ex['cg'], 'solido': ex['solido']}
            if ex.get('fArea') is not None:
                reg['fArea'] = bloco(np.asarray(ex['fArea'], dtype='<f8'))
        malhas.append(reg)

    cab = {'formato': 'satus-malha', 'versao': VERSAO, 'gerador': gerador, 'unidade': 'mm',
           'qualidade': res.get('qualidade'), 'raiz': res['raiz'], 'malhas': malhas,
           'tempos': {k: round(v, 3) for k, v in res.get('tempos', {}).items()}}
    if extra:
        cab.update(extra)
    js = json.dumps(cab, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    return b''.join([ASSINATURA, struct.pack('<II', VERSAO, len(js)), js] + blocos)


def ler(dados: bytes) -> dict:
    """Leitura (para testes e ferramentas): devolve o cabeçalho com os blocos como arrays numpy."""
    if dados[:8] != ASSINATURA:
        raise ValueError('Arquivo não é uma malha SATUS.')
    versao, n = struct.unpack('<II', dados[8:16])
    if versao != VERSAO:
        raise ValueError(f'Versão de formato não suportada: {versao}')
    cab = json.loads(dados[16:16 + n].decode('utf-8'))
    base = 16 + n
    tipos = {'pos': '<f4', 'idx': '<u4', 'fIni': '<u4', 'fFim': '<u4', 'fArea': '<f8'}
    for m in cab['malhas']:
        for k, t in tipos.items():
            if k in m:
                ini, tam = m[k]
                m[k] = np.frombuffer(dados, dtype=t, count=tam // np.dtype(t).itemsize, offset=base + ini)
    return cab
