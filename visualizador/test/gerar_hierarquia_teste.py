# Gera STEP de teste com subconjuntos em vários níveis (para a árvore da estrutura).
# MONTAGEM_N > PECA_RAIZ, CONJ_A > (PECA_A1, CONJ_B > (PECA_B1, PECA_B2 x2, CONJ_C > PECA_C1)), CONJ_B (2a instância)
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox
from OCP.gp import gp_Trsf, gp_Vec
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString
from OCP.XCAFDoc import XCAFDoc_DocumentTool
from OCP.TDataStd import TDataStd_Name
from OCP.STEPCAFControl import STEPCAFControl_Writer
from OCP.STEPControl import STEPControl_AsIs
from OCP.TopLoc import TopLoc_Location
from OCP.XCAFApp import XCAFApp_Application

app = XCAFApp_Application.GetApplication_s()
doc = TDocStd_Document(TCollection_ExtendedString('XmlXCAF'))
app.InitDocument(doc)
st = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())

def nome(l, n): TDataStd_Name.Set_s(l, TCollection_ExtendedString(n))
def conj(n): l = st.NewShape(); nome(l, n); return l
def peca(n, a):
    l = st.AddShape(BRepPrimAPI_MakeBox(a, a, a).Shape(), False); nome(l, n); return l
def comp(pai, filho, x, n):
    t = gp_Trsf(); t.SetTranslation(gp_Vec(x, 0, 0))
    c = st.AddComponent(pai, filho, TopLoc_Location(t)); nome(c, n); return c

raiz = conj('MONTAGEM_N'); a = conj('CONJ_A'); b = conj('CONJ_B'); c = conj('CONJ_C')
p0, a1, b1, b2, c1 = peca('PECA_RAIZ', 10), peca('PECA_A1', 20), peca('PECA_B1', 30), peca('PECA_B2', 40), peca('PECA_C1', 50)
comp(c, c1, 0, 'PECA_C1')
comp(b, b1, 0, 'PECA_B1'); comp(b, b2, 100, 'PECA_B2'); comp(b, b2, 200, 'PECA_B2'); comp(b, c, 300, 'CONJ_C')
comp(a, a1, 0, 'PECA_A1'); comp(a, b, 1000, 'CONJ_B')
comp(raiz, p0, 0, 'PECA_RAIZ'); comp(raiz, a, 0, 'CONJ_A'); comp(raiz, b, 5000, 'CONJ_B')
st.UpdateAssemblies()
w = STEPCAFControl_Writer(); w.SetNameMode(True)
w.Transfer(doc, STEPControl_AsIs); w.Write('teste_hierarquia.step')
