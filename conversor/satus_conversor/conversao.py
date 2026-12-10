"""Conversão STEP -> malha SATUS, com OpenCASCADE nativo (OCP).

Saída equivalente à da biblioteca do navegador (occt-import-js), para reaproveitar o núcleo
do visualizador (arestas, áreas de face, materiais), com três diferenças:
- a árvore vem completa, com todos os níveis de subconjuntos;
- volume, área e centro de gravidade de cada corpo vêm exatos do kernel (não da malha);
- a área de cada face vem exata do kernel.
"""
from __future__ import annotations

import os
import tempfile
import time
from dataclasses import dataclass, field

import numpy as np
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepGProp import BRepGProp
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.Bnd import Bnd_Box
from OCP.GProp import GProp_GProps
from OCP.IFSelect import IFSelect_RetDone
from OCP.Interface import Interface_Static
from OCP.OCP.collections import Sequence_TDF_Label
from OCP.Quantity import Quantity_Color
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TCollection import TCollection_AsciiString, TCollection_ExtendedString
from OCP.TDataStd import TDataStd_Name
from OCP.TDF import TDF_Label, TDF_Tool
from OCP.TDocStd import TDocStd_Document
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED, TopAbs_SHELL, TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Compound
from OCP.XCAFApp import XCAFApp_Application
from OCP.XCAFDoc import XCAFDoc_ColorTool, XCAFDoc_ColorCurv, XCAFDoc_ColorGen, XCAFDoc_ColorSurf, XCAFDoc_DocumentTool, XCAFDoc_ShapeTool

# mesmos parâmetros do visualizador (src/core.js, QUALIDADES): deflexão linear relativa à diagonal do modelo
QUALIDADES = {
    'rapida': (0.001, 0.5),
    'normal': (0.0002, 0.1),
    'alta': (0.00005, 0.05),
}


class ErroConversao(Exception):
    """Erro com mensagem pronta para o usuário."""


@dataclass
class Prototipo:
    """Peça (forma sem posição), malhada uma vez e reaproveitada em cada instância."""
    corpos: list = field(default_factory=list)   # [{'pos': (n,3) float64, 'idx': (m,3) uint32, 'faces': [[ini, fim, cor]], 'fArea': [...], 'vol', 'area', 'cg', 'solido'}]


def _nome(label) -> str:
    att = TDataStd_Name()
    if label.FindAttribute(TDataStd_Name.GetID_s(), att):
        return att.Get().ToExtString()
    return ''


def _cor(ct, alvo):
    c = Quantity_Color()
    ler = XCAFDoc_ColorTool.GetColor_s if isinstance(alvo, TDF_Label) else ct.GetColor
    for tipo in (XCAFDoc_ColorSurf, XCAFDoc_ColorGen, XCAFDoc_ColorCurv):
        if ler(alvo, tipo, c):
            return [c.Red(), c.Green(), c.Blue()]   # valores lineares, como a biblioteca do navegador
    return None


def _entrada(label) -> str:
    a = TCollection_AsciiString()
    TDF_Tool.Entry_s(label, a)
    return a.ToCString()


def _pasta_temporaria() -> str | None:
    """Pasta para o STEP recebido. Evita caminhos com acento (perfil de usuário no Windows), por segurança na leitura."""
    padrao = tempfile.gettempdir()
    if padrao.isascii():
        return None
    for base in (os.environ.get('ProgramData'), os.environ.get('PUBLIC')):
        if base and base.isascii():
            p = os.path.join(base, 'SATUS', 'ConversorSTEP', 'tmp')
            try:
                os.makedirs(p, exist_ok=True)
                return p
            except OSError:
                continue
    return None


def _diagonal(forma) -> float:
    b = Bnd_Box()
    BRepBndLib.Add_s(forma, b, False)
    if b.IsVoid():
        return 0.0
    return b.CornerMin().Distance(b.CornerMax())


def _matriz(loc: TopLoc_Location) -> np.ndarray:
    t = loc.Transformation()
    return np.array([[t.Value(r, c) for c in range(1, 5)] for r in range(1, 4)], dtype=np.float64)


