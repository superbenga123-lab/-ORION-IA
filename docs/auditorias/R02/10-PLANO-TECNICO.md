# R02 — Plano técnico de tratamento e critérios de aceite

**Status:** recomendações documentais; implementação NÃO autorizada.  
**Princípio:** resolver incoerências de execução e segurança antes de ampliar capacidades ou integrar o Kernel TS.

## 1. Ordem de trabalho sugerida

| Ordem | Prioridade | Resultado | Dependências | Critério de aceite verificável |
|---:|---|---|---|---|
| 0 | Gate | Revisão independente da R02 e obtenção do relatório local Windows | PR R02, agente revisor, executor Windows | Parecer sobre documentos e coleta local com HEAD/status/remotes e versões confirmadas |
| 1 | P1 | Um fluxo de build/dev/test suportado | Escolha formal entre PNPM monorepo scaffold e Electron NPM atual | Cada comando documentado aponta para pacote existente; smoke clean clone confirma manifests; nenhuma filter aponta para app inexistente |
| 2 | P1 | Reprodutibilidade da distribuição offline | Inventário de modelos, llama-server, DLLs, Node portátil, MCP node_modules, installer.nsh e licenças | Provisionamento automatizado/versionado com hashes e licenças; dist produz artefato com SHA-256SUMS verificável em ambiente limpo |
| 3 | P1 | Gate de segurança para Kernel Core TS | ADR de integração; auditoria dos contratos e APIs | TS não escreve/remove diretamente; adapters delegam a WriteService; MCP recebe env mínimo; consentimento e folder permissions passam por autoridade Main-side; testes equivalentes |
| 4 | P2 | Corrigir ou limitar UI de providers | Definição de escopo comercial/funcional por provider | UI anuncia apenas Local+NVIDIA, ou cada provider tem bridge Main, configuração, auth, endpoints, streaming, testes e consentimento |
| 5 | P2 | Fortalecer trust boundary do consentimento | Alteração separada de autenticação/consentimento | Consentimento é confirmado no Main com desafio one-shot/provedor/modelo e não apenas boolean do renderer; testes IPC de spoof/replay |
| 6 | P2 | Ambiente de processos mínimos | Revisar supervisor do llama-server | Child recebe allowlist equivalente ao MCP Host; teste comprova que env sensível do Main não é herdado |
| 7 | P2 | E2E isolado e determinístico | Escolher Playwright Electron launcher/profile | Fixture inicia/encerra app próprio, userData temporário, sem CDP global, teste serial ou page por worker, asserts de efeitos de negócio |
| 8 | P2 | Cobertura de filesystem e concorrência | Harness temporário Windows | Casos junction/reparse, UNC, ADS, hardlinks, traversal, expectedHash, rollback, audit e duas instâncias concorrentes |
| 9 | P2 | Portabilidade dos paths D: | Config por perfil e bootstrap de toolchains | Nenhum caminho absoluto de máquina hardcoded nos arquivos distribuídos; validação explícita de executáveis e hashes |
| 10 | P2 | Diagnóstico GPU/CPU real | Decisão de suporte hardware | Documentar CPU-only como requisito ou criar binário GPU separado; detectar driver/backend, medir VRAM e testar sem degradar CPU |
| 11 | P3 | Documentação operacional | README/quick start e docs | Clean install/setup documenta Node, pnpm/NPM, modelo, MCP, binários, licença, start, tests, dist, troubleshooting |
| 12 | P3 | Separar arquivos históricos | Plano de preservação independente; não apagar agora | Índice de arquivo histórico e caminhos ativos claros; nenhuma remoção de backup sem autorização específica |


| 1A | P1 | Reconciliar script check:plugin-isolation | Root package.json declara scripts/check-plugin-isolation.mjs ausente no tree | O script existe e tem teste, ou o comando é removido/documentado como não disponível |

## 2. P1 — build reprodutível

### 2.1 Contrato de workspace

A raiz atual mistura:
- workspace PNPM com filtros para @orion-ia/web, @orion-ia/desktop e @orion-ia/e2e ausentes;
- packages/kernel, plugins/kernel-core e bundled-plugins;
- aplicação Electron independente em 01-INTERFACE com package-lock e npm run start/dist.

