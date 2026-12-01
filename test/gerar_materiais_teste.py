# Gera STEP com material e densidade pelo XCAF do OpenCASCADE, para ver a estrutura gravada
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString, TCollection_HAsciiString
from OCP.XCAFDoc import XCAFDoc_DocumentTool
from OCP.TDataStd import TDataStd_Name
from OCP.STEPCAFControl import STEPCAFControl_Writer
from OCP.STEPControl import STEPControl_AsIs
from OCP.XCAFApp import XCAFApp_Application
from OCP.TopLoc import TopLoc_Location
from OCP.gp import gp_Trsf, gp_Vec
app=XCAFApp_Application.GetApplication_s(); doc=TDocStd_Document(TCollection_ExtendedString('XmlXCAF')); app.InitDocument(doc)
st=XCAFDoc_DocumentTool.ShapeTool_s(doc.Main()); mt=XCAFDoc_DocumentTool.MaterialTool_s(doc.Main())
asm=st.NewShape(); TDataStd_Name.Set_s(asm,TCollection_ExtendedString('CONJ_MAT'))
H=lambda s: TCollection_HAsciiString(s)
pecas=[('PECA_ACO',BRepPrimAPI_MakeBox(100,100,100).Shape(),'Steel, Mild',7.85),('PECA_ALU',BRepPrimAPI_MakeBox(100,100,100).Shape(),'Aluminum 6061',2.7),('PECA_SEM',BRepPrimAPI_MakeCylinder(50,100).Shape(),None,None)]
for i,(n,s,m,d) in enumerate(pecas):
    lab=st.AddShape(s,False); TDataStd_Name.Set_s(lab,TCollection_ExtendedString(n))
    if m:
        ml=mt.AddMaterial(H(m),H('descricao'),d,H('g/cm3'),H('POSITIVE_RATIO_MEASURE')); mt.SetMaterial(lab,ml)
    t=gp_Trsf(); t.SetTranslation(gp_Vec(200*i,0,0)); st.AddComponent(asm,lab,TopLoc_Location(t))
st.UpdateAssemblies()
w=STEPCAFControl_Writer(); w.SetNameMode(True); w.SetMaterialMode(True); w.Transfer(doc,STEPControl_AsIs); w.Write('/home/claude/stepviewer/test/teste_materiais.step')
