#include "processo.hpp"

#include <filesystem>
#include <iterator>

#ifdef _WIN32
#include <windows.h>
#else
#include <csignal>
#include <spawn.h>
#include <sys/wait.h>
#include <unistd.h>
extern char** environ;
#endif

namespace fs = std::filesystem;

namespace satus {

namespace {
// separa linhas de um fluxo lido em blocos
bool proxima_linha(std::string& buffer, bool fim, std::string& linha) {
  const size_t q = buffer.find('\n');
  if (q != std::string::npos) {
    linha = buffer.substr(0, q);
    if (!linha.empty() && linha.back() == '\r') linha.pop_back();
    buffer.erase(0, q + 1);
    return true;
  }
  if (fim && !buffer.empty()) {
    linha.swap(buffer);
    buffer.clear();
    return true;
  }
  return false;
}
}  // namespace

#ifdef _WIN32
static std::wstring larga(const std::string& s) {
  int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
  std::wstring w(n > 0 ? n - 1 : 0, L'\0');
  if (n > 1) MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, w.data(), n);
  return w;
}

struct Processo::Impl {
  HANDLE entrada = nullptr, saida = nullptr, erro = nullptr;
  PROCESS_INFORMATION pi{};
  std::string buffer_erro;
  bool fim_erro = false;
};

Processo::Processo() : p_(new Impl) {}
Processo::~Processo() {
  for (HANDLE h : {p_->entrada, p_->saida, p_->erro, p_->pi.hProcess, p_->pi.hThread})
    if (h) CloseHandle(h);
}

bool Processo::iniciar(const std::string& executavel, const std::vector<std::string>& args) {
  SECURITY_ATTRIBUTES sa{sizeof sa, nullptr, TRUE};
  HANDLE filho_entrada = nullptr, filho_saida = nullptr, filho_erro = nullptr;
  if (!CreatePipe(&filho_entrada, &p_->entrada, &sa, 1 << 20) || !CreatePipe(&p_->saida, &filho_saida, &sa, 1 << 20) ||
      !CreatePipe(&p_->erro, &filho_erro, &sa, 0))
    return false;
  // as pontas do serviço não são herdadas pelo filho
  SetHandleInformation(p_->entrada, HANDLE_FLAG_INHERIT, 0);
  SetHandleInformation(p_->saida, HANDLE_FLAG_INHERIT, 0);
  SetHandleInformation(p_->erro, HANDLE_FLAG_INHERIT, 0);
  std::wstring cmd = L"\"" + larga(executavel) + L"\"";
  for (auto& a : args) cmd += L" \"" + larga(a) + L"\"";   // argumentos simples, gerados pelo próprio serviço
  STARTUPINFOW si{};
  si.cb = sizeof si;
  si.dwFlags = STARTF_USESTDHANDLES;
  si.hStdInput = filho_entrada;
  si.hStdOutput = filho_saida;
  si.hStdError = filho_erro;
  const BOOL ok = CreateProcessW(nullptr, cmd.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &p_->pi);
  CloseHandle(filho_entrada);
  CloseHandle(filho_saida);
  CloseHandle(filho_erro);
  return ok == TRUE;
}

bool Processo::escrever(const char* d, size_t n) {
  while (n > 0) {
    DWORD w = 0;
    const DWORD bloco = static_cast<DWORD>(n > (size_t(1) << 30) ? (size_t(1) << 30) : n);
    if (!p_->entrada || !WriteFile(p_->entrada, d, bloco, &w, nullptr) || w == 0) return false;
    d += w;
    n -= w;
  }
  return true;
}

void Processo::fechar_entrada() {
  if (p_->entrada) { CloseHandle(p_->entrada); p_->entrada = nullptr; }
}

size_t Processo::ler_saida(char* b, size_t n) {
  DWORD r = 0;
  if (!ReadFile(p_->saida, b, static_cast<DWORD>(n), &r, nullptr)) return 0;
  return r;
}

bool Processo::ler_linha_erro(std::string& linha) {
  for (;;) {
    if (proxima_linha(p_->buffer_erro, p_->fim_erro, linha)) return true;
    if (p_->fim_erro) return false;
    char b[4096];
    DWORD n = 0;
    if (!ReadFile(p_->erro, b, sizeof b, &n, nullptr) || n == 0) p_->fim_erro = true;
    else p_->buffer_erro.append(b, n);
  }
}

