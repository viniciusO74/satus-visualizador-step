// Execução do motor como processo filho, lendo a saída linha a linha.
#pragma once

#include <memory>
#include <string>
#include <vector>

namespace satus {

class Processo {
 public:
  Processo();
  ~Processo();
  // executavel e argumentos em UTF-8; saída padrão e de erro chegam juntas em ler_linha
  bool iniciar(const std::string& executavel, const std::vector<std::string>& args);
  bool ler_linha(std::string& linha);   // false no fim da saída
  int esperar();                        // código de saída
  void encerrar();                      // força o término (ex.: ao sair do programa)

 private:
  struct Impl;
  std::unique_ptr<Impl> p_;
};

// pasta do executável atual (UTF-8)
std::string pasta_do_executavel();

}  // namespace satus
