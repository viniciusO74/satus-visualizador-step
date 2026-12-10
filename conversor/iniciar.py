"""Ponto de entrada do executável (PyInstaller) e da execução direta: python iniciar.py [comando]."""
import sys

from satus_conversor.__main__ import main

if __name__ == '__main__':
    sys.exit(main())
