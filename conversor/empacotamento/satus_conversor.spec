# PyInstaller: gera a pasta "SATUS_Conversor_STEP" (executável + bibliotecas).
# Uso (na pasta conversor/): pyinstaller empacotamento/satus_conversor.spec --noconfirm
# Formato "pasta" (onedir), e não arquivo único: abre mais rápido e o antivírus implica menos.
import os
from PyInstaller.utils.hooks import collect_dynamic_libs

raiz = os.path.abspath(os.path.join(SPECPATH, '..'))   # pasta conversor/
icone = os.path.join(raiz, 'satus_conversor', 'satus.ico')

a = Analysis(
    [os.path.join(raiz, 'iniciar.py')],
    pathex=[raiz],
    binaries=collect_dynamic_libs('OCP'),
    datas=[(icone, '.')],
    hiddenimports=['pystray._win32', 'PIL.Image'],
    excludes=['matplotlib', 'tkinter', 'vtk', 'IPython', 'pytest'],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz, a.scripts, [],
    exclude_binaries=True,
    name='SATUS_Conversor_STEP',
    icon=icone,
    console=False,            # sem janela de console: roda com ícone na bandeja
    version=os.path.join(SPECPATH, 'versao_windows.txt') if os.name == 'nt' else None,
)
coll = COLLECT(exe, a.binaries, a.datas, name='SATUS_Conversor_STEP')
