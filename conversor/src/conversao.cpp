// Conversão STEP -> malha SATUS. Ver conversao.hpp e docs/FORMATO_MALHA.md.
#include "conversao.hpp"
#include "versao.hpp"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <functional>
#include <memory>
#include <mutex>
#include <sstream>
#include <thread>
#include <unordered_map>
#include <vector>

#include <BRepBndLib.hxx>
#include <BRepGProp.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <IFSelect_ReturnStatus.hxx>
#include <Interface_Static.hxx>
#include <Message.hxx>
#include <Message_Messenger.hxx>
#include <Poly_Triangulation.hxx>
#include <Quantity_Color.hxx>
#include <STEPCAFControl_Reader.hxx>
#include <TCollection_AsciiString.hxx>
#include <TCollection_ExtendedString.hxx>
#include <TDF_Label.hxx>
#include <NCollection_Sequence.hxx>
#include <TDF_Tool.hxx>
#include <TDataStd_Name.hxx>
#include <TDocStd_Document.hxx>
#include <TopAbs.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <NCollection_DataMap.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Face.hxx>
#include <XCAFApp_Application.hxx>
#include <XCAFDoc_ColorTool.hxx>
#include <XCAFDoc_ColorType.hxx>
#include <XCAFDoc_DocumentTool.hxx>
#include <XCAFDoc_ShapeTool.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>

namespace fs = std::filesystem;

