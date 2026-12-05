# ORION-IA — Auditoria R02: resumo executivo

**Rodada:** R02 — auditoria ampla do repositório  
**Data:** 2026-12-05  
**REIA:** DESATIVADA  
**Implementação:** NÃO AUTORIZADA; nenhuma alteração no produto foi realizada.  
**Repositório:** `superbenga123-lab/-ORION-IA`  
**Branch-base examinada:** `main`  
**HEAD examinado:** `ddd247387218655ea1014d24bfcf4ef16c2324e7`  
**Árvore Git:** 536 arquivos / 73 diretórios; resposta da API sem truncamento.  
**Resultado da rodada:** **PARCIAL — auditoria estática remota de ampla cobertura; homologação local/Windows não executada.**

## 1. Parecer

A arquitetura efetivamente iniciada pelo pacote Electron em `01-INTERFACE` é CommonJS, com `01-INTERFACE/main.js` como ponto de entrada, `preload.js` como ponte IPC allowlisted e `05-APLICACAO/services/nucleo/composition.cjs` como Composition Root. O caminho de execução de chat, arquivos, permissões, MCP, provedores e runtime local passa pelos serviços CJS.

O Kernel TypeScript (`packages/kernel` + `plugins/kernel-core`) existe como arquitetura de plugins e está listado em `packages/bundled-plugins`, mas **não foi encontrado integrado ao boot ativo do Electron**. O pacote Electron 0.2.9 continua independente, com Electron Builder e package-lock próprios. O scaffold PNPM raiz usa filtros para aplicativos `@orion-ia/web`, `@orion-ia/desktop` e `@orion-ia/e2e` que não existem como pacotes no snapshot da árvore; portanto, vários scripts de desenvolvimento/empacotamento/teste da raiz não correspondem aos projetos rastreados.

A proteção ativa CJS tem fronteiras relativamente claras: Electron isolado, IPC com validação de janela/frame/origem, AccessPolicy física e lexical, FolderAccessManager com read/write/destructive, ToolBroker com escrita nativa direcionada ao WriteService, WriteService com expectedHash, backup, auditoria e recuperação, MCP Host com allowlist de ambiente e servidor local preso a loopback. Isso é evidência estática de desenho; **não é homologação operacional**.

Foram encontrados desvios que impedem declarar o repositório pronto para uma fase de evolução sem tratamento prévio:

1. **P1 — reprodutibilidade de build:** os scripts PNPM raiz referenciam workspaces ausentes; o pacote Electron real depende de binários, modelos, `node_modules` MCP, toolchains e `build/installer.nsh` externos/ignorados pelo Git. O snapshot sozinho não reproduz a distribuição offline.
2. **P1 — Kernel Core latente sem paridade de segurança:** o código TS apresenta escrita/exclusão direta, autorização de pasta apenas em memória e MCP spawn com ambiente herdado. Não há evidência de que esteja no caminho ativo; não deve ser ativado/integrado antes de atingir os invariantes do CJS.
3. **P2 — divergência de provedores na UI:** o HTML anuncia Groq, Gemini, OpenRouter, Cloudflare, Mistral, Cohere e endpoint OpenAI compatível; a UI PRO e o Main aceitam apenas Local + NVIDIA. O serviço CJS tem adaptadores adicionais, mas não estão expostos no runtime atual.
4. **P2 — E2E não autônomo:** Playwright conecta por CDP a `localhost:9222`, sem launcher Electron próprio; executa quatro verificações genéricas, compartilhando a primeira página de um browser externo e com `fullyParallel: true`.
5. **P2 — recursos GPU desativados:** o supervisor inicia llama-server com `--n-gpu-layers 0`; flags de GPU offload e métricas são false/null. NVIDIA NIM é provedor remoto, não aceleração local. A busca por `NVIDIAMIN`, CUDA, cuDNN e NVENC não retornou resultados, porém a API de Code Search informou `incomplete_results=true`; não é prova exaustiva de ausência.
6. **P2 — consentimento remoto depende do IPC confiável:** a camada Main valida que a solicitação veio da janela/frame/origem local e exige campo booleano `consent`, mas não cria uma confirmação nativa independente no momento de `providerSelect`. O fluxo normal faz confirmação na shell; um renderer comprometido poderia chamar a ponte permitida com `consent:true`. É risco de fronteira estática, não exploração demonstrada.
7. **P2 — configuração portátil misturada com paths locais:** registry de ferramentas e workspace de desenvolvimento contêm caminhos absolutos `D:\\ORION IA\\...`; a configuração de instalação separada os desabilita, mas ambiente de desenvolvimento permanece acoplado à máquina.
8. **P3 — documentação e inventário:** README raiz contém somente o título; o status e índice de auditorias ainda conservam referências da R01 ao HEAD antigo `5c9f466a...`, apesar de o PR #4 estar integrado na main atual.

**P0 confirmado:** nenhum nesta auditoria estática. Isso não significa ausência de vulnerabilidades; apenas que não foi comprovada falha de severidade crítica com evidência suficiente.

