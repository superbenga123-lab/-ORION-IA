# R02 — Matriz de segurança e riscos

**Âmbito:** análise estática do snapshot GitHub.  
**Sem pentest dinâmico:** nenhum teste invasivo, teste destrutivo, exploração ou credencial real foi utilizado.

## 1. Ativos e fronteiras

| Ativo | Fronteira/proprietário | Evidência |
|---|---|---|
| Segredo NVIDIA | Main / CloudProviderService / Electron safeStorage | chave não retorna ao renderer; config de provedores é gitignored |
| Arquivos de projeto | AccessPolicy + FolderAccessManager + WorkspaceSession | path lexical/físico e permissões por conversa |
| Mutação de arquivo | WriteService | expectedHash, backup, audit, recovery |
| Ferramentas | ToolManager / ToolBroker / MCP Host | registry, SHA pinning, args sem shell, roots confinados |
| Processo local | LocalServerSupervisor | bind loopback, token, process ownership |
| Sessão/conversa | HistoryStore / SessionManager / WorkspaceSession | IDs e estado separados |
| Plugins | Kernel/Kernel Core TS | extensão declarativa; não integrada ao startup Electron verificado |

## 2. Controles encontrados no caminho ativo CJS/Electron

1. BrowserWindow com contextIsolation, nodeIntegration false, sandbox e webSecurity.
2. Preload expõe API allowlisted, não ipcRenderer bruto.
3. Main autentica IPC pelo sender, frame principal e URL local.
4. CSP do renderer bloqueia connect-src direta.
5. AccessPolicy usa resolução física realpath, lstat e reparse point check fail-closed.
6. FolderAccessManager separa read/write/destructive; destructive exige write + confirmação nativa.
7. MCP Host usa shell:false, args definidos, --read-only, --confine-roots e allowlist de ambiente.
8. MCP Gateway filtra MCP para read-only; operações nativas de escrita passam pelo WriteService.
9. WriteService exige expectedHash em mutações, verifica identidade física, cria backups e audit JSONL, usa temporário/rename e tenta recovery.
10. CloudProviderService usa HTTPS, bloqueia hosts internos em DNS vetting quando enabled, rejeita redirects, limita resposta, timeout e sanitiza chaves.
11. Consentimento remoto é volátil por sessão/modelo e é revogado em transição local/rotação/removal/dispose.

Esses controles foram localizados no código. Não foram testados por execução em Windows nem submetidos a pen test.

## 3. Riscos por severidade

