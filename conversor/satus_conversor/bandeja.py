"""Ícone na área de notificação do Windows (perto do relógio), com o estado do conversor e a opção Sair."""
from __future__ import annotations

import os
import subprocess
import sys
import threading
from pathlib import Path

from . import NOME, __version__


def _icone():
    from PIL import Image
    base = Path(getattr(sys, '_MEIPASS', Path(__file__).parent))
    for p in (base / 'satus.ico', Path(__file__).parent / 'satus.ico'):
        if p.exists():
            return Image.open(p)
    return Image.new('RGB', (64, 64), (111, 130, 89))


def executar(servidor, pasta_registros: Path):
    """Roda o serviço em segundo plano e o ícone na thread principal. Sem pystray, roda só o serviço."""
    t = threading.Thread(target=servidor.serve_forever, name='servico', daemon=True)
    t.start()
    try:
        import pystray
    except Exception:
        t.join()
        return

    porta = servidor.server_address[1]

    def abrir_registros(icone, item):
        if os.name == 'nt':
            os.startfile(str(pasta_registros))   # noqa: S606 (pasta local do próprio programa)
        else:
            subprocess.Popen(['xdg-open', str(pasta_registros)])

    def sair(icone, item):
        icone.stop()
        servidor.shutdown()

    menu = pystray.Menu(
        pystray.MenuItem(f'{NOME} {__version__}', None, enabled=False),
        pystray.MenuItem(f'Ativo nesta máquina (porta {porta})', None, enabled=False),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem('Abrir pasta de registros', abrir_registros),
        pystray.MenuItem('Sair', sair),
    )
    pystray.Icon('satus_conversor', _icone(), f'{NOME} {__version__}', menu).run()
