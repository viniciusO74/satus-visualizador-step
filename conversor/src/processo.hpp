// Execução do motor como processo filho, com entrada, saída e saída de erro separadas (sem arquivos temporários).
#pragma once

#include <cstddef>
#include <memory>
#include <string>
#include <vector>

namespace satus {

class Processo {
 public:
  Processo();
  ~Processo();
  // executavel e argumentos em UTF-8
  bool iniciar(const std::string& executavel, const std::vector<std::string>& args);
  bool escrever(const char* dados, size_t n);   // na entrada padrão do filho
  void fechar_entrada();                        // fim dos dados de entrada
  size_t ler_saida(char* b, size_t n);          // da saída padrão do filho; 0 no fim
  bool ler_linha_erro(std::string& linha);      // da saída de erro do filho; false no fim
  int esperar();                                // código de saída
  void encerrar();                              // força o término (ex.: ao sair do programa)

 private:
  struct Impl;
  std::unique_ptr<Impl> p_;
};

// pasta do executável atual (UTF-8)
std::string pasta_do_executavel();

}  // namespace satus
