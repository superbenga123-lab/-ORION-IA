# ORION IA — Status do Projeto

**Atualização:** 2026-12-05 UTC  
**HEAD-base de referência:** `54c37228edba4da8e78ffaa5fd8b3d1953492cc1` (merge da PR #6).  
**PR #7:** aberta, não mesclada; HEAD `4ea0a36aa2c3ff722cc9842a5d14ba146f40d9a2`; Codex review concluída sem apontamentos maiores no commit revisado.  
**Branch desta ordem:** `work/interface-stabilization-before-windows`.  
**REIA:** DESATIVADA.

## 1. Prioridade atual — estabilização da interface antes do Windows

A nova prioridade é testar e estabilizar a aplicação Electron no ambiente de desenvolvimento antes de solicitar validação no computador do usuário. A coleta/validação Windows fica bloqueada até a conclusão dos critérios de saída definidos em `docs/validacao-interface/ORDEM-ESTABILIZACAO-ANTES-WINDOWS.md`.

### Diagnóstico estático inicial confirmado

- Pacote Electron: `01-INTERFACE/package.json`, versão `0.2.9`, entry point `main.js`, script `npm start` = `electron .`, Electron `45.4.1`.
- Aplicação: `01-INTERFACE/main.js`; preload: `01-INTERFACE/preload.js`; documento: `01-INTERFACE/index.html`.
- Runtime de UI ativo: `src/renderer/plan-preview.js` e `src/renderer/pro-shell.js`.
- `renderer.js`, P0 e painéis anteriores estão inertes na página ativa (template ou `type="text/plain"`). Não devem ser usados como evidência do runtime atual.
- Preload expõe canais IPC para status/configuração, modelos, agentes, provedores, chat/stream/cancelamento, ferramentas, histórico/sessões, anexos, projetos/workspaces, exportação/importação, lixeira e fontes de projeto.
- A auditoria estática R02 registrou funções presentes no código e funções desabilitadas; nenhuma presença estática equivale a fluxo testado.
- A auditoria R02 identificou limitações intencionais, incluindo busca web, browser/cookies, voz, subagente de visão, memória cross-session, shell e recursos de GPU/hot-swap desabilitados/não ativos.

### Evidência de execução disponível

**Nenhuma evidência de execução visual nesta rodada.** A conexão GitHub usada nesta etapa permite inspeção/publicação de código, mas não fornece janela Electron, Preview gráfico, DevTools ou Playwright conectado. Portanto:
- Electron launch: NOT RUN.
- Preview/screenshot: NOT RUN.
- Interação tela a tela: NOT RUN.
- Testes funcionais/E2E: NOT RUN.
- Correções de produto: NENHUMA nesta rodada.

Não declarar interface validada antes da execução em ambiente apropriado.

## 2. Ordem atual ao executor

OT-UI-01 — Preflight do ambiente e abertura do Preview Electron. O executor deverá:
1. Confirmar repositório, branch/HEAD e status, preservando alterações existentes.
2. Identificar runtime, dependências já presentes e requisitos declarados; não instalar/atualizar por conveniência.
3. Verificar se há ambiente gráfico/Preview compatível com Electron.
4. Tentar execução somente sob condições seguras e sem acesso a serviços externos, credenciais ou ambiente Windows do usuário.
5. Produzir comando, diretório, versões, exit code, logs e screenshots reais; ou reportar o bloqueio literal.
6. Não corrigir código antes de o analista revisar o diagnóstico e emitir a ordem seguinte.

## 3. Gate para Windows

Windows, caminhos locais, instalação, safeStorage/DPAPI, servidor/provedores/credenciais, GPU/driver/CUDA e hardware ficam reservados. Nenhuma solicitação de teste Windows deve ser feita até:
- Fluxos principais percorridos e exercitados na shell PRO.
- Defeitos críticos/altos corrigidos e revalidados.
- Testes aplicáveis executados com logs e exit codes.
- Evidências reais do Preview incorporadas à documentação.
- Revisão independente final aprovada.

## 4. Proteções

- Não fazer merge/auto-merge nem fechar PR.
- Não apagar arquivos, backups, modelos, dados, credenciais ou configurações.
- Não usar comandos Git destrutivos.
- Não substituir Electron por web nem ativar módulos alternativos.
- Não alterar arquitetura principal sem justificativa e autorização.
- Não ativar REIA.
- Esta atualização é documental; nenhum código, dependência, configuração operacional, credencial, binário, modelo ou instalador foi alterado.

## 5. Histórico anterior

Os registros completos R00/R01/R02 e o status documental anterior devem permanecer preservados no histórico do arquivo. Os HEADs antigos citados em registros arquivados não representam o HEAD atual; consultar commits/PRs para o estado corrente.