namespace satus {
namespace {

using Relogio = std::chrono::steady_clock;
using Rotulos = NCollection_Sequence<TDF_Label>;
double segundos(Relogio::time_point a) { return std::chrono::duration<double>(Relogio::now() - a).count(); }

// mesmos parâmetros do visualizador (src/core.js, QUALIDADES): deflexão linear relativa à diagonal do modelo
// Níveis: alta, normal, leve ("rapida" nas versões anteriores) e muito_leve (modelos muito grandes).
struct Qualidade { const char* nome; double linear, angular; };
Qualidade qualidade_de(const std::string& q) {
  if (q == "leve" || q == "rapida") return {"leve", 0.001, 0.5};
  if (q == "muito_leve") return {"muito_leve", 0.003, 0.9};
  if (q == "alta") return {"alta", 0.00005, 0.05};
  return {"normal", 0.0002, 0.1};
}

// nomes que o STEP dá a formas sem produto (ex.: peça de fornecedor gravada como um bloco único)
bool nome_generico(const std::string& n) {
  return n.empty() || n == "COMPOUND" || n == "SOLID" || n == "SHELL" || n == "FACE" || n == "SHAPE" ||
         n.rfind("=>[", 0) == 0;
}

struct Cor { bool tem = false; double rgb[3] = {0, 0, 0}; };

struct FaceP { uint32_t ini = 0, fim = 0; Cor cor; double area = 0; };

struct CorpoP {
  TopoDS_Shape forma;
  std::vector<Cor> cores_face;   // uma por face explorada (antes de descartar faces sem triângulos)
  std::vector<double> pos;       // x,y,z por vértice (coordenadas da peça)
  std::vector<uint32_t> idx;     // 3 por triângulo
  std::vector<FaceP> faces;
  std::vector<bool> face_com_tri;  // por face explorada: entrou na malha (ordem igual à de `faces`)
  double volume = 0, area = 0, cg[3] = {0, 0, 0};
  bool solido = false;
  Cor cor;                       // cor única de todas as faces (gravada no sólido), quando houver
};

struct Prototipo { std::vector<CorpoP> corpos; };

struct Instancia { int proto, corpo; gp_Trsf trsf; std::string nome; Cor cor; };

struct No { std::string nome; std::vector<int> malhas; std::vector<No> filhos; };

std::string utf8(const TCollection_ExtendedString& s) { return TCollection_AsciiString(s).ToCString(); }

std::string nome_de(const TDF_Label& lab) {
  Handle(TDataStd_Name) n;
  if (lab.FindAttribute(TDataStd_Name::GetID(), n)) return utf8(n->Get());
  return "";
}

std::string entrada_de(const TDF_Label& lab) {
  TCollection_AsciiString e;
  TDF_Tool::Entry(lab, e);
  return e.ToCString();
}

void para_cor(const Quantity_Color& c, Cor& out) {
  out.tem = true;                       // valores lineares, como a biblioteca do navegador
  out.rgb[0] = c.Red(); out.rgb[1] = c.Green(); out.rgb[2] = c.Blue();
}

Cor cor_label(const TDF_Label& lab) {
  Cor r;
  Quantity_Color c;
  for (auto t : {XCAFDoc_ColorSurf, XCAFDoc_ColorGen, XCAFDoc_ColorCurv})
    if (XCAFDoc_ColorTool::GetColor(lab, t, c)) { para_cor(c, r); break; }
  return r;
}

// Cores por face de uma peça, a partir dos rótulos de subformas (uma consulta por subforma, não por face:
// consultar o documento face a face custava cerca de 0,5 ms por face).
using MapaCores = NCollection_DataMap<TopoDS_Shape, Cor, TopTools_ShapeMapHasher>;
MapaCores cores_das_faces(const Rotulos& sub) {
  MapaCores mapa;
  for (int passo = 0; passo < 2; passo++)       // 1o: cascas e sólidos; 2o: faces (a cor da face prevalece)
    for (int i = 1; i <= sub.Length(); i++) {
      const TopoDS_Shape s = XCAFDoc_ShapeTool::GetShape(sub.Value(i));
      if (s.IsNull() || (s.ShapeType() == TopAbs_FACE) != (passo == 1)) continue;
      const Cor c = cor_label(sub.Value(i));
      if (!c.tem) continue;
      for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next()) {
        if (mapa.IsBound(e.Current())) mapa.UnBind(e.Current());
        mapa.Bind(e.Current(), c);
      }
    }
  return mapa;
}

double diagonal(const TopoDS_Shape& s) {
  Bnd_Box b;
  BRepBndLib::Add(s, b, false);
  if (b.IsVoid()) return 0;
  return b.CornerMin().Distance(b.CornerMax());
}

// sólidos da peça; faces fora de sólidos (superfícies) formam um corpo aberto adicional
std::vector<TopoDS_Shape> corpos_da_peca(const TopoDS_Shape& forma) {
  std::vector<TopoDS_Shape> out;
  for (TopExp_Explorer e(forma, TopAbs_SOLID); e.More(); e.Next()) out.push_back(e.Current());
  TopoDS_Compound soltas;
  BRep_Builder bb;
  bb.MakeCompound(soltas);
  int n = 0;
  for (TopExp_Explorer e(forma, TopAbs_FACE, TopAbs_SOLID); e.More(); e.Next()) { bb.Add(soltas, e.Current()); n++; }
  if (n) out.push_back(soltas);
  return out;
}

// triângulos por face e propriedades exatas de um corpo (só geometria: pode rodar em paralelo)
// 1a etapa: triângulos por face (rápido; basta para mostrar o modelo)
void extrair_malha(CorpoP& c) {
  uint32_t nv = 0, nt = 0;
  size_t k = 0;
  for (TopExp_Explorer e(c.forma, TopAbs_FACE); e.More(); e.Next(), k++) {
    const TopoDS_Face& face = TopoDS::Face(e.Current());
    TopLoc_Location loc;
    const Handle(Poly_Triangulation)& tri = BRep_Tool::Triangulation(face, loc);
    const bool tem = !tri.IsNull() && tri->NbTriangles() > 0;   // face degenerada: fica fora, como no navegador
    c.face_com_tri.push_back(tem);
    if (!tem) continue;
    const bool mover = !loc.IsIdentity();
    const gp_Trsf t = loc.Transformation();
    const int nn = tri->NbNodes(), ntf = tri->NbTriangles();
    for (int i = 1; i <= nn; i++) {
      gp_Pnt p = tri->Node(i);
      if (mover) p.Transform(t);
      c.pos.push_back(p.X()); c.pos.push_back(p.Y()); c.pos.push_back(p.Z());
    }
    const bool inverter = face.Orientation() == TopAbs_REVERSED;
    for (int i = 1; i <= ntf; i++) {
      int a, b, d;
      tri->Triangle(i).Get(a, b, d);
      if (inverter) std::swap(b, d);
      c.idx.push_back(nv + a - 1); c.idx.push_back(nv + b - 1); c.idx.push_back(nv + d - 1);
    }
    FaceP f;
    f.ini = nt; f.fim = nt + ntf - 1;
    if (k < c.cores_face.size()) f.cor = c.cores_face[k];
    c.faces.push_back(f);
    nv += nn; nt += ntf;
  }
}

// 2a etapa: medidas exatas do kernel (área de cada face, área do corpo = soma das faces, volume e CG)
void medir(CorpoP& c) {
  size_t k = 0, j = 0;
  for (TopExp_Explorer e(c.forma, TopAbs_FACE); e.More(); e.Next(), k++) {
    GProp_GProps g;
    BRepGProp::SurfaceProperties(e.Current(), g);
    c.area += g.Mass();
    if (k < c.face_com_tri.size() && c.face_com_tri[k] && j < c.faces.size()) c.faces[j++].area = g.Mass();
  }
  c.solido = c.forma.ShapeType() == TopAbs_SOLID;
  if (c.solido) {
    GProp_GProps gv;
    BRepGProp::VolumeProperties(c.forma, gv);
    c.volume = std::fabs(gv.Mass());
    gp_Pnt p = gv.CentreOfMass();
    c.cg[0] = p.X(); c.cg[1] = p.Y(); c.cg[2] = p.Z();
  }
  c.forma.Nullify();
}

// executa `fn` em todos os corpos, em paralelo
template <class F>
void em_paralelo(std::vector<CorpoP*>& todos, F fn) {
  std::atomic<size_t> prox{0};
  const unsigned n = std::max(1u, std::min(std::thread::hardware_concurrency(), 16u));
  std::vector<std::thread> ts;
  std::exception_ptr erro;
  std::mutex m_erro;
  for (unsigned i = 0; i < n; i++)
    ts.emplace_back([&] {
      for (size_t j; (j = prox++) < todos.size();) {
        try { fn(*todos[j]); }
        catch (...) { std::lock_guard<std::mutex> l(m_erro); if (!erro) erro = std::current_exception(); }
      }
    });
  for (auto& t : ts) t.join();
  if (erro) std::rethrow_exception(erro);
}

/* ---------- JSON ---------- */
void json_texto(std::string& o, const std::string& s) {
  o += '"';
  for (unsigned char ch : s) {
    switch (ch) {
      case '"': o += "\\\""; break;
      case '\\': o += "\\\\"; break;
      case '\n': o += "\\n"; break;
      case '\r': o += "\\r"; break;
      case '\t': o += "\\t"; break;
      default:
        if (ch < 0x20) { char b[8]; std::snprintf(b, sizeof b, "\\u%04x", ch); o += b; }
        else o += static_cast<char>(ch);
    }
  }
  o += '"';
}
void json_num(std::string& o, double v) {
  if (!std::isfinite(v)) { o += "null"; return; }
  char b[32];
  std::snprintf(b, sizeof b, "%.17g", v);
  o += b;
}
void json_cor(std::string& o, const Cor& c) {
  if (!c.tem) { o += "null"; return; }
  o += '['; json_num(o, c.rgb[0]); o += ','; json_num(o, c.rgb[1]); o += ','; json_num(o, c.rgb[2]); o += ']';
}
void json_no(std::string& o, const No& n) {
  o += "{\"name\":"; json_texto(o, n.nome); o += ",\"meshes\":[";
  for (size_t i = 0; i < n.malhas.size(); i++) { if (i) o += ','; o += std::to_string(n.malhas[i]); }
  o += "],\"children\":[";
  for (size_t i = 0; i < n.filhos.size(); i++) { if (i) o += ','; json_no(o, n.filhos[i]); }
  o += "]}";
}

void escrever_u32(std::ostream& f, uint32_t v) {
  unsigned char b[4] = {static_cast<unsigned char>(v), static_cast<unsigned char>(v >> 8),
                        static_cast<unsigned char>(v >> 16), static_cast<unsigned char>(v >> 24)};
  f.write(reinterpret_cast<const char*>(b), 4);
}

std::string tempos_json(const Resumo& r) {
  std::string js = "{";
  bool prim = true;
  for (auto& kv : r.tempos) { if (!prim) js += ','; prim = false; json_texto(js, kv.first); js += ':'; json_num(js, std::round(kv.second * 1000) / 1000); }
  return js + "}";
}

std::string cg_json(const CorpoP& c, const gp_Trsf& t) {
  if (!c.solido) return "null";
  gp_Pnt g(c.cg[0], c.cg[1], c.cg[2]);
  g.Transform(t);
  std::string js = "[";
  json_num(js, g.X()); js += ','; json_num(js, g.Y()); js += ','; json_num(js, g.Z());
  return js + "]";
}

void escrever_cabecalho(std::ostream& f, const char* assinatura, std::string& js) {
  while (js.size() % 4) js += ' ';
  f.write(assinatura, 8);
  escrever_u32(f, SATUS_FORMATO_MALHA);
  escrever_u32(f, static_cast<uint32_t>(js.size()));
  f.write(js.data(), static_cast<std::streamsize>(js.size()));
}

// malha SATUS (formato 1): cabeçalho com os deslocamentos, depois os blocos, instância a instância
void gravar_malha(std::ostream& f, const std::string& qualidade, const No& raiz, const std::vector<Instancia>& inst,
                  const std::vector<Prototipo>& protos, bool com_medidas, bool etapas, Resumo& resumo) {
  std::string js;
  js.reserve(inst.size() * 400 + 4096);
  js += "{\"formato\":\"satus-malha\",\"versao\":" + std::to_string(SATUS_FORMATO_MALHA) + ",\"gerador\":\"" SATUS_NOME " " SATUS_VERSAO "\",\"unidade\":\"mm\",\"qualidade\":";
  json_texto(js, qualidade);
  if (etapas) js += ",\"etapas\":true";
  js += ",\"raiz\":";
  json_no(js, raiz);
  js += ",\"malhas\":[";
  uint64_t ofs = 0;
  auto bloco = [&](uint64_t tam) { std::string s = "[" + std::to_string(ofs) + "," + std::to_string(tam) + "]"; ofs += tam; return s; };
  resumo.triangulos = 0;
  for (size_t i = 0; i < inst.size(); i++) {
    const Instancia& in = inst[i];
    const CorpoP& c = protos[in.proto].corpos[in.corpo];
    const uint64_t nv = c.pos.size() / 3, nt = c.idx.size() / 3, nf = c.faces.size();
    resumo.triangulos += nt;
    if (i) js += ',';
    js += "{\"nome\":"; json_texto(js, in.nome);
    js += ",\"cor\":"; json_cor(js, in.cor);
    js += ",\"pos\":" + bloco(nv * 12);
    js += ",\"idx\":" + bloco(nt * 12);
    js += ",\"fIni\":" + bloco(nf * 4);
    js += ",\"fFim\":" + bloco(nf * 4);
    if (com_medidas) js += ",\"fArea\":" + bloco(nf * 8);
    bool tem_cf = false;
    for (size_t k = 0; k < nf; k++) {
      if (!c.faces[k].cor.tem) continue;
      js += tem_cf ? "," : ",\"fCor\":{";
      tem_cf = true;
      js += "\"" + std::to_string(k) + "\":";
      json_cor(js, c.faces[k].cor);
    }
    if (tem_cf) js += '}';
    if (com_medidas) {
      js += ",\"exato\":{\"volume\":"; json_num(js, c.volume);
      js += ",\"area\":"; json_num(js, c.area);
      js += ",\"cg\":" + cg_json(c, in.trsf);
      js += c.solido ? ",\"solido\":true}" : ",\"solido\":false}";
    }
    js += '}';
  }
  js += "],\"tempos\":" + tempos_json(resumo) + "}";
  escrever_cabecalho(f, "SATUSMSH", js);
  std::vector<float> pf;
  std::vector<uint32_t> u;
  for (const Instancia& in : inst) {
    const CorpoP& c = protos[in.proto].corpos[in.corpo];
    pf.resize(c.pos.size());
    for (size_t k = 0; k < c.pos.size(); k += 3) {
      double x = c.pos[k], y = c.pos[k + 1], z = c.pos[k + 2];
      in.trsf.Transforms(x, y, z);
      pf[k] = static_cast<float>(x); pf[k + 1] = static_cast<float>(y); pf[k + 2] = static_cast<float>(z);
    }
    f.write(reinterpret_cast<const char*>(pf.data()), static_cast<std::streamsize>(pf.size() * 4));
    f.write(reinterpret_cast<const char*>(c.idx.data()), static_cast<std::streamsize>(c.idx.size() * 4));
    u.resize(c.faces.size());
    for (size_t k = 0; k < c.faces.size(); k++) u[k] = c.faces[k].ini;
    f.write(reinterpret_cast<const char*>(u.data()), static_cast<std::streamsize>(u.size() * 4));
    for (size_t k = 0; k < c.faces.size(); k++) u[k] = c.faces[k].fim;
    f.write(reinterpret_cast<const char*>(u.data()), static_cast<std::streamsize>(u.size() * 4));
    if (com_medidas) for (const FaceP& fp : c.faces) f.write(reinterpret_cast<const char*>(&fp.area), 8);
  }
}

// medidas exatas (2a parte da conversão em etapas; docs/FORMATO_MALHA.md, "SATUSMED")
void gravar_medidas(std::ostream& f, const std::vector<Instancia>& inst, const std::vector<Prototipo>& protos, Resumo& resumo) {
  std::string js = "{\"formato\":\"satus-medidas\",\"versao\":" + std::to_string(SATUS_FORMATO_MALHA) + ",\"malhas\":[";
  uint64_t ofs = 0;
  for (size_t i = 0; i < inst.size(); i++) {
    const CorpoP& c = protos[inst[i].proto].corpos[inst[i].corpo];
    if (i) js += ',';
    js += "{\"volume\":"; json_num(js, c.volume);
    js += ",\"area\":"; json_num(js, c.area);
    js += ",\"cg\":" + cg_json(c, inst[i].trsf);
    js += c.solido ? ",\"solido\":true" : ",\"solido\":false";
    js += ",\"fArea\":[" + std::to_string(ofs) + "," + std::to_string(c.faces.size() * 8) + "]}";
    ofs += c.faces.size() * 8;
  }
  js += "],\"tempos\":" + tempos_json(resumo) + "}";
  escrever_cabecalho(f, "SATUSMED", js);
  for (const Instancia& in : inst)
    for (const FaceP& fp : protos[in.proto].corpos[in.corpo].faces) f.write(reinterpret_cast<const char*>(&fp.area), 8);
}

}  // namespace