## 2. Inventário e cobertura

- Foram inventariados todos os 536 blobs e 73 diretórios da árvore Git remota.
- `05-APLICACAO`: 393 arquivos, dos quais 346 em documentação/arquitetura, 45 serviços CJS e 2 testes ativos.
- `01-INTERFACE`: 45 arquivos; inclui Main, preload, HTML, shell PRO, CSS, config e ToolManager.
- `06-SERVIDOR-LOCAL`: 2 arquivos, supervisor e cliente HTTP.
- `e2e`: 10 arquivos, incluindo 8 screenshots; não há `e2e/package.json`.
- Foram localizados quatro arquivos de teste ativos pelo padrão de nome; 260 arquivos adicionais com nome de teste estão em diretórios `BACKUP_*` históricos.
- Os arquivos históricos, binários/visuais e recursos ignorados foram classificados por metadados, não tratados como código ativo.
- O arquivo `02-INVENTARIO-ARQUIVOS.tsv` registra cada caminho, bytes, Git blob SHA e categoria de inspeção.

A cobertura não equivale à leitura semântica de todos os 536 arquivos. O conteúdo dos fluxos críticos foi examinado por leitura integral ou trechos relevantes; o restante está marcado como metadados-only ou arquivo histórico.

## 3. Interface e funcionalidade real

Funcionalidades com backend identificável:
- Chat local/NVIDIA, streaming e cancelamento por requestId/AbortController.
- Projetos de interface, workspace por conversa, leitura autorizada, histórico e sessões.
- Anexos de arquivos/pastas, exportação de transcrição, lixeira e operações destrutivas com confirmação.
- Catálogo GGUF, gestão do diretório de modelos, status/health/logs do llama-server.
- NVIDIA NIM: salvar/testar chave, catálogo de modelos, selecionar e alternar para runtime remoto.

Controles explicitamente desabilitados no runtime:
- busca web, browser/cookies, voz, faturamento, dispositivos remotos, subagente de visão, memória cross-session, shell, múltiplas instâncias, hot-swap, GPU offload, métricas, download/busca remota de modelos, rotas /v1 estendidas.

**Editor profissional:** não identificado. Há preview/leitura de fonte, inspeção de estrutura e diff de texto colado; não há bridge de edição com buffer, save, LSP, rename/refactor ou patch aprovado via WriteService.

## 4. Servidor local e provedores

- O servidor local implementado é llama-server, porta configurada 8081, bind explícito `127.0.0.1`; cliente restringe URL a loopback e allowlist de endpoints. O processo real não foi observado nesta sessão.
- O servidor MCP de filesystem usa stdio/JSON-RPC; CJS inicia com `--read-only --confine-roots`, `shell:false` e ambiente allowlist.
- O processo llama-server herda `process.env` inteiro e adiciona `LLAMA_API_KEY`. Diferente do MCP Host, isso pode expor variáveis do ambiente do Electron a um binário filho; recomendação P2.
- CloudProviderService CJS tem 8 registros de provedor, mas Main e renderer só habilitam NVIDIA como remoto.
- Nenhuma chamada real a provedor, servidor, modelo ou GPU foi executada.

## 5. Testes e homologação

Foram identificados por inspeção:
- 14 testes de ciclo de credenciais, rotação, sanitização, remoção e rollback.
- 7 testes de consentimento por sessão e boot local-first.
- 6 testes do Model Provider do Kernel TS.
- 4 testes E2E genéricos de interface.
- Total nominal: 31 casos declarados nos quatro arquivos ativos.

**Executados nesta rodada: nenhum.** Node/pnpm locais, npm, Electron, safeStorage/DPAPI, binários, modelos, MCP, servidor local, GPU e estado do checkout Windows não foram acessados. Os testes CJS usam `fakeSafeStorage()`; não provam DPAPI Windows.

## 6. Prioridade de tratamento

| Prioridade | Síntese |
|---|---|
| P0 | Nenhum risco crítico confirmado por esta auditoria estática. |
| P1 | Tornar o build reprodutível e bloquear ativação do Kernel TS até paridade de segurança. |
| P2 | Resolver contratos UI/provedores, harness E2E, fronteira de consentimento, herança de ambiente e configurações D:\. |
| P3 | Consolidar README, atualizar índices/status e separar protótipos/artefatos históricos da documentação operacional. |

O plano, critérios de aceite e evidências detalhadas estão nos arquivos R02 desta pasta.

## 7. Estado de encerramento

**R02 = PARCIAL / REVIEW REQUIRED.** O snapshot remoto foi inventariado integralmente por metadados e os caminhos críticos foram auditados estaticamente. Checkout Windows, runtime Electron, 31 testes, safeStorage real, GPU, instalação e processos locais permanecem **NOT RUN / BLOCKED**. Não houve alteração do produto nem de configuração operacional. A única publicação desta rodada é documentação em branch/PR, sujeita à revisão independente.