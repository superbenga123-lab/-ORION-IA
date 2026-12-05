# R02 — Mapa da interface desktop e funcionalidades reais

**Fontes primárias:** `01-INTERFACE/index.html`, `src/renderer/pro-shell.js`, `preload.js`, `main.js`.  
**Estado:** inventário estático; sem execução visual nesta sessão.

## 1. Entry point e renderizador ativo

- Pacote: `01-INTERFACE/package.json`, name `orion-ia-desktop`, version `0.2.9`, main `main.js`.
- Página: `01-INTERFACE/index.html`.
- Scripts ativos selecionados pela página: `src/renderer/plan-preview.js` e `src/renderer/pro-shell.js`.
- Shell principal é PRO. Arquivos legacy `renderer.js`, `p0-shell.js`, template anterior e protótipos em `90-ARQUIVO-TECNICO` são mantidos como material legado/arquivo; não devem ser confundidos com runtime ativo.
- CSP local bloqueia conexões diretas do renderer (`connect-src 'none'`); ações passam por preload e IPC.

## 2. Mapa de módulos visíveis

| Área/painel | Operações identificadas | Estado |
|---|---|---|
| Chat | Enviar mensagem, streaming, cancelamento por requestId, cópia, anexos e exportação | Implementado no bridge/Main |
| Projetos | Listar/criar/selecionar/adicionar pasta/arquivar/restaurar/remover | Implementado; workspace read-only na seleção nova |
| Sessões | Histórico, renomear, arquivar/restaurar, ramificar, remover | Implementado via HistoryStore/SessionManager |
| Agente | Seleção e política, ORION Geral | Implementado; catálogo rastreado tem somente agente geral |
| Provedor | NVIDIA NIM, salvar/testar chave, atualizar catálogo, selecionar modelo, usar local/remover | Implementado, sem credencial incluída |
| Modelos locais | Catálogo GGUF, diretório, validar/aplicar, status servidor, descarregar modelo | Implementado; depende de binário/modelo externo |
| Pastas autorizadas | Escolher, listar, persistir opção, ativar por conversa, permissões read/write/destructive, planejar exclusão/move | Implementado; confirmações no Main |
| Preview de código | Listar fontes permitidas, ler conteúdo de arquivo no workspace, preview de interface/código | Implementado como leitura/preview |
| Diff | Colar diff, renderizar unificado/lado a lado, navegar hunks | Implementado como visualizador; não aplica diff a arquivo |
| Ferramentas/MCP | Lista/atividade/aprovação de tool calls, painel MCP e console | Implementação no Main; exposição direta depende do preload/feature. |
| Preferências | Tema/densidade/fonte, sidebar, preferências de chat e acessibilidade | Implementado |
| Busca web | Controle visível indisponível | Desabilitado |
| Browser/cookies/histórico externo | Controle visível indisponível | Desabilitado |
| Voz | Não há backend de voz ativo | Desabilitado |
| Subagente de visão | Sem serviço de visão | Desabilitado |
| Memória cross-session | Sem backend compartilhado | Desabilitado |
| Shell PowerShell/CMD | Seletor e ação disabled; shell:false é política | Desabilitado |
| Billing/dispositivos remotos | Sem backend | Desabilitado |
| Download e busca de modelos remotos | Botões disabled | Desabilitado |
| GPU/hot-swap/múltiplas instâncias | Campos readonly/disabled e feature flags false | Desabilitado |

## 3. Provedores: diferença entre cópia e execução

O texto da tela em `01-INTERFACE/index.html` afirma suporte a NVIDIA NIM, Groq, Gemini, OpenRouter, Cloudflare, Mistral, Cohere e endpoints OpenAI-compatíveis. O código da shell PRO define `PROVIDER_IDS = ['local', 'nvidia']`; a validação de credencial e modelo do Main aceita apenas `nvidia`. Logo, os outros registros no CloudProviderService não são selecionáveis no runtime desta versão.

**Classificação:** discrepância de UI/serviço; P2. O relatório de provedor detalha a matriz.

## 4. Há editor profissional?

**Não identificado nesta versão.** O que existe:
- source preview por allowlist ou workspace;
- leitura de arquivos autorizados;
- copy source;
- diff renderer para texto colado;
- painel de política de execução.

O que não foi encontrado no preload/shell analisados:
- buffer de documento editável com dirty state;
- save via expectedHash/WriteService;
- conflito de versão e three-way merge;
- LSP (diagnostics, hover, rename, references);
- editor Monaco/CodeMirror embutido;
- fluxo de patch proposto/aprovado aplicado ao arquivo.

Portanto, não apresentar preview de código como editor. A especificação R01 do editor segue como projeto documental não implementado.

## 5. Acessibilidade e responsividade

O HTML tem labels, aria-live/role em status, disabled/aria-disabled em controles não funcionais e atalhos/eventos no shell. Não houve validação visual, keyboard-only, screen reader, contraste, resize da janela ou automação E2E nesta rodada. O teste E2E de “responsive” muda viewport da página conectada a CDP; não redimensiona a BrowserWindow Electron real, portanto não prova responsividade do produto.

## 6. Estado funcional real

Separar:
- **IMPLEMENTADO NO CÓDIGO:** handlers e bridge existem.
- **HABILITADO:** feature flag true e controle exposto.
- **DESABILITADO:** flag false ou controle readonly/disabled.
- **NOT RUN:** não foi exercitado na aplicação nesta auditoria.

A tabela acima representa presença e configuração estática; nenhum botão foi clicado nesta rodada.