Decisão necessária: um único caminho oficial de desenvolvimento/empacotamento ou uma separação explícita dos dois sistemas, com documentação e CI de cada um. Não criar apps/packages por suposição.

### 2.2 Recursos externos de build

Manter os modelos fora do Git é aceitável para arquivo multi-GB, mas o build deve validar e provisionar explicitamente:
- llama-server.exe, DLLs e licença;
- MCP node_modules com lockfile determinístico;
- Node portátil e toolchains permitidos;
- GGUF sidecar + licença/notice + origem e hash;
- build/installer.nsh.
Critério: setup de provisionamento com SHA e origem/licença; build em ambiente limpo sem depender de D: existente.

## 3. P1 — Kernel TS e paridade de segurança

Antes de carregar kernel-core:
- remover filesystem write/delete direto do ToolBroker TS ou obrigá-lo a usar adapter Main-side que chama WriteService CJS;
- validar consentimento remoto e segredos via CloudProviderService CJS;
- MCPGateway TS não recebe command/cwd/env arbitrários sem registry allowlisted; process.env não é herdado;
- FolderAccessManager TS deve ser adapter de autoridade única ou não participar do runtime;
- permission manifests precisam de enforcement real e testes;
- incluir contrato de shutdown/dispose e erro fail-closed.

Aceite: testes adversariais e equivalência dos contratos CJS/TS, sem dual-write nem dois owners de estado.

## 4. P2 — consentimento e subprocessos

- Main deve gerar desafio de consentimento de uso único, associado a provider/model/session/expiry e consumido no handler.
- Não aceitar consent:true isolado como prova de ação deliberada.
- LocalServerSupervisor deve construir env por allowlist, sem transportar chaves de desenvolvimento ou sessão para o servidor GGUF. Apenas variáveis de Windows, PATH necessário e LLAMA_API_KEY efêmero.
- Testes comprovam que API_KEY/GITHUB_TOKEN/NVIDIA_API_KEY do ambiente pai não chegam ao processo filho.

## 5. P2 — E2E e testes de regressão

E2E precisa:
- iniciar exe/app com userData em temp e porta livre;
- controlar processo proprietário e encerrar em finally;
- uma page isolada por teste/worker e paralelismo compatível;
- assertions de ações funcionais (projeto persiste, chat stream, cancelamento, autorização, import/export);
- logs/screenshots somente em falha com dados sensíveis mascarados.

Cobertura CJS mínima:
- AccessPolicy em Windows junction/reparse, path traversal, UNC, ADS, hardlink;
- FolderAccessManager authorization/persistence/isolation;
- WriteService expectedHash, backup/restore, atomicity, stale hash, lock cross-process;
- MCP Host child env, timeout, shutdown, read-only;
- provider consent, key rotation, fail-closed rollback;
- IPC sender/frame/origin e channels not exposed.

## 6. P2 — provedores e GPU

- Corrigir copy da tela para refletir apenas os provedores habilitados.
- Antes de liberar mais providers, verificar endpoints/capacidades, credenciais, DNS/SSRF, SSE, rate limits, error redaction, timeout e política de consentimento.
- GPU: decidir oficialmente se v0.2.9 é CPU-only. Se sim, exibir claramente isso e manter layers=0. Se houver necessidade GPU, produzir uma variante de binário, validar drivers/VRAM, testar com hardware real e manter fallback CPU.

## 7. P2 — configuração portátil

- Substituir D: hardcoded por resolvedoras relativas à raiz/perfil/recursos instalados.
- Dev registry e installed registry devem ser gerados de um schema comum e testados; paths vazios/disabled em installed devem ter UX explícita.
- Evitar versionar preferências individuais como estado operacional; adotar defaults declarativos e config local ignorada.

## 8. Gating e não autorização

Este plano não executa etapas. Cada mudança requer uma ordem posterior explícita, PR própria, testes associados e review. Até lá:
- manter kernel-core fora do boot;
- não ampliar provedor;
- não alterar GPU/runtime;
- não alterar instalador;
- não apagar BACKUP_ / release / modelo;
- não modificar credenciais, configuração local ou dados de usuário.