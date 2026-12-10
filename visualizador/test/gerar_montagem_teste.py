# Gera STEP de teste (montagem com nomes) e imprime valores exatos do kernel
import json, math
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder, BRepPrimAPI_MakeSphere, BRepPrimAPI_MakeCone
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
from OCP.gp import gp_Pnt, gp_Ax2, gp_Dir, gp_Trsf, gp_Vec
from OCP.GProp import GProp_GProps
from OCP.BRepGProp import BRepGProp
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString
from OCP.XCAFDoc import XCAFDoc_DocumentTool
from OCP.TDataStd import TDataStd_Name
from OCP.STEPCAFControl import STEPCAFControl_Writer
from OCP.STEPControl import STEPControl_AsIs
from OCP.TopLoc import TopLoc_Location
from OCP.XCAFApp import XCAFApp_Application
from OCP.Quantity import Quantity_Color, Quantity_TOC_RGB
from OCP.XCAFDoc import XCAFDoc_ColorSurf

def props(s):
    v=GProp_GProps(); BRepGProp.VolumeProperties_s(s,v)
    a=GProp_GProps(); BRepGProp.SurfaceProperties_s(s,a)
    c=v.CentreOfMass()
    return dict(vol=v.Mass(), area=a.Mass(), cg=[c.X(),c.Y(),c.Z()])

# chapa 2000 x 1000 x 6 com 4 furos d=100
chapa=BRepPrimAPI_MakeBox(2000,1000,6).Shape()
for x,y in [(300,300),(1700,300),(300,700),(1700,700)]:
    f=BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(x,y,-1),gp_Dir(0,0,1)),50,10).Shape()
    chapa=BRepAlgoAPI_Cut(chapa,f).Shape()
# duto circular d=2500 esp 6, L=3000 (tubo)
ext=BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0,0,0),gp_Dir(1,0,0)),1250,3000).Shape()
inte=BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-1,0,0),gp_Dir(1,0,0)),1244,3002).Shape()
duto=BRepAlgoAPI_Cut(ext,inte).Shape()
esfera=BRepPrimAPI_MakeSphere(200).Shape()
cone=BRepPrimAPI_MakeCone(300,100,500).Shape()
bloco=BRepPrimAPI_MakeBox(100,200,50).Shape()

pecas={'CHAPA_FUROS':chapa,'DUTO_D2500':duto,'ESFERA_R200':esfera,'CONE':cone,'BLOCO':bloco}
app=XCAFApp_Application.GetApplication_s()
doc=TDocStd_Document(TCollection_ExtendedString('XmlXCAF'))
app.InitDocument(doc)
st=XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())
ct=XCAFDoc_DocumentTool.ColorTool_s(doc.Main())
asm=st.NewShape(); TDataStd_Name.Set_s(asm,TCollection_ExtendedString('MONTAGEM_TESTE'))
sub=st.NewShape(); TDataStd_Name.Set_s(sub,TCollection_ExtendedString('SUBCONJUNTO_A'))
desloc={'CHAPA_FUROS':(0,0,0),'DUTO_D2500':(0,3000,1250),'ESFERA_R200':(3000,0,200),'CONE':(3000,1000,0),'BLOCO':(4000,0,0)}
cores={'CHAPA_FUROS':(0.6,0.6,0.65),'DUTO_D2500':(0.53,0.6,0.46),'ESFERA_R200':(0.8,0.2,0.2),'CONE':(0.2,0.4,0.8),'BLOCO':(0.9,0.7,0.1)}
exato={}
for n,s in pecas.items():
    lab=st.AddShape(s,False); TDataStd_Name.Set_s(lab,TCollection_ExtendedString(n))
    ct.SetColor(lab,Quantity_Color(*cores[n],Quantity_TOC_RGB),XCAFDoc_ColorSurf)
    t=gp_Trsf(); t.SetTranslation(gp_Vec(*desloc[n]))
    pai = sub if n in ('ESFERA_R200','CONE') else asm
    c=st.AddComponent(pai,lab,TopLoc_Location(t)); TDataStd_Name.Set_s(c,TCollection_ExtendedString(n))
    exato[n]=props(s)
    exato[n]['cg']=[exato[n]['cg'][i]+desloc[n][i] for i in range(3)]
# bloco repetido (2a instância) para testar instâncias
t=gp_Trsf(); t.SetTranslation(gp_Vec(4000,500,0))
st.AddComponent(asm,st.FindShape(bloco),TopLoc_Location(t))
c=st.AddComponent(asm,sub,TopLoc_Location()); TDataStd_Name.Set_s(c,TCollection_ExtendedString('SUBCONJUNTO_A'))
st.UpdateAssemblies()
w=STEPCAFControl_Writer(); w.SetNameMode(True); w.SetColorMode(True)
w.Transfer(doc,STEPControl_AsIs); w.Write('teste_montagem.step')
json.dump(exato,open('exato.json','w'),indent=1)
print(json.dumps(exato,indent=1))
