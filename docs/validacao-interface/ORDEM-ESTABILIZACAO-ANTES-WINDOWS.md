# ORION-IA — Ordem de estabilização da interface antes do Windows

**Tipo:** ordem de trabalho e protocolo de validação incremental.  
**Base documental:** `main@54c37228edba4da8e78ffaa5fd8b3d1953492cc1`.  
**PR de origem documental:** #7 (aberta, não mesclada neste registro).  
**Escopo:** interface e fluxos independentes do Windows.  
**Estado inicial desta ordem:** DIAGNÓSTICO ESTÁTICO PARCIAL; execução visual e testes dinâmicos ainda NÃO EXECUTADOS.  
**REIA:** DESATIVADA.

## 0. Regra de prioridade

A validação no computador Windows do usuário é a última etapa. Antes dela, o executor deverá inspecionar, executar e validar o aplicativo Electron no ambiente de desenvolvimento disponível; corrigir os defeitos encontrados; repetir os testes afetados; registrar evidências; e submeter o trabalho à revisão independente.

Não solicitar ao usuário testes para descobrir/corrigir defeitos básicos de UI, navegação ou fluxos que possam ser exercitados em ambiente controlado. A etapa Windows fica reservada a dependências físicas/locais: caminhos, instalação, safeStorage/DPAPI real, servidor local e processos, provedores/credenciais, GPU/driver/CUDA e hardware.

## 1. Fonte da verdade: runtime Electron

A análise inicial do repositório identifica:

| Papel | Caminho | Evidência estática |
|---|---|---|
| Pacote/entry point | `01-INTERFACE/package.json` | `main: main.js`; script `start: electron .`; Electron `45.4.1` |
| Processo principal | `01-INTERFACE/main.js` | Cria BrowserWindow e registra handlers IPC |
| Preload seguro | `01-INTERFACE/preload.js` | Expõe `window.orion` por allowlist |
| Documento carregado | `01-INTERFACE/index.html` | CSP local; scripts ativos PRO |
| Shell Renderer ativa | `01-INTERFACE/src/renderer/pro-shell.js` | Único shell ativo na página |
| Preview de plano | `01-INTERFACE/src/renderer/plan-preview.js` | Script ativo |
| Estilos PRO | `01-INTERFACE/src/renderer/pro.css` | Folha da shell ativa |
| Serviços Main | `01-INTERFACE/src/main/services/` | Serviços de sessão, filesystem, modelos, runtime e ferramentas |

**Distinção crítica:** `index.html` carrega `src/renderer/plan-preview.js` e `src/renderer/pro-shell.js` como scripts executáveis. `renderer.js`, `src/renderer/p0-shell.js`, painéis isolados e outros elementos legados estão referenciados como `type="text/plain"` ou dentro de um `template`; não são o runtime efetivo. Não validar a versão legada por engano.

A interface tem também integrações com `05-APLICACAO/services`, servidor e recursos externos. A presença de handler/API não prova que o fluxo é operacional.

## 2. Diagnóstico inicial conhecido (estático, não visual)

1. A aplicação é Electron desktop, pacote `orion-ia-desktop`, versão `0.2.9`.
2. A CSP do documento restringe scripts/estilos a recursos locais e `connect-src 'none'`; comunicação do Renderer deve ocorrer pelo preload/IPC, não por fetch direto.
3. A API publicada por `preload.js` inclui, entre outros: status/configurações; modelos; agentes; provedores; envio/stream/cancelamento de chat; aprovação de ferramentas; histórico/sessões; anexos; projetos/workspaces; exportação/importação; lixeira e leitura de fonte autorizada.
4. A auditoria R02 já classificou várias funções como implementadas estaticamente, mas explicitou que não houve clique, navegação ou validação visual. Essa classificação não deverá ser promovida a “funcionando” sem teste.
5. A documentação R02 registra limitações intencionais: busca web, browser/cookies, voz, subagente de visão, memória cross-session, shell e recursos de GPU/hot-swap estão desabilitados ou não implementados nessa versão.
6. A UI PRO declara `PROVIDER_IDS = ['local', 'nvidia']`; os demais provedores cadastrados não devem ser considerados selecionáveis na UI ativa.
7. Não foi identificado editor profissional com buffer editável/save/LSP; preview de código e diff viewer não devem ser descritos como editor.
8. Não existe evidência, neste diagnóstico, de execução real do Electron, Preview, Playwright, teste de interação, console limpo ou persistência funcionando.

## 3. Limite de capacidade do ambiente desta etapa

A inspeção e publicação documental foram feitas via GitHub. Essa conexão permite ler e modificar o repositório, mas **não oferece por si só uma sessão de desktop gráfico, processo Electron, DevTools, browser Preview ou Playwright conectado à janela Electron**.

Logo:
- Não registrar que o Electron foi iniciado.
- Não registrar que Preview foi aberto.
- Não registrar cliques, screenshots, inspeção de console ou fluxos funcionais.
- Não simular uma sessão real com base em leitura de código.
- Se o ambiente do agente executor dispuser de desktop/Preview, ele deve realizar e anexar a evidência. Se não dispuser, registrar bloqueio específico e executar testes de Renderer isolados com IPC controlado, apenas após verificar que são compatíveis.
- O Renderer isolado não equivale ao Electron completo. Qualquer IPC simulado deve viver somente no harness de teste e nunca substituir serviços reais em produção.