Resumo converter(const std::string& entrada, const std::string& saida, const std::string& qualidade,
                 const Progresso& progresso, bool etapas) {
  auto avisar = [&](double fr, const std::string& t) { if (progresso) progresso(fr, t); };
  Resumo resumo;
  const auto t0 = Relogio::now();
  const Qualidade q = qualidade_de(qualidade);
  const std::string nome_q = q.nome;

  // mensagens internas do OpenCASCADE não vão para a saída (que é usada para o progresso)
  Message::DefaultMessenger()->RemovePrinters(STANDARD_TYPE(Message_Printer));

  /* 1) leitura */
  avisar(0.05, "Lendo o arquivo STEP…");
  Handle(XCAFApp_Application) app = XCAFApp_Application::GetApplication();
  Handle(TDocStd_Document) doc;
  app->NewDocument("BinXCAF", doc);
  XCAFDoc_DocumentTool::SetLengthUnit(doc, 1.0, UnitsMethods_LengthUnit_Millimeter);
  Interface_Static::SetCVal("xstep.cascade.unit", "MM");
  // o leitor guarda o modelo STEP inteiro (vários GB nos layouts): é liberado logo após a transferência
  auto leitor_p = std::make_unique<STEPCAFControl_Reader>();
  STEPCAFControl_Reader& leitor = *leitor_p;
  leitor.SetNameMode(true);
  leitor.SetColorMode(true);
  leitor.SetLayerMode(false);
  leitor.SetPropsMode(false);
  // "-" = STEP pela entrada padrão (o serviço envia direto, sem gravar arquivo temporário)
  const IFSelect_ReturnStatus lido = entrada == "-" ? leitor.ReadStream("entrada.step", std::cin) : leitor.ReadFile(entrada.c_str());
  if (lido != IFSelect_RetDone)
    throw ErroConversao("O arquivo não pôde ser lido. Verifique se é um STEP válido.", true);
  resumo.tempos["leitura"] = segundos(t0);
  avisar(0.25, "Montando a geometria…");
  const auto t1 = Relogio::now();
  if (!leitor.Transfer(doc)) throw ErroConversao("O arquivo foi lido, mas a geometria não pôde ser montada.", true);
  leitor_p.reset();
  resumo.tempos["transferencia"] = segundos(t1);

  Handle(XCAFDoc_ShapeTool) st = XCAFDoc_DocumentTool::ShapeTool(doc->Main());
  Rotulos livres;
  st->GetFreeShapes(livres);
  if (livres.IsEmpty()) throw ErroConversao("O arquivo não tem geometria.", true);

  /* 2) peças únicas (protótipos) e malha de todas de uma vez, em paralelo */
  std::unordered_map<std::string, int> indice_proto;
  std::vector<std::pair<TDF_Label, TopoDS_Shape>> pecas;
  std::function<void(const TDF_Label&, int)> coletar = [&](const TDF_Label& lab, int nivel) {
    if (nivel > 60) return;
    if (XCAFDoc_ShapeTool::IsAssembly(lab)) {
      Rotulos comps;
      XCAFDoc_ShapeTool::GetComponents(lab, comps, false);
      for (int i = 1; i <= comps.Length(); i++) {
        TDF_Label ref;
        if (XCAFDoc_ShapeTool::GetReferredShape(comps.Value(i), ref)) coletar(ref, nivel + 1);
      }
      return;
    }
    const std::string ch = entrada_de(lab);
    if (indice_proto.count(ch)) return;
    indice_proto[ch] = static_cast<int>(pecas.size());
    pecas.emplace_back(lab, XCAFDoc_ShapeTool::GetShape(lab));
  };
  for (int i = 1; i <= livres.Length(); i++) coletar(livres.Value(i), 0);
  resumo.pecas_unicas = pecas.size();

  BRep_Builder bb;
  TopoDS_Compound modelo, unicas;
  bb.MakeCompound(modelo);
  for (int i = 1; i <= livres.Length(); i++) bb.Add(modelo, XCAFDoc_ShapeTool::GetShape(livres.Value(i)));
  bb.MakeCompound(unicas);
  for (auto& p : pecas) bb.Add(unicas, p.second);
  const double diag = diagonal(modelo);
  avisar(0.35, "Gerando a malha…");
  const auto t2 = Relogio::now();
  BRepMesh_IncrementalMesh(unicas, std::max(diag * q.linear, 1e-6), false, q.angular, true);
  resumo.tempos["malha"] = segundos(t2);

  /* 3) corpos de cada peça: cores das faces (consulta ao documento, sequencial) e geometria (paralelo) */
  const auto t3 = Relogio::now();
  avisar(0.6, "Extraindo triângulos…");
  std::vector<Prototipo> protos(pecas.size());
  std::vector<CorpoP*> todos;
  for (size_t k = 0; k < pecas.size(); k++) {
    Rotulos sub;
    const bool cor_face = XCAFDoc_ShapeTool::GetSubShapes(pecas[k].first, sub) && !sub.IsEmpty();
    const MapaCores mapa = cor_face ? cores_das_faces(sub) : MapaCores();
    for (auto& forma : corpos_da_peca(pecas[k].second)) {
      CorpoP c;
      c.forma = forma;
      if (cor_face)
        for (TopExp_Explorer e(forma, TopAbs_FACE); e.More(); e.Next()) {
          const Cor* cf = mapa.Seek(e.Current());
          c.cores_face.push_back(cf ? *cf : Cor());
        }
        // todas as faces com a mesma cor: vira a cor do corpo (sem cor por face, mais leve no visor)
        bool unica = !c.cores_face.empty() && c.cores_face[0].tem;
        for (const Cor& x : c.cores_face)
          unica = unica && x.tem && x.rgb[0] == c.cores_face[0].rgb[0] && x.rgb[1] == c.cores_face[0].rgb[1] && x.rgb[2] == c.cores_face[0].rgb[2];
        if (unica) { c.cor = c.cores_face[0]; c.cores_face.clear(); }
      protos[k].corpos.push_back(std::move(c));
    }
  }
  for (auto& p : protos) for (auto& c : p.corpos) todos.push_back(&c);
  em_paralelo(todos, extrair_malha);
  resumo.tempos["extracao"] = segundos(t3);

  /* 4) árvore completa e instâncias posicionadas */
  const auto t4 = Relogio::now();
  std::vector<Instancia> inst;
  std::function<bool(const TDF_Label&, const gp_Trsf&, const Cor&, int, const std::string&, No&)> no =
      [&](const TDF_Label& lab, const gp_Trsf& m, const Cor& herdada, int nivel, const std::string& pai, No& out) -> bool {
    if (nivel > 60) return false;
    out.nome = nome_de(lab);
    if (nome_generico(out.nome) && !pai.empty()) out.nome = pai;   // usa o nome do conjunto (material e árvore legíveis)
    Cor cor = cor_label(lab);
    if (!cor.tem) cor = herdada;
    if (XCAFDoc_ShapeTool::IsAssembly(lab)) {
      Rotulos comps;
      XCAFDoc_ShapeTool::GetComponents(lab, comps, false);
      for (int i = 1; i <= comps.Length(); i++) {
        const TDF_Label comp = comps.Value(i);
        TDF_Label ref;
        if (!XCAFDoc_ShapeTool::GetReferredShape(comp, ref)) continue;
        const gp_Trsf mc = m.Multiplied(XCAFDoc_ShapeTool::GetLocation(comp).Transformation());
        Cor cc = cor_label(comp);
        No f;
        if (no(ref, mc, cc.tem ? cc : cor, nivel + 1, out.nome, f)) out.filhos.push_back(std::move(f));
      }
      return !out.filhos.empty();
    }
    auto it = indice_proto.find(entrada_de(lab));
    if (it == indice_proto.end()) return false;
    const Prototipo& p = protos[it->second];
    for (size_t k = 0; k < p.corpos.size(); k++) {
      if (p.corpos[k].idx.empty()) continue;
      out.malhas.push_back(static_cast<int>(inst.size()));
      inst.push_back({it->second, static_cast<int>(k), m, out.nome, p.corpos[k].cor.tem ? p.corpos[k].cor : cor});
    }
    return !out.malhas.empty();
  };
  No raiz;
  for (int i = 1; i <= livres.Length(); i++) {
    No f;
    if (no(livres.Value(i), gp_Trsf(), Cor(), 0, std::string(), f)) raiz.filhos.push_back(std::move(f));
  }
  if (inst.empty()) throw ErroConversao("O arquivo não tem sólidos nem superfícies para mostrar.", true);
  resumo.tempos["montagem"] = segundos(t4);
  // documento (nomes, cores, estrutura) não é mais usado: as formas dos corpos seguem vivas para as medidas
  pecas.clear();
  livres.Clear();
  st.Nullify();
  app->Close(doc);
  doc.Nullify();

  /* 5) medidas exatas e gravação. Em etapas (uso pelo serviço): primeiro a malha, que o visualizador já mostra,
        depois as medidas exatas, calculadas enquanto isso. Sem etapas (arquivo): tudo numa malha só. */
  std::ofstream arquivo;
  if (saida != "-") {
    arquivo.open(fs::u8path(saida), std::ios::binary | std::ios::trunc);
    if (!arquivo) throw ErroConversao("Não foi possível gravar a malha convertida.", false);
  }
  std::ostream& f = saida == "-" ? std::cout : static_cast<std::ostream&>(arquivo);
  auto calcular_medidas = [&] {
    avisar(etapas ? 0.92 : 0.75, "Calculando áreas, volumes e centros de gravidade exatos…");
    const auto tm = Relogio::now();
    em_paralelo(todos, medir);
    resumo.tempos["medidas"] = segundos(tm);
  };
  const auto t5 = Relogio::now();
  if (!etapas) calcular_medidas();
  avisar(etapas ? 0.85 : 0.9, "Gravando a malha…");
  gravar_malha(f, nome_q, raiz, inst, protos, !etapas, etapas, resumo);
  f.flush();
  if (etapas) {
    calcular_medidas();
    gravar_medidas(f, inst, protos, resumo);
    f.flush();
  }
  if (arquivo.is_open()) arquivo.close();
  if (!f || (saida != "-" && arquivo.fail())) throw ErroConversao("Falha ao gravar a malha convertida (disco cheio?).", false);
  resumo.tempos["gravacao"] = segundos(t5) - resumo.tempos["medidas"];
  resumo.tempos["total"] = segundos(t0);
  resumo.corpos = inst.size();
  return resumo;
}

}  // namespace satus
