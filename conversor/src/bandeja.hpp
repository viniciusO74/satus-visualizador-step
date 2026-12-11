// Ícone na área de notificação do Windows (perto do relógio): versão, estado, pasta de registros e Sair.
#pragma once

#include <filesystem>
#include <functional>

namespace satus {

// Mostra o ícone e roda o laço de mensagens até o usuário escolher Sair ou `parar()` ser chamado.
// Fora do Windows não há ícone: espera até `parar()`.
void bandeja_executar(int porta, const std::filesystem::path& pasta_registros);
void bandeja_parar();

}  // namespace satus