## 4. Plano obrigatório de execução

### Fase A — Preflight e execução
1. Confirmar branch/HEAD/árvore limpa e preservar todos os artefatos existentes.
2. Ler `01-INTERFACE/package.json`, lockfile, scripts, política de versões Node e dependências instaladas no ambiente executor.
3. Identificar BrowserWindow, preload, URL/arquivo de entrada, CSP, scripts realmente carregados, handlers IPC, serviços e diretórios de dados.
4. Executar o comando previsto pelo projeto apenas quando runtime/dependências estiverem presentes e o ambiente for isolado/seguro.
5. Abrir o Preview Electron do ambiente, não uma reconstrução web.
6. Salvar evidência da inicialização, janela, versão, logs e limitações.

### Fase B — Inspeção de interface
Percorrer a shell PRO real por telas e módulos. Para cada elemento, registrar: seletor/área, ação, estado antes/depois, resultado observado, erro/console, evidência e status.

Cobertura:
- Menu, sidebar, cabeçalho, navegação, botões e controles.
- Chat: envio, streaming, cancelamento, mensagens e erros.
- Histórico: carregar, selecionar, renomear, arquivar, restaurar e apagar quando permitido.
- Projetos: listar/criar/abrir/selecionar/adicionar pasta/arquivar/restaurar/remover conforme políticas.
- Anexos: seletor nativo, drag-and-drop, formatos inválidos, limites e tratamento de erro.
- Modelos e provedores: somente operações seguras/de leitura ou mock no harness; nunca credenciais reais nesta etapa.
- Tool approval/MCP e plano/preview.
- Preferências, tema, densidade, acessibilidade, modais e seletores.
- Estados vazio, loading, erro, sucesso e recuperação.
- Recarregar/reabrir e persistência não sensível.
- Resize da janela, escalas/viewport, navegação por teclado, foco e labels/ARIA.
- Console, erros não tratados, rejeições, IPC sem handler e falhas de atualização.

Controles desabilitados devem ser verificados como desabilitados e devidamente explicados; não registrar recurso intencionalmente desabilitado como bug só por não operar.

### Fase C — Registro e priorização de defeitos
Classificar:
- **P0 Crítico:** perda/corrupção de dados, execução não autorizada, exposição de credencial ou falha que impede uso seguro.
- **P1 Alto:** fluxo principal bloqueado, crash, navegação essencial quebrada, persistência que perde dados.
- **P2 Médio:** recurso importante degradado, comportamento incorreto com workaround.
- **P3 Baixo:** acabamento visual, texto, acessibilidade menor ou inconsistência sem bloquear operação.

Cada bug precisa de ID, passos reproduzíveis, esperado/observado, frequência, impacto, evidência, provável causa, arquivos envolvidos e teste de regressão.

### Fase D — Correções no repositório
1. Dividir tarefas pequenas para o agente executor, com arquivo/trecho, causa provável, comportamento esperado, riscos e testes.
2. Executor relata commit/hash, arquivos, diff, comandos, logs, resultados e limitações.
3. Agente analista revisa o diff e reproduz/valida o resultado.
4. Rejeitar alegações sem evidência; pedir correção quando falhar.
5. Manter alterações na branch de trabalho; não sobrescrever alterações alheias, não apagar backups ou dados, não usar comandos destrutivos.
6. Corrigir causa-raiz, não mascarar erro; preservar APIs/contratos e controles de segurança.
7. Adicionar testes de regressão apropriados.
8. Não ativar módulos alternativos, não trocar Electron por web, não alterar arquitetura principal sem justificativa e autorização.

### Fase E — Testes e revalidação
Executar somente testes compatíveis com o ambiente, registrando comando literal, diretório, versão do runtime, exit code, resumo, caminho do log e limitações:
- Testes unitários.
- Testes Main/IPC com doubles controlados, quando isoláveis.
- Testes de Renderer/UI.
- Navegação, formulários, modais, anexos simulados e persistência controlada.
- Playwright/E2E se houver harness compatível com a aplicação Electron real.
- Testes de segurança dos canais IPC e allowlists quando afetados.

Após cada fix, repetir teste específico e regressões relacionadas. Não alegar aprovação com base apenas em lint, parsing ou teste de componente.

### Fase F — Evidências
Para cada tela/fluxo, anexar screenshots reais do Preview e metadados mínimos: ambiente, branch/commit, data/hora, dimensões, tela/rota, cenário e resultado.
Para logs, registrar trechos relevantes com segredos mascarados.
Não aceitar mock visual como screenshot de aplicação executada.

## 5. Divisão de responsabilidades entre agentes

**Agente analista/revisor:**
- Faz o mapa e diagnóstico, quebra o trabalho em ordens pequenas.
- Envia ordens ao executor com arquivos e critérios objetivos.
- Aguarda entrega e recebe relatório/evidências.
- Revisa o diff, os testes e a evidência.
- Mantém o registro de bugs e aprova/reprova cada tarefa.
- Solicita correção e repete o ciclo até estabilizar.

