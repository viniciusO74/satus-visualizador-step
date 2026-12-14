// SATUS_Conversor_STEP: serviço local em segundo plano. Não carrega o OpenCASCADE: parado, usa poucos MB.
// A cada arquivo, chama o satus_motor (processo separado), que converte e termina.
//
//   GET  /estado      -> {"nome","versao","formato","ocupado"}
//   GET  /progresso   -> {"ativo","txt","fr","segundos"}
//   POST /converter?qualidade=rapida|normal|alta   corpo: bytes do STEP -> malha SATUS (application/octet-stream)
//
// Atende só 127.0.0.1. Aceita pedidos do visualizador aberto do disco (origem "null"), de páginas locais
// e das origens em SATUS_ORIGENS (separadas por vírgula, ex.: https://atlas.satusequipamentos.com.br).
//
// Linha de comando: SATUS_Conversor_STEP [--porta N] [--sem-bandeja] [--console]
#include <atomic>
#include <cctype>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <mutex>
#include <set>
#include <sstream>
#include <string>
#include <thread>

#include <httplib.h>

#include "bandeja.hpp"
#include "processo.hpp"
#include "registro.hpp"
#include "versao.hpp"

namespace fs = std::filesystem;
using namespace satus;

namespace {

const size_t TAMANHO_MAXIMO = size_t(1024) * 1024 * 1024;   // 1 GB

struct Estado {
  std::mutex m;
  std::atomic<bool> ativo{false};
  std::string txt;
  double fr = 0;
  std::chrono::steady_clock::time_point inicio;
} estado;

Processo* motor_atual = nullptr;
std::mutex m_motor;

std::string json_texto(const std::string& s) {
  std::string o = "\"";
  for (unsigned char c : s) {
    if (c == '"') o += "\\\"";
    else if (c == '\\') o += "\\\\";
    else if (c < 0x20) { char b[8]; std::snprintf(b, sizeof b, "\\u%04x", c); o += b; }
    else o += static_cast<char>(c);
  }
  return o + "\"";
}

std::string sem_barra(std::string s) {
  while (!s.empty() && s.back() == '/') s.pop_back();
  return s;
}

std::set<std::string> origens_extras() {
  std::set<std::string> r;
  if (const char* e = std::getenv("SATUS_ORIGENS")) {
    std::stringstream ss(e);
    std::string o;
    while (std::getline(ss, o, ',')) {
      o.erase(0, o.find_first_not_of(" \t"));
      o.erase(o.find_last_not_of(" \t") + 1);
      if (!o.empty()) r.insert(sem_barra(o));
    }
  }
  return r;
}

bool origem_ok(const httplib::Request& req) {
  if (!req.has_header("Origin")) return true;   // chamada direta (sem navegador)
  const std::string o = sem_barra(req.get_header_value("Origin"));
  if (o == "null") return true;
  static const std::set<std::string> extras = origens_extras();
  if (extras.count(o)) return true;
  for (const char* base : {"http://localhost", "https://localhost", "http://127.0.0.1", "https://127.0.0.1"}) {
    const std::string b = base;
    if (o == b || (o.rfind(b + ":", 0) == 0 && o.find('/', b.size()) == std::string::npos)) return true;
  }
  return false;
}

void cors(const httplib::Request& req, httplib::Response& res) {
  if (!req.has_header("Origin") || !origem_ok(req)) return;
  res.set_header("Access-Control-Allow-Origin", req.get_header_value("Origin"));
  res.set_header("Vary", "Origin");
  res.set_header("Access-Control-Allow-Private-Network", "true");
  res.set_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.set_header("Access-Control-Allow-Headers", "Content-Type, X-Nome-Arquivo");
  res.set_header("Access-Control-Expose-Headers", "X-Tempo-Conversao");
  res.set_header("Access-Control-Max-Age", "600");
  res.set_header("Cache-Control", "no-store");
}

void json(const httplib::Request& req, httplib::Response& res, int status, const std::string& corpo) {
  cors(req, res);
  res.status = status;
  res.set_content(corpo, "application/json; charset=utf-8");
}

std::string decodificar_url(const std::string& s) {
  std::string o;
  for (size_t i = 0; i < s.size(); i++) {
    if (s[i] == '%' && i + 2 < s.size() && std::isxdigit(static_cast<unsigned char>(s[i + 1])) &&
        std::isxdigit(static_cast<unsigned char>(s[i + 2]))) {
      o += static_cast<char>(std::stoi(s.substr(i + 1, 2), nullptr, 16));
      i += 2;
    } else o += s[i];
  }
  return o;
}

void atualizar(double fr, const std::string& txt) {
  std::lock_guard<std::mutex> l(estado.m);
  estado.fr = fr;
  estado.txt = txt;
}

std::string qualidade_valida(const std::string& q) {
  if (q == "alta" || q == "leve" || q == "muito_leve") return q;
  if (q == "rapida") return "leve";      // nome usado até a versão 2.0
  return "normal";
}

// Uma conversão em andamento. Vive até o fim do envio da resposta (a malha sai em partes, enquanto o motor trabalha).
struct Conversao {
  Processo p;
  std::thread t_erro;
  std::string nome, q, msg_erro;
  std::atomic<bool> ok{false}, invalido{false};
  std::vector<char> pendente, buf = std::vector<char>(1 << 20);
  size_t enviados = 0;
  bool terminou = false;
  void finalizar(bool forcar) {
    if (terminou) return;
    terminou = true;
    { std::lock_guard<std::mutex> l(m_motor); if (motor_atual == &p) motor_atual = nullptr; }   // antes de esperar: /cancelar não toca processo já encerrado
    if (forcar) p.encerrar();
    if (t_erro.joinable()) t_erro.join();
    const int codigo = p.esperar();
    const double dt = std::chrono::duration<double>(std::chrono::steady_clock::now() - estado.inicio).count();
    char t[32];
    std::snprintf(t, sizeof t, "%.2f", dt);
    if (ok && codigo == 0) info("Concluído " + nome + " em " + t + " s, " + std::to_string(enviados / 1048576) + " MB enviados");
    else erro("Conversão de " + nome + " incompleta após " + t + " s (" + (forcar ? std::string("envio interrompido") : msg_erro.empty() ? "código " + std::to_string(codigo) : msg_erro) + ")");
    atualizar(0, "");
    estado.ativo = false;
  }
};

// O STEP vai direto do pedido HTTP para a entrada do motor, e a saída do motor vai direto para a resposta:
// sem arquivos temporários (o antivírus não reexamina o STEP nem a malha, e nada do cliente fica no disco).
// Em etapas (pedido pelo visualizador): a malha sai primeiro (o modelo já aparece) e as medidas exatas depois.
void converter(const httplib::Request& req, httplib::Response& res, const httplib::ContentReader& leitor,
               const std::string& motor) {
  if (estado.ativo.exchange(true)) {
    leitor([](const char*, size_t) { return true; });
    json(req, res, 409, "{\"erro\":\"O conversor está ocupado com outro arquivo. Tente de novo em instantes.\"}");
    return;
  }
  { std::lock_guard<std::mutex> l(estado.m); estado.inicio = std::chrono::steady_clock::now(); }
  atualizar(0.02, "Recebendo o arquivo…");
  auto ctx = std::make_shared<Conversao>();
  ctx->q = qualidade_valida(req.has_param("qualidade") ? req.get_param_value("qualidade") : "normal");
  ctx->nome = decodificar_url(req.get_header_value("X-Nome-Arquivo"));
  auto falhar = [&](int status, const std::string& msg) {
    json(req, res, status, "{\"erro\":" + json_texto(msg) + "}");
  };
  if (req.get_header_value("Content-Length") == "0") {
    leitor([](const char*, size_t) { return true; });
    ctx->terminou = true; atualizar(0, ""); estado.ativo = false;
    falhar(400, "Arquivo vazio.");
    return;
  }
  // etapas=1: visualizador 1.7 ou mais novo (malha primeiro, medidas depois); sem ele, tudo numa malha só (1.6)
  std::vector<std::string> args{"-", "-", "-q", ctx->q};
  if (req.has_param("etapas") && req.get_param_value("etapas") == "1") args.push_back("--etapas");
  if (!ctx->p.iniciar(motor, args)) {
    leitor([](const char*, size_t) { return true; });
    erro("Não foi possível iniciar o motor: " + motor);
    ctx->terminou = true; atualizar(0, ""); estado.ativo = false;
    falhar(500, "Não foi possível iniciar o motor de conversão. Reinstale o conversor.");
    return;
  }
  { std::lock_guard<std::mutex> l(m_motor); motor_atual = &ctx->p; }
  Conversao* c = ctx.get();
  c->t_erro = std::thread([c] {
    std::string linha;
    while (c->p.ler_linha_erro(linha)) {
      if (linha.rfind("P ", 0) == 0) {
        const size_t e = linha.find(' ', 2);
        if (e != std::string::npos) atualizar(std::atof(linha.substr(2, e - 2).c_str()), linha.substr(e + 1));
      } else if (linha.rfind("OK ", 0) == 0) {
        c->ok = true;
      } else if (linha.rfind("ERRO ", 0) == 0 && linha.size() > 7) {
        c->invalido = linha[5] == '1';
        c->msg_erro = linha.substr(7);
      } else if (!linha.empty()) {
        info("motor: " + linha);
      }
    }
  });
  size_t recebido = 0;
  bool enviando = true;
  leitor([&](const char* d, size_t n) {
    recebido += n;
    if (enviando) enviando = c->p.escrever(d, n);   // motor encerrado antes do fim: o resto é descartado
    return true;
  });
  c->p.fechar_entrada();
  info("Convertendo " + (c->nome.empty() ? std::string("arquivo") : c->nome) + " (" + std::to_string(recebido / 1048576) +
       " MB, " + c->q + ")");

  // espera o começo da malha; se o motor terminar sem nada, é erro (arquivo inválido ou falha)
  const size_t n = c->p.ler_saida(c->buf.data(), c->buf.size());
  if (n == 0) {
    c->finalizar(false);
    const std::string msg = c->msg_erro.empty() ? "O motor de conversão terminou com erro." : c->msg_erro;
    (c->invalido ? aviso : erro)("Falha em " + c->nome + ": " + msg);
    falhar(c->invalido ? 422 : 500, msg);
    return;
  }
  c->pendente.assign(c->buf.begin(), c->buf.begin() + static_cast<long>(n));
  char t[32];
  std::snprintf(t, sizeof t, "%.2f", std::chrono::duration<double>(std::chrono::steady_clock::now() - estado.inicio).count());
  cors(req, res);
  res.set_header("X-Tempo-Conversao", t);
  res.set_chunked_content_provider(
      "application/octet-stream",
      [ctx](size_t, httplib::DataSink& sink) {
        if (!ctx->pendente.empty()) {
          const bool r = sink.write(ctx->pendente.data(), ctx->pendente.size());
          ctx->enviados += ctx->pendente.size();
          ctx->pendente.clear();
          return r;
        }
        const size_t m = ctx->p.ler_saida(ctx->buf.data(), ctx->buf.size());
        if (m > 0) { ctx->enviados += m; return sink.write(ctx->buf.data(), m); }
        ctx->finalizar(false);   // fim da saída do motor: malha e medidas enviadas (ou medidas ausentes, se ele falhou)
        sink.done();
        return true;
      },
      [ctx](bool) { ctx->finalizar(true); });   // navegador fechou antes do fim: encerra o motor
}

}  // namespace