def _malha_corpo(forma, ct, tem_cor_face: bool, props: bool) -> dict | None:
    """Triângulos de um corpo (sólido ou conjunto de faces), agrupados por face, com área exata de cada face."""
    pos, idx, faces, f_area = [], [], [], []
    n_v = n_t = 0
    exp = TopExp_Explorer(forma, TopAbs_FACE)
    while exp.More():
        face = TopoDS.Face(exp.Current())
        exp.Next()
        loc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(face, loc)
        ini = n_t
        if tri is not None and tri.NbTriangles() > 0:
            nn, nt = tri.NbNodes(), tri.NbTriangles()
            p = np.array([tri.Node(i).Coord() for i in range(1, nn + 1)], dtype=np.float64)
            if not loc.IsIdentity():
                m = _matriz(loc)
                p = p @ m[:, :3].T + m[:, 3]
            t = np.array([tri.Triangle(i).Get() for i in range(1, nt + 1)], dtype=np.int64) - 1
            if face.Orientation() == TopAbs_REVERSED:
                t = t[:, [0, 2, 1]]
            pos.append(p)
            idx.append(t + n_v)
            n_v += nn
            n_t += nt
        if n_t == ini:          # face sem triângulos (degenerada): fica fora, como na biblioteca do navegador
            continue
        cor = _cor(ct, face) if tem_cor_face else None
        faces.append([ini, n_t - 1, cor])
        if props:
            g = GProp_GProps()
            BRepGProp.SurfaceProperties_s(face, g)
            f_area.append(g.Mass())
    if not faces:
        return None
    corpo = {
        'pos': np.concatenate(pos) if pos else np.zeros((0, 3)),
        'idx': (np.concatenate(idx) if idx else np.zeros((0, 3), dtype=np.int64)).astype(np.uint32),
        'faces': faces, 'fArea': f_area if props else None,
    }
    if props:
        gs = GProp_GProps()
        BRepGProp.SurfaceProperties_s(forma, gs)
        corpo['area'] = gs.Mass()
        corpo['solido'] = forma.ShapeType() == TopAbs_SOLID
        if corpo['solido']:
            gv = GProp_GProps()
            BRepGProp.VolumeProperties_s(forma, gv)
            c = gv.CentreOfMass()
            corpo['vol'] = abs(gv.Mass())
            corpo['cg'] = [c.X(), c.Y(), c.Z()]
        else:
            corpo['vol'] = 0.0
            corpo['cg'] = None
    return corpo


def _corpos_da_peca(forma):
    """Sólidos da peça; faces fora de sólidos (superfícies) formam um corpo aberto adicional."""
    out = []
    e = TopExp_Explorer(forma, TopAbs_SOLID)
    while e.More():
        out.append(e.Current())
        e.Next()
    soltas = TopoDS_Compound()
    bb = BRep_Builder()
    bb.MakeCompound(soltas)
    n = 0
    e = TopExp_Explorer(forma, TopAbs_FACE, TopAbs_SOLID)
    while e.More():
        bb.Add(soltas, e.Current())
        n += 1
        e.Next()
    if n:
        out.append(soltas)
    return out


