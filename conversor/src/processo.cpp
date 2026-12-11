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

#ifdef _WIN32
static std::wstring larga(const std::string& s) {
  int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
  std::wstring w(n > 0 ? n - 1 : 0, L'\0');
  if (n > 1) MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, w.data(), n);
  return w;
}

struct Processo::Impl {
  HANDLE leitura = nullptr;
  PROCESS_INFORMATION pi{};
  std::string buffer;
  bool fim = false;
};

Processo::Processo() : p_(new Impl) {}
Processo::~Processo() {
  if (p_->leitura) CloseHandle(p_->leitura);
  if (p_->pi.hProcess) CloseHandle(p_->pi.hProcess);
  if (p_->pi.hThread) CloseHandle(p_->pi.hThread);
}

bool Processo::iniciar(const std::string& executavel, const std::vector<std::string>& args) {
  SECURITY_ATTRIBUTES sa{sizeof sa, nullptr, TRUE};
  HANDLE escrita = nullptr;
  if (!CreatePipe(&p_->leitura, &escrita, &sa, 0)) return false;
  SetHandleInformation(p_->leitura, HANDLE_FLAG_INHERIT, 0);
  std::wstring cmd = L"\"" + larga(executavel) + L"\"";
  for (auto& a : args) cmd += L" \"" + larga(a) + L"\"";   // caminhos sem aspas (gerados pelo próprio serviço)
  STARTUPINFOW si{};
  si.cb = sizeof si;
  si.dwFlags = STARTF_USESTDHANDLES;
  si.hStdOutput = escrita;
  si.hStdError = escrita;
  si.hStdInput = nullptr;
  const BOOL ok = CreateProcessW(nullptr, cmd.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW,
                                 nullptr, nullptr, &si, &p_->pi);
  CloseHandle(escrita);
  return ok == TRUE;
}

bool Processo::ler_linha(std::string& linha) {
  for (;;) {
    const size_t q = p_->buffer.find('\n');
    if (q != std::string::npos) {
      linha = p_->buffer.substr(0, q);
      if (!linha.empty() && linha.back() == '\r') linha.pop_back();
      p_->buffer.erase(0, q + 1);
      return true;
    }
    if (p_->fim) {
      if (p_->buffer.empty()) return false;
      linha.swap(p_->buffer);
      p_->buffer.clear();
      return true;
    }
    char b[4096];
    DWORD n = 0;
    if (!ReadFile(p_->leitura, b, sizeof b, &n, nullptr) || n == 0) p_->fim = true;
    else p_->buffer.append(b, n);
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
  int leitura = -1;
  pid_t pid = -1;
  std::string buffer;
  bool fim = false;
};

Processo::Processo() : p_(new Impl) {}
Processo::~Processo() {
  if (p_->leitura >= 0) close(p_->leitura);
}

bool Processo::iniciar(const std::string& executavel, const std::vector<std::string>& args) {
  int fd[2];
  if (pipe(fd) != 0) return false;
  posix_spawn_file_actions_t fa;
  posix_spawn_file_actions_init(&fa);
  posix_spawn_file_actions_adddup2(&fa, fd[1], 1);
  posix_spawn_file_actions_adddup2(&fa, fd[1], 2);
  posix_spawn_file_actions_addclose(&fa, fd[0]);
  std::vector<char*> argv;
  argv.push_back(const_cast<char*>(executavel.c_str()));
  for (auto& a : args) argv.push_back(const_cast<char*>(a.c_str()));
  argv.push_back(nullptr);
  const int r = posix_spawn(&p_->pid, executavel.c_str(), &fa, nullptr, argv.data(), environ);
  posix_spawn_file_actions_destroy(&fa);
  close(fd[1]);
  p_->leitura = fd[0];
  return r == 0;
}

bool Processo::ler_linha(std::string& linha) {
  for (;;) {
    const size_t q = p_->buffer.find('\n');
    if (q != std::string::npos) {
      linha = p_->buffer.substr(0, q);
      p_->buffer.erase(0, q + 1);
      return true;
    }
    if (p_->fim) {
      if (p_->buffer.empty()) return false;
      linha.swap(p_->buffer);
      p_->buffer.clear();
      return true;
    }
    char b[4096];
    const ssize_t n = read(p_->leitura, b, sizeof b);
    if (n <= 0) p_->fim = true;
    else p_->buffer.append(b, static_cast<size_t>(n));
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