int main(int argc, char** argv) {
  int porta = SATUS_PORTA_PADRAO;
  bool com_bandeja = true, console = false;
  for (int i = 1; i < argc; i++) {
    const std::string a = argv[i];
    if (a == "--porta" && i + 1 < argc) porta = std::atoi(argv[++i]);
    else if (a == "--sem-bandeja") com_bandeja = false;
    else if (a == "--console") console = true;
  }
#ifndef _WIN32
  com_bandeja = false;
  console = true;
#endif
  registro_iniciar(console);
  const std::string motor = (fs::u8path(pasta_do_executavel()) /
#ifdef _WIN32
                             "satus_motor.exe"
#else
                             "satus_motor"
#endif
                             ).u8string();
  // pasta de temporários das versões até a 2.0 (hoje não se grava mais nada em disco)
  std::error_code ec;
  fs::remove_all(pasta_dados() / "tmp", ec);

  httplib::Server svr;
  svr.set_payload_max_length(TAMANHO_MAXIMO);
  svr.set_read_timeout(60, 0);
  svr.set_write_timeout(60, 0);
  svr.set_pre_routing_handler([](const httplib::Request& req, httplib::Response& res) {
    if (origem_ok(req)) return httplib::Server::HandlerResponse::Unhandled;
    aviso("Origem recusada: " + req.get_header_value("Origin"));
    res.status = 403;
    res.set_content("{\"erro\":\"Origem não permitida.\"}", "application/json; charset=utf-8");
    return httplib::Server::HandlerResponse::Handled;
  });
  svr.Options(R"(.*)", [](const httplib::Request& req, httplib::Response& res) { cors(req, res); res.status = 204; });
  svr.Get("/estado", [](const httplib::Request& req, httplib::Response& res) {
    json(req, res, 200, std::string("{\"nome\":\"" SATUS_NOME "\",\"versao\":\"" SATUS_VERSAO "\",\"formato\":") +
                            std::to_string(SATUS_FORMATO_MALHA) + ",\"ocupado\":" + (estado.ativo ? "true" : "false") + "}");
  });
  svr.Get("/progresso", [](const httplib::Request& req, httplib::Response& res) {
    std::lock_guard<std::mutex> l(estado.m);
    const double s = estado.ativo ? std::chrono::duration<double>(std::chrono::steady_clock::now() - estado.inicio).count() : 0;
    char b[64];
    std::snprintf(b, sizeof b, ",\"fr\":%.3f,\"segundos\":%.1f}", estado.fr, s);
    json(req, res, 200, std::string("{\"ativo\":") + (estado.ativo ? "true" : "false") + ",\"txt\":" + json_texto(estado.txt) + b);
  });
  // o visualizador abriu outro arquivo antes de receber as medidas do anterior: encerra o motor já
  // (sem isso, a interrupção só seria notada quando o motor voltasse a enviar dados)
  svr.Post("/cancelar", [](const httplib::Request& req, httplib::Response& res) {
    bool havia = false;
    { std::lock_guard<std::mutex> l(m_motor); if (motor_atual) { motor_atual->encerrar(); havia = true; } }
    if (havia) info("Conversão cancelada pelo visualizador");
    json(req, res, 200, std::string("{\"cancelada\":") + (havia ? "true" : "false") + "}");
  });
  svr.Post("/converter", [&motor](const httplib::Request& req, httplib::Response& res, const httplib::ContentReader& leitor) {
    converter(req, res, leitor, motor);
  });

  if (!svr.bind_to_port("127.0.0.1", porta)) {
    erro("Porta " + std::to_string(porta) + " ocupada: o conversor já está aberto ou outro programa usa a porta.");
    return 1;
  }
  info(std::string(SATUS_NOME " " SATUS_VERSAO " ativo em http://127.0.0.1:") + std::to_string(porta));
  if (!com_bandeja) {
    svr.listen_after_bind();
    return 0;
  }
  std::thread t([&svr] { svr.listen_after_bind(); });
  bandeja_executar(porta, pasta_dados());
  info("Encerrado pelo usuário.");
  { std::lock_guard<std::mutex> l(m_motor); if (motor_atual) motor_atual->encerrar(); }
  svr.stop();
  t.join();
  return 0;
}