**Agente executor:**
- Trabalha na branch/checkout designado e somente no repositório oficial.
- Executa o app/Preview quando o ambiente suportar.
- Corrige apenas o escopo da ordem recebida.
- Adiciona testes e evidências.
- Entrega hash/commit, lista de arquivos, diff, comandos, exit codes, logs, screenshots e itens não resolvidos.
- Não declara a própria tarefa aceita; a aceitação é do revisor independente.

Não presumir que dois agentes estão conectados. A comunicação entre sessões deve ser comprovada por mensagem/relatório identificável no ambiente de agentes. Se a ferramenta de comunicação não estiver disponível, registrar bloqueio em vez de inventar handoff.

## 6. Critério de saída para a fase pré-Windows

A fase só pode avançar se:
- As telas e fluxos principais da shell PRO tiverem sido realmente exercitados.
- Bugs P0/P1 corrigidos e revalidados, ou exceção justificada e formalmente aceita pelo responsável.
- Bugs P2/P3 corrigidos ou registrados com impacto e decisão.
- Testes aplicáveis executados com exit codes/logs.
- Evidências reais do Preview guardadas no repositório.
- Nenhuma regressão conhecida sem tratamento.
- Revisão independente concluída no HEAD final.

**Não há aprovação neste documento.** O estado somente muda mediante evidências incorporadas ao relatório final da rodada.

## 7. Etapa Windows (bloqueada até gate separado)

A validação Windows só inicia depois dos critérios da seção 6 e ordem/autorização específica. Nessa etapa ficam:
- Windows, caminhos/permissões/ACL e instalação.
- Node/Electron nativos e dependências específicas do SO.
- Servidor local, subprocessos, portas, lifecycle e modelos GGUF.
- safeStorage/DPAPI real.
- Credenciais e provedores externos.
- NVIDIA, driver, CUDA, VRAM e aceleração.
- Empacotamento/instalador e smoke test no hardware real.

Até lá, não pedir que o usuário execute comandos/testes para corrigir bugs de interface.

## 8. Política de repositório

- Trabalhar no repositório oficial `superbenga123-lab/-ORION-IA`.
- Preservar alterações e artefatos existentes.
- Não usar comandos destrutivos do Git.
- Não remover dados, backups, modelos, credenciais ou configurações sem autorização.
- Não fazer merge, auto-merge ou fechar PR sem autorização expressa.
- REIA permanece OFF.
- Não alterar ou ativar provedores/hardware nesta fase.

## 9. Log de execução desta ordem

| Data UTC | Tipo | Resultado | Evidência |
|---|---|---|---|
| 2026-12-05 | Inspeção estática do repositório | Feita via GitHub; Electron 0.2.9 / Electron 45.4.1; entry point `main.js`; shell ativa `pro-shell.js`; preload IPC identificado | Caminhos e blobs no HEAD-base `54c3722` |
| 2026-12-05 | Identificação dos scripts ativos | Confirmado: `plan-preview.js` e `pro-shell.js` ativos; `renderer.js`, P0 e painéis antigos inertes na página atual | `01-INTERFACE/index.html` |
| 2026-12-05 | Inspeção visual Preview | **NOT RUN / ambiente sem desktop gráfico acessível por esta conexão** | Nenhum screenshot produzido |
| 2026-12-05 | Execução Electron | **NOT RUN** | Nenhum processo iniciado |
| 2026-12-05 | Playwright/E2E | **NOT RUN** | Nenhum browser/driver conectado |
| 2026-12-05 | Testes funcionais | **NOT RUN** | Nenhum comando de teste executado |
| 2026-12-05 | Alterações de código | **NENHUMA** | Esta ordem é documental |
| 2026-12-05 | Validação Windows | **BLOQUEADA até saída da fase pré-Windows** | Nenhuma solicitação ao usuário |

## 10. Próxima ordem ao executor

**OT-UI-01 — Preflight de ambiente e abertura do Preview Electron**

1. Confirmar que o checkout aponta para este repositório, branch de trabalho e base documentada.
2. Preservar status local e arquivos existentes; não usar reset/clean.
3. Reportar SO/runtime/dependências já presentes sem instalar ou atualizar nada.
4. Ler scripts e versão de Node exigida pelo root/package/lock.
5. Identificar como iniciar Electron neste ambiente e se existe Preview real disponível.
6. Tentar execução somente se todos pré-requisitos já estiverem satisfeitos e a execução for isolada, sem serviços/provedores externos, sem acessar credenciais e sem iniciar processos Windows do usuário.
7. Registrar comando, cwd, versões, exit code, log e screenshot. Se Preview/Electron indisponível, registrar o erro literal e não alegar execução.
8. Não corrigir código ainda: primeiro entregar diagnóstico reprodutível e evidências para o analista revisar e emitir OT-UI-02.

**Saída esperada:** relatório de preflight com capacidade real de execução visual, limitações, artefatos e decisão objetiva sobre o próximo passo. Nenhuma etapa Windows pode ser iniciada.
