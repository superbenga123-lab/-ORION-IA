# Plano de adaptação e migração incremental — Media Core ORION IA

**Revisão:** 2026-12-06  
**Base:** main @ d85fbf7fdb8d8463f60e559fffe460ed78a13c0d  
**Estado:** roadmap de engenharia proposto; implementação não autorizada/não realizada nesta missão.

## 1. Objetivo

Definir como incorporar um núcleo de produção musical e audiovisual ao ORION IA existente com o menor risco e o máximo reaproveitamento, preservando o runtime Electron, chat, estado, permissões, identidade visual, provedores LLM e projetos de usuário.

## 2. Princípios e decisões de migração

1. Sem reconstrução: manter o runtime CommonJS da aplicação Electron ativa.
2. Composition Root como integração: registrar serviços de mídia em 05-APLICACAO/services/nucleo/composition.cjs, injetando dependências e retornando fachadas.
3. Main como autoridade: credenciais, aprovações, filesystem, rede externa, download, subprocessos e IPC são do Main.
4. Preload allowlist: adicionar apenas métodos de caso de uso, sem expor ipcRenderer, fs, shell ou fetch ao Renderer.
5. Chat existente: integração do chat ocorre por uma ferramenta/contrato interno mínimo ou intenção de domínio controlada; não trocar ChatService nem ModelRouter.
6. Sem equipe de agentes internos: o ORION Geral e o chat continuam; CreativeDirectionService é serviço determinístico/assistido, não agente autônomo.
7. Separar mídia do LLM: MediaProviderRegistry/Adapters não são extensões triviais do CloudProviderService.
8. Sem duplicação de estado: MediaProject/Job/Asset possuem fonte de verdade própria. HistoryStore não guarda jobs; ProjectMemory não guarda binários; ProjectExecutionManager não é job queue de provider.
9. Sem duplicação de lixeira: ProjectTrashService permanece o proprietário da lixeira.
10. Entrega incremental: cada fase produz uma fatia testável e um checkpoint. A próxima depende do gate anterior.

## 3. Classificação dos componentes atuais

| Elemento existente | Classificação | Ação proposta | Restrição |
|---|---|---|---|
| 01-INTERFACE/main.js | AMPLIAR | Registrar IPC e eventos de mídia gradualmente | Não criar handlers até cada caso de uso existir |
| 01-INTERFACE/preload.js | AMPLIAR | Allowlist tipada orion.media.* | Nenhum acesso genérico |
| 01-INTERFACE/src/renderer/pro-shell.js | INTEGRAR | Entrada Workspace de Mídia e aprovação | Preservar chat, tokens visuais e fluxos atuais |
| 05-APLICACAO/services/nucleo/composition.cjs | AMPLIAR | Instanciar MediaFacade e dependências | Não criar composição paralela |
| chat-service.cjs | PRESERVAR / INTEGRAR | Encaminhar intents/calls apenas após contrato definido | Não inserir estado de mídia no histórico de conversa |
| cloud-provider-service.cjs | PRESERVAR | Reutilizar apenas padrões seguros de credencial/transporte se compatíveis | Não transformar em gateway genérico de áudio/vídeo |
| model-router.cjs | PRESERVAR | Continuar router de LLM | Não tratar geração binária como chat completion |
| agent-registry.cjs e agentes.json | PRESERVAR | Manter ORION Geral | Sem agentes de mídia nesta etapa |
| attachment-service.cjs | NÃO ALARGAR | Permanecer em anexos de chat de documentos/imagens | Não adicionar MP3/MP4 automaticamente |
| folder-attachment-service.cjs | INTEGRAR COM CUIDADO | Reaproveitar permissões de pasta onde apropriado | Não assumir attachment arquivado equivale a media asset |
| json-store.cjs | REUTILIZAR | Metadados/manifests com schema version | Não armazenar binários grandes em JSON |
| history-store.cjs | PRESERVAR | Histórico de conversa | Não fazer dele banco de jobs/assets |
| project-memory.cjs | PRESERVAR / INTEGRAR | Decisões/contexto técnico opcional | Não guardar prompts/outputs binários completos |
| project-execution-manager.cjs | PRESERVAR | Planejamento de fases de projeto de software | Não substituir MediaJobService |
| project-trash-service.cjs | INTEGRAR | Lixeira, restore e delete controlado | Não criar segunda lixeira |
| access-policy.cjs, folder-access-manager.cjs, workspace-session.cjs | REUTILIZAR / AMPLIAR | Validar escopo, autorização e diretórios de mídia | Mapear ownership/paths antes de mutar |
| write-service.cjs | REUTILIZAR QUANDO COERENTE | Escrita protegida de arquivos de projeto | Binários precisam de fluxo de import/export próprio |
| tool-broker.cjs / ToolManager | AVALIAR | Ferramentas específicas de probe/render, se política permitir | Sem shell arbitrário; argumentos separados e binário pinned |
| Kernel TypeScript/plugin runtime | NÃO ATIVAR | Manter estado atual CJS como fonte operacional | Sem migração paralela nesta missão |

