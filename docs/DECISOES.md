# Decisões

Registro das decisões do responsável (Vinícius Oliveira), com data e motivo.

| Data | Decisão | Motivo |
|---|---|---|
| até 01/12/2026 (v1.3.1) | Visualizador em HTML único, com medidas pela malha, em vez de programa Python com kernel exato | Distribuição simples, sem instalação; perda de precisão em superfícies curvas aceita |
| até 01/12/2026 (v1.3.1) | Peso por corpo com material e densidade importados do STEP; densidade padrão só para corpos sem material | Montagens com materiais diferentes (ex.: P265GH e HARDOX 450) |
| até 01/12/2026 (v1.3.1) | Barras laterais recolhíveis pela seta nas bordas; pesquisa e Recolher/Expandir tudo na estrutura | Mais área de visor |
| até 01/12/2026 (v1.3.1) | Código em GitHub privado com build automático | Rastreabilidade e entrega para manutenção |
| 08/12/2026 | Árvore com todos os níveis de subconjuntos (v1.4.0) | A biblioteca do navegador achatava os níveis abaixo do primeiro |
| 10/12/2026 | Conversor local instalado (OpenCASCADE nativo), mantendo o HTML como visualizador (v1.5.0 + conversor 1.0.0) | Arquivos grandes demoravam mais de 1 minuto. A instalação foi aceita; o HTML continua para a integração com o Atlas e a visualização pelo cliente |
| 10/12/2026 | Colab ou Kaggle descartados como conversor do dia a dia | Mais lentos no total (ambiente recriado a cada sessão), fluxo manual e arquivo do cliente fora da máquina |
| 11/12/2026 | Conversor reescrito em C++ com OpenCASCADE sem VTK (conversor 2.0.0), em dois executáveis: serviço leve sempre ativo e motor que roda só durante a conversão | Instalação de cerca de 1 GB para cerca de 50 MB; serviço parado com cerca de 13 MB de memória no Windows; mesma qualidade (mesma malha e valores exatos) |
| 10/12/2026 | Instalação por usuário, sem administrador; pacote gerado no GitHub Actions; instalação inicial pelo Vinícius e demais máquinas (10 a 20) pelo Abilio | Implantação simples e repetível |

## Pendentes de decisão ou liberação

- Acesso do cliente (só visualizar e medir, sem abrir arquivos): hospedar a malha SATUS (ex.: Cloudflare R2), em link não listado. **Não implementar sem liberação.** Informações necessárias: nome do bucket e endereço público.
- **Assinatura digital dos executáveis (prioritária para a implantação nas 10 a 20 máquinas):** em 11/12/2026 o Controle Inteligente de Aplicativos do Windows 11 bloqueou o conversor sem assinatura, e a primeira instalação só rodou depois que ele foi desativado na máquina. O Azure Artifact Signing (US$ 9,99/mês) não atende: o certificado público só é emitido para organizações dos EUA, Canadá, União Europeia e Reino Unido. Caminho: certificado de assinatura de código (OV) de uma autoridade certificadora; a assinatura entra no workflow `conversor.yml`.
