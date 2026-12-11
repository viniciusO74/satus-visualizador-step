#include "bandeja.hpp"

#include "versao.hpp"

#ifdef _WIN32
#include <windows.h>
#include <shellapi.h>

#include <string>

namespace satus {
namespace {
const UINT MSG_ICONE = WM_APP + 1;
const UINT CMD_PASTA = 101, CMD_SAIR = 102;
UINT msg_barra_recriada = 0;
HWND janela = nullptr;
NOTIFYICONDATAW nid{};
int porta_atual = 0;
std::wstring pasta;

std::wstring larga(const char* s) {
  int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, nullptr, 0);
  std::wstring w(n > 0 ? n - 1 : 0, L'\0');
  if (n > 1) MultiByteToWideChar(CP_UTF8, 0, s, -1, w.data(), n);
  return w;
}

void adicionar_icone() {
  nid = {};
  nid.cbSize = sizeof nid;
  nid.hWnd = janela;
  nid.uID = 1;
  nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
  nid.uCallbackMessage = MSG_ICONE;
  nid.hIcon = static_cast<HICON>(LoadImageW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(1), IMAGE_ICON,
                                            GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), 0));
  const std::wstring dica = larga(SATUS_NOME " " SATUS_VERSAO);
  wcsncpy_s(nid.szTip, dica.c_str(), _TRUNCATE);
  Shell_NotifyIconW(NIM_ADD, &nid);
}

void mostrar_menu() {
  HMENU m = CreatePopupMenu();
  AppendMenuW(m, MF_STRING | MF_GRAYED, 0, larga(SATUS_NOME " " SATUS_VERSAO).c_str());
  AppendMenuW(m, MF_STRING | MF_GRAYED, 0, (L"Ativo nesta máquina (porta " + std::to_wstring(porta_atual) + L")").c_str());
  AppendMenuW(m, MF_SEPARATOR, 0, nullptr);
  AppendMenuW(m, MF_STRING, CMD_PASTA, L"Abrir pasta de registros");
  AppendMenuW(m, MF_STRING, CMD_SAIR, L"Sair");
  POINT p;
  GetCursorPos(&p);
  SetForegroundWindow(janela);   // sem isso o menu não fecha ao clicar fora
  TrackPopupMenu(m, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, p.x, p.y, 0, janela, nullptr);
  PostMessageW(janela, WM_NULL, 0, 0);
  DestroyMenu(m);
}

LRESULT CALLBACK proc(HWND h, UINT msg, WPARAM w, LPARAM l) {
  if (msg == MSG_ICONE) {
    if (LOWORD(l) == WM_RBUTTONUP || LOWORD(l) == WM_LBUTTONUP) mostrar_menu();
    return 0;
  }
  if (msg == WM_COMMAND) {
    if (LOWORD(w) == CMD_PASTA) ShellExecuteW(nullptr, L"open", pasta.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
    if (LOWORD(w) == CMD_SAIR) PostQuitMessage(0);
    return 0;
  }
  if (msg_barra_recriada && msg == msg_barra_recriada) {   // Explorer reiniciado: recoloca o ícone
    adicionar_icone();
    return 0;
  }
  return DefWindowProcW(h, msg, w, l);
}
}  // namespace

void bandeja_executar(int porta, const std::filesystem::path& pasta_registros) {
  porta_atual = porta;
  pasta = pasta_registros.wstring();
  msg_barra_recriada = RegisterWindowMessageW(L"TaskbarCreated");
  WNDCLASSW wc{};
  wc.lpfnWndProc = proc;
  wc.hInstance = GetModuleHandleW(nullptr);
  wc.lpszClassName = L"SATUSConversorSTEP";
  RegisterClassW(&wc);
  janela = CreateWindowW(wc.lpszClassName, L"SATUS Conversor STEP", 0, 0, 0, 0, 0, nullptr, nullptr, wc.hInstance, nullptr);
  adicionar_icone();
  MSG m;
  while (GetMessageW(&m, nullptr, 0, 0) > 0) {
    TranslateMessage(&m);
    DispatchMessageW(&m);
  }
  Shell_NotifyIconW(NIM_DELETE, &nid);
  if (nid.hIcon) DestroyIcon(nid.hIcon);
  DestroyWindow(janela);
}

void bandeja_parar() {
  if (janela) PostMessageW(janela, WM_COMMAND, CMD_SAIR, 0);
}

}  // namespace satus

#else

#include <condition_variable>
#include <mutex>

namespace satus {
namespace {
std::mutex m;
std::condition_variable cv;
bool parar = false;
}  // namespace
void bandeja_executar(int, const std::filesystem::path&) {
  std::unique_lock<std::mutex> l(m);
  cv.wait(l, [] { return parar; });
}
void bandeja_parar() {
  { std::lock_guard<std::mutex> l(m); parar = true; }
  cv.notify_all();
}
}  // namespace satus

#endif
