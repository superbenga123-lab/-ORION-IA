# R02 — Matriz de testes, qualidade e limitações

**Data:** 2026-12-05  
**Estado da execução nesta rodada:** nenhum teste foi executado.

## 1. Inventário de testes ativos

A árvore Git contém 264 blobs cujo nome corresponde a padrões *.test.* ou *.spec.*. Desses, 260 estão dentro de diretórios históricos BACKUP_*; não foram tratados como suíte ativa atual. Quatro arquivos de teste foram identificados fora desses diretórios, totalizando 31 declarações test()/it() visíveis.

| Arquivo | Casos declarados | Objetivo | Ambiente/test doubles | Estado R02 |
|---|---:|---|---|---|
| 05-APLICACAO/tests/cloud-provider-lifecycle-security.test.cjs | 14 | saveProvider, safeStorage, fallback session-only, 401/403, rotação, sanitização, removeProvider, transição/rollback, dispose | fakeSafeStorage, fetch mock, temp directory | NOT RUN |
| 05-APLICACAO/tests/local-first-session-consent.test.cjs | 7 | boot local-first, consentimento por sessão, revogação, sem fallback para nuvem em falha local | service/runtime mocks e temp state | NOT RUN |
| plugins/kernel-core/src/main/model-provider.test.ts | 6 | Model Provider client, configuração baseURL/API key, cabeçalhos e erros | unit test/SDK mock conforme conteúdo | NOT RUN |
| e2e/app.spec.ts | 4 | janela visível, elementos de UI, clique genérico/teclado e viewport screenshots | CDP em app externo na porta 9222 | NOT RUN |

**Total nominal: 31 casos declarados.** Isso é contagem estática de declarações em quatro arquivos, não número de testes passados.

## 2. Limitações dos 21 testes CJS

As duas suítes centrais usam:
- fakeSafeStorage() com Buffer prefixado, não a implementação do Electron safeStorage/Windows DPAPI;
- fetchImpl mockado, sem autenticação real com NVIDIA NIM;
- serviços com filesystem temporário/fakes.

Elas são úteis para regressões transacionais e de consentimento, mas não validam:
- DPAPI, comportamento pós-reboot ou perfil real do Windows;
- persistência real na pasta LOCALAPPDATA;
- endpoint externo ou rotação real com provedor;
- BrowserWindow/IPC/Electron runtime;
- integração com llama-server/MCP reais;
- junction/reparse points, multi-process writers ou race real.

## 3. Cobertura não demonstrada

No snapshot, não foram encontrados arquivos de teste ativos específicos para:
- AccessPolicy CJS (junction/UNC/ADS/traversal/hardlink/reparse point);
- FolderAccessManager CJS (persistência, escopo entre conversas, revoke);
- WriteService (expectedHash, backup, rollback, concorrência, recovery, audit);
- ToolBroker/McpGateway CJS (tool filtering, approvals, args, MCP failure);
- LocalServerSupervisor/HTTP client (port collision, token, timeout, retry, process ownership);
- IPC trust (sender/frame/origin, canais não expostos);
- instalação NSIS/sidecar/upgrade/uninstall;
- interface profissional do editor, pois não está implementada;
- provider live.

Há documentos históricos e cópias de testes em BACKUP_*. Eles não substituem cobertura atual sem confirmar package scripts, imports e integração.

## 4. E2E — risco de não reprodutibilidade

- playwright.config.ts usa fullyParallel=true e CDP endpoint http://localhost:9222.
- electron-setup.ts usa connectOverCDP e seleciona pages()[0] de browser existente; se não houver página, cria uma nova página sem iniciar o processo Electron.
- Os quatro casos não inicializam uma instalação temporária, não fecham o processo do app e não isolam userData.
- O teste “basic interaction” clica no primeiro botão encontrado se houver botão, sem verificar estado de negócio específico.
- O teste “responsive” muda viewport da página; não prova resize da BrowserWindow.
- fullyParallel com a mesma page compartilhada pode gerar interferência entre testes.

## 5. Scripts e workspaces

- Root package.json exige Node >=24.2 e pnpm 12.16.1.
- .nvmrc é 24.2.0.
- Os scripts root test:web, test:desktop e test:e2e apontam para packages @orion-ia/web, @orion-ia/desktop e @orion-ia/e2e ausentes na árvore.
- Não há e2e/package.json.
- test:scripts aponta para scripts/*.test.mjs e e2e/scripts/*.test.ts; nenhum arquivo com esses padrões está listado na árvore.
- check:plugin-isolation chama scripts/check-plugin-isolation.mjs, arquivo que não está no inventário rastreado.
- 01-INTERFACE/package.json declara start e dist, mas não script test.
- Scripts do Turbo para pacotes existentes não foram executados e não são classificados como falhos.

## 6. Resultados históricos versus R02

docs/PROJECT-STATUS.md e ADRs registram execuções históricas de:
- kernel-core TypeScript check/build e 6/6 testes;
- access-policy isolado 15 casos;
- Composition Root baseline 677 testes (676 pass, 1 skipped);
- ContextBroker 19 novos testes e total 696 (695 pass, 1 skipped);
- testes de consentimento local-first 7/7 na etapa anterior;
- R01 21 casos identificados, pós-merge não executados.

Esses resultados são declarações documentadas de etapas anteriores, não execuções da R02 nem reexecuções no HEAD ddd2473. R02 não os reapresenta como resultado novo.

## 7. Matriz de execução

| Teste/validação | Comando ou procedimento esperado | Resultado R02 |
|---|---|---|
| Cloud lifecycle security | node --test 05-APLICACAO/tests/cloud-provider-lifecycle-security.test.cjs | NOT RUN |
| Local-first consent | node --test 05-APLICACAO/tests/local-first-session-consent.test.cjs | NOT RUN |
| Kernel model provider | pnpm --filter @orion-ia/plugin-kernel-core test | NOT RUN |
| Electron E2E | Playwright com Electron lançado pelo próprio fixture/perfil isolado | BLOCKED / harness atual depende de CDP externo |
| Typecheck Kernel | pnpm --filter @orion-ia/plugin-kernel-core check | NOT RUN |
| Root check/lint | pnpm check / pnpm lint | NOT RUN |
| Empacotamento | npm run dist em 01-INTERFACE com assets externos verificados | NOT RUN |
| safeStorage real | smoke test Electron Windows com DPAPI, session-only e reboot/profile | BLOCKED |
| Servidor local | iniciar binário e validar /health, auth, /v1/models, /v1/chat/completions | NOT RUN |
| GPU | verificação de driver, GPU, VRAM e engine; código atual usa layers=0 | NOT RUN |

## 8. Resultado da R02

Sem comandos de build/test, sem Node/pnpm local e sem Electron Windows, não há exit codes nem logs. Não classificar qualquer linha desta matriz como PASS. A execução operacional deve ser uma etapa separada após revisão documental, com perfil temporário, artefatos isolados e redaction dos logs.

- Root package também declara check:plugin-isolation → node scripts/check-plugin-isolation.mjs; esse alvo não consta entre os 5 scripts versionados. O comando não pode ser considerado disponível no snapshot.
