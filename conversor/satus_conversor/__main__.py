"""Linha de comando do SATUS Conversor STEP.

    satus-conversor                       inicia o serviço com ícone na bandeja (padrão)
    satus-conversor servir [--porta N]    inicia só o serviço, sem ícone
    satus-conversor converter ARQ.step [-o SAIDA.satusmalha] [-q normal]
    satus-conversor versao
"""
from __future__ import annotations

import argparse
import logging
import os
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path

from . import NOME, PORTA_PADRAO, __version__


def pasta_dados() -> Path:
    base = os.environ.get('LOCALAPPDATA') or str(Path.home() / '.local' / 'share')
    p = Path(base) / 'SATUS' / 'ConversorSTEP'
    p.mkdir(parents=True, exist_ok=True)
    return p


def configurar_registro(console: bool):
    log = logging.getLogger('satus_conversor')
    log.setLevel(logging.INFO)
    fmt = logging.Formatter('%(asctime)s %(levelname)s %(message)s')
    arq = RotatingFileHandler(pasta_dados() / 'conversor.log', maxBytes=2_000_000, backupCount=3, encoding='utf-8')
    arq.setFormatter(fmt)
    log.addHandler(arq)
    if console and sys.stderr is not None:
        h = logging.StreamHandler()
        h.setFormatter(fmt)
        log.addHandler(h)
    return log


def main(argv=None):
    ap = argparse.ArgumentParser(prog='satus-conversor', description=NOME)
    sub = ap.add_subparsers(dest='cmd')
    s = sub.add_parser('servir', help='inicia só o serviço local, sem ícone')
    s.add_argument('--porta', type=int, default=PORTA_PADRAO)
    b = sub.add_parser('bandeja', help='inicia o serviço com ícone na bandeja (padrão)')
    b.add_argument('--porta', type=int, default=PORTA_PADRAO)
    c = sub.add_parser('converter', help='converte um STEP em arquivo de malha')
    c.add_argument('arquivo')
    c.add_argument('-o', '--saida')
    c.add_argument('-q', '--qualidade', default='normal', choices=['rapida', 'normal', 'alta'])
    sub.add_parser('versao', help='mostra a versão')
    a = ap.parse_args(argv)
    cmd = a.cmd or 'bandeja'

    if cmd == 'versao':
        print(f'{NOME} {__version__}')
        return 0
    if cmd == 'converter':
        configurar_registro(True)
        from .conversao import converter
        from .formato import gravar
        res = converter(a.arquivo, a.qualidade, lambda t, f: print(f'{f * 100:5.1f}%  {t}', file=sys.stderr))
        saida = Path(a.saida or Path(a.arquivo).with_suffix('.satusmalha'))
        saida.write_bytes(gravar(res, f'{NOME} {__version__}', {'origem': Path(a.arquivo).name}))
        t = res['tempos']
        print(f'{saida}: {len(res["malhas"])} corpos em {t["total"]:.1f} s', file=sys.stderr)
        return 0

    log = configurar_registro(cmd == 'servir')
    from .servico import criar_servidor
    porta = getattr(a, 'porta', PORTA_PADRAO)
    try:
        srv = criar_servidor(porta)
    except OSError:
        log.error('Porta %d ocupada: o conversor já está aberto ou outro programa usa a porta.', porta)
        return 1
    log.info('%s %s ativo em http://127.0.0.1:%d', NOME, __version__, porta)
    if cmd == 'servir':
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            pass
        return 0
    from .bandeja import executar
    executar(srv, pasta_dados())
    return 0


if __name__ == '__main__':
    sys.exit(main())