A classificação deriva da inspeção estática da branch main. Quando implementar, reler fontes e confirmar hashes/estrutura atualizada.

## 4. Plano por fases e gates

### Fase 0 — Fundação e contratos

**Objetivo:** fixar propriedade, schemas, invariantes e diretório gerenciado antes de importar arquivos.

Entregáveis:
- contratos de MediaProject, MediaAsset, MediaJob, MediaProvider, CostLedger, UserApproval;
- JSON Schemas e validators de runtime;
- schemaVersion + migração compatível;
- MediaFacade inicial;
- store de metadados e asset path resolver;
- documentação de ownership e fronteiras.

Testes:
- payload inválido, campos ausentes/null/limites;
- schema version desconhecida;
- project ownership e escopo de workspace;
- traversal, symlink/junction e caminho físico;
- escrita atômica/backup/recuperação;
- secrets redaction e limites de JSON.

Gate: estado de mídia não duplica chat/project memory; paths só resolvem sob root autorizado.

### Fase 1 — Importação e biblioteca de mídia

**Objetivo:** permitir que usuário importe áudio e referência visual ao projeto e consiga reabrir, listar e exportar assets.

Serviços:
- MediaAssetStore;
- AudioImportService;
- ImageReferenceImportService;
- MediaMetadataProbe;
- asset lifecycle bridge ao ProjectTrashService.

Testes:
- MP3, WAV, FLAC e AAC/M4A (somente se parser/licença suportar);
- MP4/MOV/WebM para referências de vídeo, por política futura;
- arquivo truncado, extensão enganosa, MIME mismatch, metadata malformed;
- arquivos grandes, vazio, symlink, permissão negada, disco cheio;
- SHA-256 antes/depois de cópia, concorrência e duplicate content;
- não editar/deletar original.

Gate: arquivos reais são gerenciados, hash confere, projeto reabre com metadados/paths resolvidos sem depender da conversa.

### Fase 2 — Análise de áudio e letra

**Objetivo:** produzir AudioAnalysisReport e MusicStructure para qualquer faixa importada/gerada.

Serviços:
- AudioAnalysisService;
- beat grid/onset analysis;
- section estimation;
- energy curve;
- lyrics alignment (quando input/técnica existir);
- preview waveform/proxy.

Testes:
- silêncio, ruído, áudio muito curto, fade, música sem batida clara;
- halftime/doubletime BPM;
- sample rates/canais diversos;
- drift de timestamps;
- confiança baixa e campos UNKNOWN;
- repetibilidade do algoritmo/versionamento.

Gate: BPM/segmentos têm origem/confiança, podem ser corrigidos e não bloqueiam videoclipe quando análise incerta.

### Fase 3 — Primeira geração musical real (um adaptador)

**Objetivo:** completar um ciclo de geração a arquivo final em um fornecedor aprovado.

Antes de implementar:
- obter OpenAPI/schema oficial completo;
- confirmar plano, preço, unidade de cobrança e limite;
- confirmar licença e retenção de dados;
- avaliar idioma português, letra/vocais e qualidade;
- definir idempotência, polling, falhas, reembolso e cancelamento;
- selecionar primeiro provedor em ADR com evidências.

Candidatos atuais:
- MusicCreator: endpoint Generate e preço são publicados, mas contratos das demais operações e licença API não estão completos no material público acessível;
- Google Lyria 3.5: suporte a música completa com vocais e API documentada, mas licença/termos e custo final por cenário devem ser validados;
- ACE-Step 1.5: self-hosting sob código MIT, porém pesos/checkpoints separados, hardware e execução local precisam ser validados;
- ElevenLabs Music e Stable Audio são candidatos complementares conforme requisito musical concreto.

Implementação mínima:
- MusicGenerationService;
- um adapter;
- JobService;
- CostLedger;
- one-shot approval;
- status polling;
- download e output validation.

Teste de contrato obrigatório, sem pagar em testes. Teste live só com uma autorização separada, teto de custo definido e credencial do usuário.

Gate: uma faixa real foi recebida e validada em ambiente autorizado; retries não causam geração duplicada; custo/termos são registrados.

### Fase 4 — Direção criativa e storyboard

**Objetivo:** traduzir Audio Map + briefing em cenas revisáveis sem solicitar vídeo ainda.