| ID | Pri. | Achado | Evidência | Impacto potencial | Ativo? | Confiança |
|---|---|---|---|---|---|---|
| SEC-01 | P1 | Kernel Core TS contém caminho de escrita/exclusão direta; ToolBroker não usa WriteService CJS | plugins/kernel-core/src/main/tool-broker.ts; index.ts contribui write_file e delete_file | Se ativado sem gate, perde expectedHash/backup/audit/recovery CJS; maior superfície de delete | Latente; sem integração confirmada no Electron | CONFIRMADO ESTATICAMENTE |
| SEC-02 | P1 | MCPGateway TS usa spawn(config.command, config.args), herda process.env e aceita config cwd/env | plugins/kernel-core/src/main/mcp-gateway.ts | Execução arbitrária/segredos no child se config/plugin for alcançável sem policy | Latente | CONFIRMADO ESTATICAMENTE |
| SEC-03 | P2 | llama-server recebe {...process.env, LLAMA_API_KEY} | 06-SERVIDOR-LOCAL/process-supervisor.cjs | Variáveis de ambiente do processo Electron podem ser expostas ao binário filho | Caminho ativo configurado; exploração não demonstrada | CONFIRMADO ESTATICAMENTE |
| SEC-04 | P2 | Consentimento de provedor é boolean vindo do renderer; Main aceita true após validar tipo e origem | main.js validateProviderModelInput/provider:select; pro-shell.js chooseProvider | Renderer comprometido poderia conceder consentimento sem nova confirmação nativa Main-side | Caminho normal exige confirmação na shell; abuso não demonstrado | INFERÊNCIA DE TRUST BOUNDARY |
| SEC-05 | P2 | E2E usa CDP local fixo 9222 e página existente, parallel true | playwright.config.ts, e2e/electron-setup.ts | Testes podem agir sobre app/página de usuário e interferir entre si; não cria perfil isolado | Harness de teste | CONFIRMADO ESTATICAMENTE |
| SEC-06 | P2 | Config de ferramentas e workspace de desenvolvimento tem paths D: absolutos | registry.json, workspaces.json, mcp-filesystem.json | Instalação/execução em outro path pode apontar para local inexistente ou errado | Dev profile | CONFIRMADO |
| SEC-07 | P2 | Sem testes ativos dedicados a AccessPolicy, WriteService, FolderAccessManager e ToolBroker CJS | 4 arquivos de teste ativos; apenas 2 CJS services tests sobre provider/session | Regressão de path/race/write pode não ser detectada na suite atual | Suite source inventory | CONFIRMADO POR INVENTÁRIO |
| SEC-08 | P1 | Build depende de build/installer.nsh, GGUF, llama-server, MCP node_modules e sidecar não rastreados | 01-INTERFACE/package.json, copy-model-sidecar.cjs, .gitignore | Build limpo não reprodutível sem provisionamento externo; risco de artefato de origem inconsistente | Pipeline | CONFIRMADO ESTATICAMENTE |
| SEC-09 | P2 | UI anuncia providers não selecionáveis | HTML lista mais provedores; Main/PRO restringe nvidia | Usuário pode acreditar que integração está pronta/segura quando não há rota ativa | Ativo de UX/configuração | CONFIRMADO |
| SEC-10 | P3 | README root tem só título e status/index preservavam HEAD R01 anterior | README.md, docs/* | Dificulta setup, rastreabilidade e continuidade | Documentação | CONFIRMADO |

Nenhum P0 foi demonstrado. A ausência de P0 na tabela não é garantia de ausência de vulnerabilidade.

## 4. Análise de caminhos e TOCTOU

O CJS AccessPolicy faz validação de componente, sensíveis, lexical boundary, lstat/realpath, chain de reparse points e validação de identidade de arquivo. O WriteService revalida e exige expectedHash, não aceita file hardlinks nlink>1 no trecho de commit, grava temporário no diretório de destino, cria backup e verifica post-write.

Limite: lock _withLock é local à instância/processo. Isso não é lock cross-process. A auditoria não encontrou testes ativos dedicados a junction/reparse point, rename race ou multi-process writer. Não testar sob concorrência nesta rodada.

## 5. Dados sensíveis e Git

- 07-CONFIGURACOES/provedores-nuvem.json está no .gitignore; seu conteúdo local é desconhecido e não foi lido.
- .env, logs, histórico, memory, write-audit/recovery, GGUF, node_modules, toolchains e instaladores candidate/release são excluídos por padrões do .gitignore.
- Nenhum segredo explícito foi encontrado nos manifests/configs versionados selecionados. Não foi feita varredura do checkout local nem dos arquivos ignorados.
- Registry inclui hashes de executáveis e caminhos locais, não credenciais.
- preferencias.json contém seleções de modelos e provedor, não chave visível; é uma preferência de desenvolvimento versionada.

## 6. Controles compensatórios recomendados (não implementados)

1. Não ativar Kernel Core TS até prova de paridade ou substituição por adapters CJS.
2. Aplicar allowlist de ambiente também ao llama-server, mantendo somente PATH/Windows runtime e token local.
3. Mover consentimento para Main-side one-shot challenge/dialog, sem aceitar apenas boolean arbitrário do renderer.
4. Adicionar testes de Windows junction, reparse, hardlinks, TOCTOU, expectedHash e cross-process writers.
5. Criar harness E2E que inicie Electron em perfil temporário isolado e fecha processo próprio.
6. Documentar/provisionar binários/models/installer includes com hashes e licenças; não confiar em paths absolutos versionados.
7. Adicionar testes de contrato para IPC e política de arquivos no CJS e no bridge TS.

**Estado:** recomendações documentais; nenhuma correção foi feita nesta R02.