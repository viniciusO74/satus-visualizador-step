// Conversão STEP -> malha SATUS (formato 1, docs/FORMATO_MALHA.md), com OpenCASCADE.
//
// Mesma saída do conversor anterior (Python), para o visualizador seguir igual:
// - árvore completa da montagem (todos os níveis), nomes das peças e conjuntos, cores;
// - triângulos agrupados por face (vértices próprios por face), orientação para fora do sólido;
// - volume, área, centro de gravidade e área de cada face exatos (BRepGProp).
// Peças repetidas são malhadas e medidas uma vez; cada instância recebe a posição da montagem.
#pragma once

#include <cstdint>
#include <functional>
#include <map>
#include <stdexcept>
#include <string>

namespace satus {

// erro com mensagem pronta para o usuário; arquivo_invalido = o STEP não pôde ser lido
struct ErroConversao : std::runtime_error {
  bool arquivo_invalido;
  ErroConversao(const std::string& m, bool invalido) : std::runtime_error(m), arquivo_invalido(invalido) {}
};

using Progresso = std::function<void(double fracao, const std::string& texto)>;

struct Resumo {
  size_t corpos = 0, triangulos = 0, pecas_unicas = 0;
  std::map<std::string, double> tempos;  // segundos por etapa
};

// Lê `entrada` (caminho UTF-8) e grava a malha SATUS em `saida` (caminho UTF-8).
// qualidade: "alta", "normal", "leve" ou "muito_leve" (mesmos parâmetros do visualizador).
// etapas: grava primeiro a malha (sem medidas) e depois as medidas exatas ("SATUSMED"), para o visualizador
// mostrar o modelo antes; sem etapas, uma malha só, já com as medidas. "-" = entrada/saída padrão.
Resumo converter(const std::string& entrada, const std::string& saida, const std::string& qualidade,
                 const Progresso& progresso, bool etapas = false);

}  // namespace satus
