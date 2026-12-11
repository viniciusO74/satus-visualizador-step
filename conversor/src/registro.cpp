#include "registro.hpp"

#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <ctime>
#include <fstream>
#include <mutex>

namespace fs = std::filesystem;

namespace satus {
namespace {
std::mutex trava;
bool console = false;
const uintmax_t TAMANHO_MAXIMO = 2'000'000;
const int ARQUIVOS_ANTIGOS = 3;
}  // namespace

fs::path pasta_dados() {
  fs::path base;
#ifdef _WIN32
  if (const wchar_t* l = _wgetenv(L"LOCALAPPDATA")) base = l;
#else
  if (const char* h = std::getenv("HOME")) base = fs::path(h) / ".local" / "share";
#endif
  if (base.empty()) base = fs::temp_directory_path();
  fs::path p = base / "SATUS" / "ConversorSTEP";
  std::error_code ec;
  fs::create_directories(p, ec);
  return p;
}

void registro_iniciar(bool tambem_no_console) { console = tambem_no_console; }

void registrar(const char* nivel, const std::string& msg) {
  std::lock_guard<std::mutex> l(trava);
  const fs::path arq = pasta_dados() / "conversor.log";
  std::error_code ec;
  if (fs::exists(arq, ec) && fs::file_size(arq, ec) > TAMANHO_MAXIMO) {
    for (int i = ARQUIVOS_ANTIGOS - 1; i >= 1; i--) {
      fs::path de = arq, para = arq;
      de += "." + std::to_string(i);
      para += "." + std::to_string(i + 1);
      fs::rename(de, para, ec);
    }
    fs::path um = arq;
    um += ".1";
    fs::rename(arq, um, ec);
  }
  const std::time_t t = std::time(nullptr);
  std::tm tm{};
#ifdef _WIN32
  localtime_s(&tm, &t);
#else
  localtime_r(&t, &tm);
#endif
  char quando[32];
  std::strftime(quando, sizeof quando, "%Y-%m-%d %H:%M:%S", &tm);
  const std::string linha = std::string(quando) + " " + nivel + " " + msg + "\n";
  std::ofstream f(arq, std::ios::app | std::ios::binary);
  f << linha;
  if (console) std::fputs(linha.c_str(), stderr);
}

}  // namespace satus