int Processo::esperar() {
  if (!p_->pi.hProcess) return -1;
  WaitForSingleObject(p_->pi.hProcess, INFINITE);
  DWORD c = 1;
  GetExitCodeProcess(p_->pi.hProcess, &c);
  return static_cast<int>(c);
}

void Processo::encerrar() {
  if (p_->pi.hProcess) TerminateProcess(p_->pi.hProcess, 1);
}

std::string pasta_do_executavel() {
  wchar_t b[MAX_PATH * 4];
  const DWORD n = GetModuleFileNameW(nullptr, b, static_cast<DWORD>(std::size(b)));
  return fs::path(std::wstring(b, n)).parent_path().u8string();
}

#else

struct Processo::Impl {
  int entrada = -1, saida = -1, erro = -1;
  pid_t pid = -1;
  std::string buffer_erro;
  bool fim_erro = false;
};

Processo::Processo() : p_(new Impl) {}
Processo::~Processo() {
  for (int fd : {p_->entrada, p_->saida, p_->erro})
    if (fd >= 0) close(fd);
}

bool Processo::iniciar(const std::string& executavel, const std::vector<std::string>& args) {
  int e[2], s[2], r[2];
  if (pipe(e) != 0 || pipe(s) != 0 || pipe(r) != 0) return false;
  posix_spawn_file_actions_t fa;
  posix_spawn_file_actions_init(&fa);
  posix_spawn_file_actions_adddup2(&fa, e[0], 0);
  posix_spawn_file_actions_adddup2(&fa, s[1], 1);
  posix_spawn_file_actions_adddup2(&fa, r[1], 2);
  for (int fd : {e[0], e[1], s[0], s[1], r[0], r[1]}) posix_spawn_file_actions_addclose(&fa, fd);
  std::vector<char*> argv;
  argv.push_back(const_cast<char*>(executavel.c_str()));
  for (auto& a : args) argv.push_back(const_cast<char*>(a.c_str()));
  argv.push_back(nullptr);
  const int res = posix_spawn(&p_->pid, executavel.c_str(), &fa, nullptr, argv.data(), environ);
  posix_spawn_file_actions_destroy(&fa);
  close(e[0]);
  close(s[1]);
  close(r[1]);
  p_->entrada = e[1];
  p_->saida = s[0];
  p_->erro = r[0];
  signal(SIGPIPE, SIG_IGN);   // filho que termina antes de ler tudo não derruba o serviço
  return res == 0;
}

bool Processo::escrever(const char* d, size_t n) {
  while (n > 0) {
    const ssize_t w = write(p_->entrada, d, n);
    if (w <= 0) return false;
    d += w;
    n -= static_cast<size_t>(w);
  }
  return true;
}

void Processo::fechar_entrada() {
  if (p_->entrada >= 0) { close(p_->entrada); p_->entrada = -1; }
}

size_t Processo::ler_saida(char* b, size_t n) {
  const ssize_t r = read(p_->saida, b, n);
  return r > 0 ? static_cast<size_t>(r) : 0;
}

bool Processo::ler_linha_erro(std::string& linha) {
  for (;;) {
    if (proxima_linha(p_->buffer_erro, p_->fim_erro, linha)) return true;
    if (p_->fim_erro) return false;
    char b[4096];
    const ssize_t n = read(p_->erro, b, sizeof b);
    if (n <= 0) p_->fim_erro = true;
    else p_->buffer_erro.append(b, static_cast<size_t>(n));
  }
}

int Processo::esperar() {
  if (p_->pid <= 0) return -1;
  int st = 0;
  waitpid(p_->pid, &st, 0);
  return WIFEXITED(st) ? WEXITSTATUS(st) : 1;
}

void Processo::encerrar() {
  if (p_->pid > 0) kill(p_->pid, SIGTERM);
}

std::string pasta_do_executavel() { return fs::canonical("/proc/self/exe").parent_path().u8string(); }

#endif

}  // namespace satus