def converter(dados: bytes | str, qualidade: str = 'normal', progresso=None, props: bool = True) -> dict:
    """Converte um STEP (bytes ou caminho) e devolve {'raiz', 'malhas', 'tempos', ...}.

    Cada malha: {'nome', 'cor', 'pos' float32 (n*3), 'idx' uint32 (m*3), 'faces' [[ini, fim, cor]],
    'exato': {'volume', 'area', 'cg', 'solido', 'fArea'}}."""
    if qualidade not in QUALIDADES:
        qualidade = 'normal'
    avisar = progresso or (lambda txt, fr: None)
    t0 = time.perf_counter()
    tempos = {}

    caminho, temporario = dados, None
    if isinstance(dados, (bytes, bytearray, memoryview)):
        fd, temporario = tempfile.mkstemp(suffix='.step', prefix='satus_', dir=_pasta_temporaria())
        with os.fdopen(fd, 'wb') as f:
            f.write(dados)
        caminho = temporario
    try:
        avisar('Lendo o arquivo STEP…', 0.05)
        Interface_Static.SetCVal_s('xstep.cascade.unit', 'MM')
        app = XCAFApp_Application.GetApplication_s()
        doc = TDocStd_Document(TCollection_ExtendedString('MDTV-XCAF'))
        app.InitDocument(doc)
        leitor = STEPCAFControl_Reader()
        leitor.SetNameMode(True)
        leitor.SetColorMode(True)
        leitor.SetLayerMode(False)
        leitor.SetPropsMode(False)
        if leitor.ReadFile(caminho) != IFSelect_RetDone:
            raise ErroConversao('O arquivo não pôde ser lido. Verifique se é um STEP válido.')
        tempos['leitura'] = time.perf_counter() - t0
        avisar('Montando a geometria…', 0.25)
        if not leitor.Transfer(doc):
            raise ErroConversao('O arquivo foi lido, mas a geometria não pôde ser montada.')
        tempos['transferencia'] = time.perf_counter() - t0 - tempos['leitura']
    finally:
        if temporario:
            try:
                os.remove(temporario)
            except OSError:
                pass

    st = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())
    ct = XCAFDoc_DocumentTool.ColorTool_s(doc.Main())
    livres = Sequence_TDF_Label()
    st.GetFreeShapes(livres)
    raizes = [livres.Value(i) for i in range(1, livres.Length() + 1)]
    if not raizes:
        raise ErroConversao('O arquivo não tem geometria.')

    # 1) peças únicas (protótipos) e malha de todas de uma vez, em paralelo
    pecas: dict[str, tuple] = {}

    def coletar(lab):
        if XCAFDoc_ShapeTool.IsAssembly_s(lab):
            comps = Sequence_TDF_Label()
            XCAFDoc_ShapeTool.GetComponents_s(lab, comps, False)
            for i in range(1, comps.Length() + 1):
                ref = TDF_Label()
                if XCAFDoc_ShapeTool.GetReferredShape_s(comps.Value(i), ref):
                    coletar(ref)
            return
        chave = _entrada(lab)
        if chave not in pecas:
            pecas[chave] = (lab, XCAFDoc_ShapeTool.GetShape_s(lab))

    for r in raizes:
        coletar(r)
    modelo = TopoDS_Compound()
    bb = BRep_Builder()
    bb.MakeCompound(modelo)
    for r in raizes:
        bb.Add(modelo, XCAFDoc_ShapeTool.GetShape_s(r))
    diag = _diagonal(modelo)
    lin, ang = QUALIDADES[qualidade]
    avisar('Gerando a malha…', 0.35)
    t1 = time.perf_counter()
    unicas = TopoDS_Compound()
    bb.MakeCompound(unicas)
    for _, forma in pecas.values():
        bb.Add(unicas, forma)
    BRepMesh_IncrementalMesh(unicas, max(diag * lin, 1e-6), False, ang, True)
    tempos['malha'] = time.perf_counter() - t1

    # 2) triângulos e propriedades exatas de cada peça única
    t2 = time.perf_counter()
    protos: dict[str, Prototipo] = {}
    n = len(pecas)
    for k, (chave, (lab, forma)) in enumerate(pecas.items()):
        sub = Sequence_TDF_Label()
        tem_cor_face = XCAFDoc_ShapeTool.GetSubShapes_s(lab, sub) and sub.Length() > 0
        pr = Prototipo()
        for corpo in _corpos_da_peca(forma):
            c = _malha_corpo(corpo, ct, tem_cor_face, props)
            if c is not None and len(c['idx']):
                pr.corpos.append(c)
        protos[chave] = pr
        if k % 25 == 0:
            avisar(f'Extraindo triângulos e medidas… {k + 1} de {n}', 0.45 + 0.4 * k / max(n, 1))
    tempos['extracao'] = time.perf_counter() - t2

    # 3) árvore completa e instâncias posicionadas
    t3 = time.perf_counter()
    malhas = []

    def instanciar(lab, nome_pai_cor, m: np.ndarray, cor_herdada):
        chave = _entrada(lab)
        pr = protos.get(chave)
        ids = []
        if not pr:
            return ids
        cor_peca = _cor(ct, lab) or cor_herdada
        for c in pr.corpos:
            pos = c['pos'] @ m[:, :3].T + m[:, 3]
            ex = None
            if props:
                cg = None
                if c['cg'] is not None:
                    cg = (np.array(c['cg']) @ m[:, :3].T + m[:, 3]).tolist()
                ex = {'volume': c['vol'], 'area': c['area'], 'cg': cg, 'solido': c['solido'], 'fArea': c['fArea']}
            malhas.append({'nome': nome_pai_cor, 'cor': cor_peca, 'pos': pos.astype(np.float32).ravel(),
                           'idx': c['idx'].ravel(), 'faces': c['faces'], 'exato': ex})
            ids.append(len(malhas) - 1)
        return ids

    def no(lab, m: np.ndarray, cor_herdada, nivel=0):
        nome = _nome(lab)
        if nivel > 60:
            return None
        cor = _cor(ct, lab) or cor_herdada
        if XCAFDoc_ShapeTool.IsAssembly_s(lab):
            comps = Sequence_TDF_Label()
            XCAFDoc_ShapeTool.GetComponents_s(lab, comps, False)
            filhos = []
            for i in range(1, comps.Length() + 1):
                comp = comps.Value(i)
                ref = TDF_Label()
                if not XCAFDoc_ShapeTool.GetReferredShape_s(comp, ref):
                    continue
                mc = _compor(m, _matriz(XCAFDoc_ShapeTool.GetLocation_s(comp)))
                f = no(ref, mc, _cor(ct, comp) or cor, nivel + 1)
                if f:
                    filhos.append(f)
            return {'name': nome, 'meshes': [], 'children': filhos} if filhos else None
        ids = instanciar(lab, nome, m, cor)
        return {'name': nome, 'meshes': ids, 'children': []} if ids else None

    identidade = np.hstack([np.eye(3), np.zeros((3, 1))])
    filhos = []
    for r in raizes:
        f = no(r, identidade, None)
        if f:
            filhos.append(f)
    tempos['montagem'] = time.perf_counter() - t3
    tempos['total'] = time.perf_counter() - t0
    avisar('Enviando ao visualizador…', 0.95)
    return {'raiz': {'name': '', 'meshes': [], 'children': filhos}, 'malhas': malhas, 'qualidade': qualidade,
            'tempos': tempos, 'pecas_unicas': len(pecas)}


def _compor(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """a * b para matrizes 3x4 (transformações afins)."""
    r = a[:, :3] @ b[:, :3]
    t = a[:, :3] @ b[:, 3] + a[:, 3]
    return np.hstack([r, t[:, None]])
