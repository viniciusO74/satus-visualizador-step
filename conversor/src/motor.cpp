// satus_motor: converte um STEP em malha SATUS. Roda uma conversão e termina (a memória volta toda ao sistema).
//
//   satus_motor ENTRADA.step [SAIDA.satusmalha] [-q rapida|normal|alta]
//   satus_motor --versao
//
// Saída padrão (lida pelo SATUS_Conversor_STEP), uma linha por evento:
//   P <fração 0-1> <texto>          progresso
//   OK <corpos> <triângulos> <s>    concluído
//   ERRO <1 = arquivo inválido | 0> <mensagem>
// Código de saída: 0 concluído, 2 arquivo inválido, 1 outro erro.
#include <chrono>
#include <cstdio>
#include <exception>
#include <string>
#include <vector>

#include "conversao.hpp"
#include "versao.hpp"

#ifdef _WIN32
#include <windows.h>
static std::string utf8(const wchar_t* w) {
  int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
  std::string s(n > 0 ? n - 1 : 0, '\0');
  if (n > 1) WideCharToMultiByte(CP_UTF8, 0, w, -1, s.data(), n, nullptr, nullptr);
  return s;
}
#endif

static int executar(const std::vector<std::string>& a) {
  std::string entrada, saida, qualidade = "normal";
  for (size_t i = 1; i < a.size(); i++) {
    if (a[i] == "--versao" || a[i] == "versao") { std::printf("%s %s (motor)\n", SATUS_NOME, SATUS_VERSAO); return 0; }
    if ((a[i] == "-q" || a[i] == "--qualidade") && i + 1 < a.size()) { qualidade = a[++i]; continue; }
    if (entrada.empty()) entrada = a[i];
    else if (saida.empty()) saida = a[i];
  }
  if (entrada.empty()) {
    std::fprintf(stderr, "Uso: satus_motor ENTRADA.step [SAIDA.satusmalha] [-q rapida|normal|alta]\n");
    return 1;
  }
  if (saida.empty()) {
    const size_t p = entrada.find_last_of('.');
    saida = (p == std::string::npos ? entrada : entrada.substr(0, p)) + ".satusmalha";
  }
  try {
    satus::Resumo r = satus::converter(entrada, saida, qualidade, [](double fr, const std::string& t) {
      std::printf("P %.3f %s\n", fr, t.c_str());
      std::fflush(stdout);
    });
    std::printf("OK %zu %zu %.2f\n", r.corpos, r.triangulos, r.tempos["total"]);
    std::fflush(stdout);
    std::fprintf(stderr, "%s: %zu corpos, %zu triângulos, %zu peças únicas.", saida.c_str(), r.corpos, r.triangulos, r.pecas_unicas);
    for (auto& kv : r.tempos) std::fprintf(stderr, " %s %.2f s;", kv.first.c_str(), kv.second);
    std::fprintf(stderr, "\n");
    return 0;
  } catch (const satus::ErroConversao& e) {
    std::printf("ERRO %d %s\n", e.arquivo_invalido ? 1 : 0, e.what());
    return e.arquivo_invalido ? 2 : 1;
  } catch (const std::exception& e) {
    std::printf("ERRO 0 Erro inesperado no conversor: %s\n", e.what());
    return 1;
  } catch (...) {
    std::printf("ERRO 0 Erro inesperado no conversor.\n");
    return 1;
  }
}

#ifdef _WIN32
int wmain(int argc, wchar_t** argv) {
  SetConsoleOutputCP(CP_UTF8);
  std::vector<std::string> a;
  for (int i = 0; i < argc; i++) a.push_back(utf8(argv[i]));
  return executar(a);
}
#else
int main(int argc, char** argv) { return executar(std::vector<std::string>(argv, argv + argc)); }
#endif
