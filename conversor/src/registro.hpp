// Registro de funcionamento (log) em %LOCALAPPDATA%\SATUS\ConversorSTEP\conversor.log, até 4 arquivos de 2 MB.
#pragma once

#include <filesystem>
#include <string>

namespace satus {

std::filesystem::path pasta_dados();          // cria se não existir
void registro_iniciar(bool tambem_no_console);
void registrar(const char* nivel, const std::string& msg);
inline void info(const std::string& m) { registrar("INFO", m); }
inline void aviso(const std::string& m) { registrar("AVISO", m); }
inline void erro(const std::string& m) { registrar("ERRO", m); }

}  // namespace satus