Serviços:
- CreativeDirectionService;
- VisualBibleService;
- StoryboardService;
- SceneService;
- edição de prompts/cues.

Testes:
- consistência de IDs/referências;
- intervalos sobrepostos/fora da duração;
- mudança de faixa ou análise invalidando storyboard;
- referências inexistentes;
- revisão/aceitação de cena;
- edição manual mantendo parent revisions;
- proporções e presets.

Gate: usuário aprova storyboard completo e custo estimado de vídeo antes de chamada externa.

### Fase 5 — Geração de imagem/referências

**Objetivo:** permitir criar/validar Bíblia Visual e referências de personagem/cenário.

Serviços:
- ImageGenerationService (adaptador independente);
- reference asset manager;
- visual review/continuity metadata.

Critérios:
- contratos oficiais, política de conteúdo e licença por modelo;
- imagem de referência, aspectos, limites/tamanho;
- não confundir imagem gerada com personagem canônico até aprovação do usuário.
- nenhuma geração paga sem approval.

Gate: referências aprovadas, versionadas e reusáveis por múltiplas cenas.

### Fase 6 — Geração de vídeo por cena

**Objetivo:** gerar e revisar takes independentes por cena.

Primeiro adaptador candidato: avaliar Kling 4.0 e Runway Dev; Google Gemini Omni Flash como candidato específico a clipes curtos com áudio nativo e refinamento conversacional.

Implementar:
- VideoGenerationService;
- provider adapter;
- payload mapping de refs;
- jobs/polling/reconciliation;
- URL expiry/download;
- per-scene budgets;
- SceneRevision;
- QualityService.

Testes:
- mock de cada estado e erro;
- task submit com resposta perdida;
- timeout e unknown provider state;
- task URL expirada;
- referência inválida/tamanho limite;
- cancelamento e reembolso segundo contrato;
- concorrência/limites de taxa;
- cena aprovada não sobrescrita.

Gate: uma cena real é gerada e armazenada, revisões anteriores permanecem íntegras e custo tem proveniência.

### Fase 7 — Sincronização e editor timeline

**Objetivo:** montar o videoclipe em timeline multipista.

Serviços:
- SyncPlanner;
- TimelineService;
- TimelineValidator;
- timeline UI;
- proxy playback.

MVP:
- vídeo, faixa musical, efeitos/voz, legendas e gráficos;
- mover, cortar, split, trim, fade, transição simples;
- beat snap opcional;
- undo/redo e autosave controlado;
- playback de preview e timecode.

Testes:
- edição não destrutiva;
- posição racional/frame-aligned;
- sync AV e round-trip de timeline;
- crash/recovery de estado;
- undo/redo de operações encadeadas;
- assets removidos/movidos;
- playback com fontes variáveis.

Gate: timeline salva, abre e reproduz de forma consistente; referências não ficam órfãs.

### Fase 8 — Renderização local e exportação

**Objetivo:** gerar arquivo final de videoclipe usando preset reproduzível.

Dependências:
- avaliação e aprovação de FFmpeg/FFprobe ou motor equivalente;
- binário/version/checksum/licenças;
- processo isolado, sem shell, time/resource limits;
- perfil de saída e progress.

Saídas iniciais:
- MP4/H.264/AAC (somente se build e codec/licença forem aprovados);
- 16:9, 9:16, 1:1;
- 24/25/30 fps conforme preset;
- perfil de qualidade selecionável.

Testes:
- render de clipe curto e faixa longa;
- saída sem áudio, sem vídeo, áudio drift, frame black, formato inválido;
- cancelamento, falta de disco, processo encerrado;
- FFprobe valida duração, codec, dimensões, fps, audio streams;
- export path escolhido pelo usuário e hash de integridade.

Gate: arquivo final abre em player externo, duração/streams batem com preset e arquivo tem hash/metadata.

### Fase 9 — Integração com o chat e acabamento

**Objetivo:** fazer a conversa existente orquestrar a experiência sem converter chat em uma segunda UI de edição.

Fluxos:
- “Crie música a partir desta letra”;
- “Importe esta faixa e analise o BPM/estrutura”;
- “Crie conceito/storyboard para esta faixa”;
- “Aprove o orçamento e gere as cenas”;
- “Regere somente a cena X”;
- “Monte a timeline e exporte em 16:9”.

O chat apresenta progresso, resultados, aprovações e alertas. O workspace de mídia é uma área visual de projeto/edição; não substituir o chat nem o mecanismo atual de agentes.

Gate: E2E de geração musical → vídeo por cena → timeline → render, com custo e auditoria, não apenas UI.

## 5. Matriz requisito → fase → evidência

| Requisito | Fase | Evidência para aceite |
|---|---|---|
| Importação de música externa | 1 | Arquivo gerenciado, hash e metadados |
| BPM/estrutura | 2 | Relatório confidence/source/version |
| Música gerada | 3 | Áudio recebido, validado e ledger fechado |
| Direção criativa | 4 | CreativeBrief versionado |
| Personagens/cenários | 5 | VisualBible aprovada e reference assets |
| Storyboard | 4 | Scene intervals revisáveis |
| Geração individual | 6 | SceneRevision + output asset |
| Regeneração isolada | 6 | Hash/ID de revisões preservados |
| Sincronização | 7 | Timeline alinhada ao Audio Map |
| Editor | 7 | CRUD/undo/redo de clips com persistência |
| Renderização | 8 | Arquivo validado pelo probe |
| Integração com chat | 9 | E2E aprovado do pedido ao export |

## 6. Estratégia de testes global

- Unitário: validação de schemas, custo, normalização, estados e timeline.
- Contrato: request/response/erros por versão de API, com mocks versionados.
- Integração: IPC, store, path resolver, jobs, adapters e lifecycle.
- E2E com mocks: chat → media project → jobs → assets → timeline → render fixture.
- E2E live: uma operação por provedor em conta/teste autorizada e com limite de custo.
- Segurança: SSRF, path traversal, symlink/junction, segredo no renderer/log, IPC sender, URL download, parser media, resource exhaustion.
- Qualidade: áudio não é truncado, export tem áudio/vídeo, timestamps não driftam, cena aceita não muda, reabrir projeto mantém estado.
- Regressão: executar suíte existente antes/depois e identificar baseline real; não usar contagens históricas sem confirmar.

Estado de testes desta missão: não executados. A publicação é documental e feita por API GitHub; não houve acesso ao runtime local para Electron, FFmpeg, hardware ou provedores.

## 7. Gates de autorização independentes

| Operação | Autorização |
|---|---|
| Pesquisa pública e documentação | Permitida na missão documental |
| Prototipagem com mocks/fixtures | Exige autorização de implementação correspondente |
| Instalar pacotes/binários/FFmpeg/REA/Hydra | Exige autorização explícita separada |
| Criar conta ou API key | Exige autorização explícita |
| Upload de mídia para nuvem | Consentimento por arquivo/provedor/uso |
| Chamada paga de música/imagem/vídeo | Aprovação one-shot com custo máximo |
| Aumentar orçamento/retry/regenerar | Nova aprovação quando houver cobrança adicional |
| Deletar arquivos ou migrar dados | Gate de alto impacto e recuperação |
| Build/instalador/release | Autorização e verificação próprias |
| Merge de PR | Autorização explícita do usuário |

## 8. Riscos e mitigações

| Risco | Mitigação |
|---|---|
| APIs mudam ou não expõem operação anunciada no site | Contratos oficiais versionados + estado UNKNOWN + adapters |
| Custo cresce por cena/regeneração | Preview de orçamento, teto por projeto/job e approval digest |
| Task remota submetida sem resposta | UNKNOWN_PROVIDER_STATE + reconciliação; não retry cego |
| Assets grandes e consumo de disco | Limites, quota, proxies, retention e lifecycle integrado |
| Inconsistência visual | Bible versionada, refs, revisão humana e score assistido |
| Drift de áudio e vídeo | timebase racional, sample/frame timestamps e quality checks |
| Licença de modelos/builds/inputs | matriz por asset/model/build e review jurídico aplicável |
| Dependência de um único fornecedor | adapters independentes e contratos normalizados |
| Falha de render local | processo limitado, logs, recuperação e validação FFprobe |

## 9. Critério de encerramento do plano

A implementação só é considerada funcional quando o usuário consegue importar ou gerar uma faixa, analisar, aprovar briefing e custos, gerar cena real, editar timeline, renderizar um vídeo e reabrir o projeto preservando a integridade. Ter uma tela, um botão ou um job no estado SUCCEEDED não é suficiente.

## 10. Fontes e referências

- docs/engenharia-reversa/BUZZY-ENGENHARIA-REVERSA-FUNCIONAL.md
- docs/engenharia-reversa/MUSICCREATOR-ENGENHARIA-REVERSA-FUNCIONAL.md
- docs/engenharia-reversa/MATRIZ-COMPARATIVA-DE-REFERENCIAS.md
- docs/ARQUITETURA-MEDIA-CORE.md
- docs/ARQUITETURA-GERACAO-MUSICAL.md
- docs/ARQUITETURA-GERACAO-AUDIOVISUAL.md
- docs/GITHUB-VERSIONING-POLICY.md
- AGENTS.md
