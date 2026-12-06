# Arquitetura proposta — Media Core do ORION IA

**Revisão:** 2026-12-06  
**Base analisada:** branch main, HEAD d85fbf7fdb8d8463f60e559fffe460ed78a13c0d  
**Estado deste documento:** proposta arquitetural; nada aqui declara serviços implementados.

## 1. Decisão arquitetural

O Media Core será uma camada de domínio CJS, executada no processo Main do Electron e composta no Composition Root que já existe. O chat atual continua como interface principal de comunicação e controle. Não será criado um conjunto de agentes autônomos internos nesta etapa.

O núcleo de mídia é responsável por estado, arquivos, jobs, provedores, orçamento, análise, storyboard, cenas, timeline, renderização e validação. Os provedores externos executam operações específicas; não são donos do projeto nem do histórico canônico.

**Princípio central:** um MediaProject, uma fonte temporal de áudio, um repositório de assets e um ledger de operações/custos por projeto. Todo resultado deve ser rastreável à solicitação, aprovação, provedor, modelo, versão, parâmetros, tentativas e asset resultante.

## 2. Fatos do repositório atual que condicionam a proposta

| Elemento observado na main | Estado observado | Consequência |
|---|---|---|
| Electron 45.4.1; app 0.2.9 | Manifesto de 01-INTERFACE/package.json | Manter runtime e evolução incremental |
| Main e Preload CJS | 01-INTERFACE/main.js e preload.js | Usar contratos IPC allowlist existentes |
| Runtime Renderer PRO | src/renderer/pro-shell.js e plan-preview.js | Acrescentar tela/área de mídia sem substituir a shell |
| Composition Root | 05-APLICACAO/services/nucleo/composition.cjs | Ponto de montagem dos serviços de domínio |
| ChatService / ModelRouter / CloudProviderService | Serviços CJS existentes | Preservar chat e provedores LLM; não transformá-los em provedores de mídia |
| AttachmentService | Permite documentos/imagens; não permite MP3/WAV/MP4/MOV na allowlist atual | Criar importação gerenciada de mídia, não alargar indiscriminadamente anexos de chat |
| JsonStore | Escrita JSON com validação e proteção de arquivo | Persistir metadados limitados; não guardar binários em JSON |
| HistoryStore | Histórico de conversas, limite de 100 e 2 MiB | Não usar como armazenamento de jobs ou assets |
| ProjectMemory | Memória/decisões do projeto | Não usar como catálogo binário nem fila |
| ProjectExecutionManager | Planejamento genérico de projeto/fases/tarefas | Pode acompanhar marcos, mas não substitui fila assíncrona de provedor |
| ProjectTrashService | Lixeira já integrada a Main/Preload e composição; suporta classes de arquivo e hash | Integrar o ciclo de assets à lixeira existente; não criar segunda lixeira |
| IPC atual | Não há namespace de mídia orion:media:* | Novos canais ainda serão necessários |
| 07-CONFIGURACOES/agentes.json | Um agente interno padrão, ORION Geral | Preservar o modelo de agente atual; sem frota interna |

A auditoria foi estática do conteúdo remoto. Não foi executado Electron local, testes locais ou verificação do hardware Windows nesta missão.

## 3. Contexto e fronteiras

    Renderer / chat atual
        │  ações de domínio pela API exposta no Preload
        ▼
    Preload (allowlist explícita)
        │  IPC tipado
        ▼
    Main Electron
        ├── valida remetente, frame e entrada IPC
        ├── coleta aprovação de custo em fluxo confiável
        ├── Composition Root
        │     └── MediaFacade
        │          ├── MediaProjectService
        │          ├── MediaAssetStore
        │          ├── MediaJobService
        │          ├── MediaProviderRegistry
        │          ├── ProviderAdapters
        │          ├── AudioAnalysisService
        │          ├── MusicGenerationService
        │          ├── CreativeDirectionService
        │          ├── StoryboardService
        │          ├── SceneService / VisualBible
        │          ├── TimelineService
        │          ├── MediaCostService
        │          ├── RenderService
        │          └── MediaQualityService
        ├── Credential Store / rede autorizada
        └── Event bridge de progresso
                 │
                 ▼
    Sistema de arquivos local / APIs oficiais de provedores

**Regras de fronteira**
- Renderer nunca recebe chave de API e não chama endpoint remoto diretamente.
- Main é o único processo autorizado a lidar com segredos, aprovação, upload/download e operações pagas.
- ProviderAdapter não altera diretamente o estado do Renderer nem o arquivo do projeto; retorna resultados normalizados.
- MediaJobService é dono do ciclo de vida do job.
- MediaAssetStore é dono de integridade, destino e metadados do arquivo.
- Timeline é dona do arranjo de edição; não altera o asset original.
- ProjectTrashService continua dono da experiência de lixeira/restore/delete, enquanto MediaAssetStore informa os vínculos/manifestos que precisam ser atualizados de forma segura.

## 4. Componentes propostos

| Serviço | Responsabilidade exclusiva | Não deve fazer |
|---|---|---|
| MediaFacade | Fachada de caso de uso para chat/UI; valida sequência e delega | Implementar protocolo de cada API |
| MediaProjectService | Criar, abrir, versionar e arquivar projeto de mídia | Guardar bytes de áudio/vídeo em JSON |
| MediaAssetStore | Importar, validar, copiar, hash, resolver e exportar assets gerenciados | Fazer geração remota |
| MediaJobService | Fila, estados, idempotência, concorrência, retries, cancelamento e reconciliação | Decidir conteúdo criativo |
| MediaProviderRegistry | Capacidades, modelos, limites, custos-base, disponibilidade e data da última validação | Guardar credenciais em objeto enviado ao Renderer |
| ProviderAdapter | Converter contratos internos para API específica e normalizar resposta | Fazer UI, montar timeline ou definir política de orçamento |
| MediaCostService | Estimar, reservar, cobrar/registrar real, reembolso e orçamento | Autorizar a si próprio |
| UserApprovalService | Emitir/validar autorização de uma operação paga, com digest, teto e expiração | Aceitar booleano vindo diretamente do Renderer |
| AudioAnalysisService | Obter metadados, beat grid, segmentos, energia e relatório versionado | Alegar precisão sem confiança/validação |
| MusicGenerationService | Regras de negócio de geração musical | Conter credenciais/endpoints de provedores |
| CreativeDirectionService | Traduzir briefing/música em direção editorial estruturada | Submeter geração paga |
| VisualBibleService | Personagens, ambientes, figurinos e referências canônicas | Prometer identidade perfeita entre modelos |
| StoryboardService | Planejar e versionar cenas | Gerar vídeo diretamente |
| SceneService | Contrato de cena, execução por cena, revisão, aprovação e regeneração | Sobrescrever revisões aceitas |
| TimelineService | Trilhas, clips, posição, trim, split, transições e histórico de edição | Alterar arquivos fontes |
| RenderService | Render local por perfil e processo controlado | Executar shell arbitrário |
| MediaQualityService | Validar duração, dimensões, codec, integridade e checks de mídia | Declarar qualidade estética perfeita automaticamente |

## 5. Estrutura de módulos sugerida

A estrutura abaixo é proposta, não corresponde a arquivos existentes:

    05-APLICACAO/services/media/
      media-facade.cjs
      media-project-service.cjs
      media-asset-store.cjs
      media-job-service.cjs
      media-provider-registry.cjs
      media-cost-service.cjs
      user-approval-service.cjs
      audio/
        audio-import-service.cjs
        audio-analysis-service.cjs
        audio-metadata.cjs
        beat-grid.cjs
        music-structure.cjs
      music/
        music-generation-service.cjs
        provider-adapters/
          musiccreator-adapter.cjs
          lyria-adapter.cjs
          acestep-adapter.cjs
          eleven-music-adapter.cjs
          stable-audio-adapter.cjs
      video/
        creative-direction-service.cjs
        visual-bible-service.cjs
        storyboard-service.cjs
        scene-service.cjs
        visual-continuity-service.cjs
        provider-adapters/
          kling-adapter.cjs
          runway-adapter.cjs
          google-video-adapter.cjs
          minimax-adapter.cjs
      timeline/
        timeline-service.cjs
        timeline-validator.cjs
      render/
        render-service.cjs
        ffmpeg-process-manager.cjs
      quality/
        media-quality-service.cjs
      schemas/
        media-project.schema.cjs
        media-job.schema.cjs
        media-asset.schema.cjs

    05-APLICACAO/tests/
      unit/media/
      contract/media/
      integration/media/
      fixtures/media/

    01-INTERFACE/src/renderer/
      media-workspace.js
      media-workspace.css
      media-timeline.js

A implementação deverá seguir o padrão de organização real encontrado quando a fase de código for autorizada; esta árvore não é uma instrução para criar todos os arquivos em uma única etapa.

## 6. Contratos de domínio essenciais

### 6.1 MediaProject

Campos mínimos propostos:
- projectId: identificador estável;
- schemaVersion: versão do contrato;
- name: nome;
- status: DRAFT | ACTIVE | PAUSED | ARCHIVED;
- primaryAudioAssetId: faixa principal opcional;
- assetIds: referências a assets gerenciados;
- storyboardId e timelineId: referências;
- visualBibleId: referência canônica;
- costBudget: limite e moeda configurados;
- createdAt / updatedAt;
- settings: proporção, perfil de exportação e preferências.

### 6.2 MediaAsset

- assetId, projectId, kind: AUDIO | VIDEO | IMAGE | SUBTITLE | MIDI | OTHER;
- originalName, managedRelativePath, mimeDetected, extension;
- sizeBytes, sha256, durationMs, width, height, sampleRate, channels, codec quando aplicável;
- sourceKind: USER_IMPORT | PROVIDER_OUTPUT | DERIVED | REFERENCE;
- parentAssetId e provenance;
- validationStatus e validationMessages;
- licenceStatus, rightsEvidenceRefs e userRightsDeclaration;
- createdAt, updatedAt.

Caminho persistido como referência relativa ao root autorizado do projeto ou armazenamento gerenciado; não aceitar caminho absoluto fornecido pelo Renderer. A resolução ocorre no Main e precisa rejeitar path traversal e symlink escape.

### 6.3 MediaJob

- jobId, projectId, operation, providerId, modelId;
- inputAssetIds, inputDigest e normalizedRequest;
- state, progress, createdAt, submittedAt, completedAt;
- providerTaskId, providerRequestId, idempotencyKey;
- attempt, maxAttempts, nextPollAt;
- costEstimate, costReserved, costActual, currency;
- approvalId;
- outputAssetIds;
- errorCode, safeErrorMessage, retryClass;
- traceId e provenance.

### 6.4 ProviderAdapter

Cada adaptador deverá implementar conceitualmente:
- describeCapabilities();
- validateRequest();
- estimateCost();
- submit();
- getStatus();
- cancel() somente quando suportado;
- fetchOutputs();
- normalizeError();
- reconcileUnknownSubmission() quando houver consulta por task id/idempotency.

Capacidades devem ser declaradas por modelo e versão. Não assumir que todos os modelos do mesmo provedor aceitam áudio, imagens, clipes de referência, lip sync ou a mesma duração.

### 6.5 CostLedger e UserApproval

Cada lançamento contém provider, model, operation, quantidade/unidade, moeda, taxa e versão de tabela de preços, estimativa, custo real, timestamp, job, tentativa, reembolso e saldo, quando exposto pelo provedor.

A aprovação é um token efêmero emitido no Main e vinculado a:
- digest do payload normalizado;
- provedor/modelo/operação;
- teto máximo de custo e moeda;
- número máximo de execuções/tentativas autorizadas;
- projeto e job;
- expiração e identificador único.

Alterar prompt, modelo, duração, resolução, número de outputs ou outro parâmetro que afete o custo invalida a aprovação. Um retry de geração faturável precisa de regra própria; não herda automaticamente a aprovação original.

## 7. Ciclo de vida do job

Estados propostos:

    DRAFT
      → AWAITING_APPROVAL
      → QUEUED
      → SUBMITTING
      → SUBMITTED
      → RUNNING
      → DOWNLOADING
      → VALIDATING
      → COMPLETED

Estados alternativos:
- CANCEL_REQUESTED → CANCELLED;
- RETRYABLE_FAILED;
- FAILED;
- BLOCKED;
- UNKNOWN_PROVIDER_STATE (timeout após submissão sem confirmação do fornecedor).

**Regra contra cobrança duplicada:** se o cliente perder a resposta da chamada de geração depois de enviá-la, não repetir automaticamente uma operação não idempotente. Primeiro reconciliar pelo request/task id, external id ou consulta de histórico do provedor. Se não houver mecanismo para reconciliar, manter UNKNOWN_PROVIDER_STATE e pedir decisão segura, não gerar de novo em silêncio.

Polling deve usar backoff exponencial com jitter, limites por provedor e deadline. Uma resposta final do provedor não equivale a arquivo local validado; COMPLETED só é permitido após download, inspeção e persistência dos artefatos.

## 8. Eventos e IPC propostos

Os canais reais existentes seguem prefixo orion: e são autorizados por Preload. Para mídia, avaliar um conjunto restrito como:

| IPC proposto | Direção | Objetivo |
|---|---|---|
| orion:media:project:create | Renderer → Main | Criar projeto |
| orion:media:project:get | Renderer → Main | Ler projeto |
| orion:media:asset:import | Renderer → Main | Iniciar importação por diálogo/caminho selecionado de forma confiável |
| orion:media:asset:list | Renderer → Main | Listar assets |
| orion:media:analysis:start | Renderer → Main | Iniciar análise |
| orion:media:job:estimate | Renderer → Main | Simular custo antes de autorização |
| orion:media:approval:request | Renderer → Main | Solicitar confirmação em fluxo confiável |
| orion:media:job:submit | Renderer → Main | Submeter job usando approvalId válido |
| orion:media:job:get | Renderer → Main | Consultar estado |
| orion:media:job:cancel | Renderer → Main | Solicitar cancelamento |
| orion:media:storyboard:update | Renderer → Main | Atualizar revisão de storyboard |
| orion:media:scene:regenerate | Renderer → Main | Criar revisão nova de cena |
| orion:media:timeline:update | Renderer → Main | Persistir edição |
| orion:media:render:start | Renderer → Main | Criar job de render |
| orion:media:export:select-destination | Renderer → Main | Selecionar destino por diálogo do Main |

Evento de progresso proposto: orion:media:event com payload discriminado (jobUpdated, progress, assetReady, renderProgress, costChanged). Validar schema, tamanho e origem de cada evento. Não expor caminhos absolutos ou detalhes sensíveis no Renderer.

Não adicionar todos os canais de uma vez. Começar apenas com os casos de uso de cada fase aprovada.

## 9. Armazenamento e integridade

Separar binário de metadado:
- binários ficam em diretórios gerenciados de mídia;
- manifests e metadados ficam em JSON versionado;
- histórico de conversas permanece no HistoryStore;
- memória técnica permanece em ProjectMemory;
- jobs de mídia têm seu próprio store;
- artefatos gerados não devem ser anexados dentro de uma transcrição chat.

Padrão lógico recomendado:

    <workspace autorizado>/
      .orion/
        media/
          project.json
          assets/
            <assetId>/<content-hash>.<ext>
          jobs/
            jobs.json
          storyboards/
            <storyboardId>.json
          visual-bible/
            <visualBibleId>.json
          timelines/
            <timelineId>.json
          exports/
            <exportId>/

O local físico definitivo depende da política de workspace e storeRoot já existente. Não assumir que toda pasta de projeto permite escrita; usar permissões concedidas pelo FolderAccessManager e contratos atuais de projeto.

Regras:
- calcular SHA-256 no ingresso e após download;
- evitar sobrescrever assets originais;
- gravar em arquivo temporário dentro do root gerenciado e renomear atomicamente após validação;
- registrar tamanho, MIME detectado, codec, duração e provenance;
- limitar consumo de disco e manter política de retenção;
- nunca confiar só na extensão/MIME declarado pelo usuário;
- não colocar conteúdo binário grande em JsonStore, ProjectMemory ou HistoryStore;
- conectar lifecycle a ProjectTrashService sem criar uma segunda lixeira.

## 10. Segurança

1. **Segredos:** armazenar chave no Main usando mecanismo seguro existente/adequado; nunca no Renderer, chat history, logs ou documentação.
2. **Aprovação:** não reutilizar o padrão booleano consent=true como autorização financeira. Usar autorização one-shot no Main vinculada ao payload e teto.
3. **IPC:** validar trusted sender/frame, schema, project ownership e allowlist de operações.
4. **Imports:** aceitar apenas arquivos escolhidos pelo usuário ou dentro de pasta autorizada; confirmar caminho real, limitar symlinks e rejeitar traversal.
5. **Downloads:** HTTPS, hosts de provedores permitidos, limite de bytes, tempo, redirects e MIME; não permitir URL arbitrária para fetch remoto.
6. **SSRF:** URL de mídia fornecida pelo usuário não pode alcançar localhost, redes privadas, metadata endpoints ou protocolo local; preferir download do lado do Main através de host allowlist.
7. **Conteúdo malicioso:** não abrir/executar arquivo; tratar metadados embutidos e nomes como não confiáveis; validar arquivos com parser/FFprobe em subprocesso restrito.
8. **Processos:** nunca concatenar entrada de prompt/caminho em shell; usar spawn com argumentos separados, executable pinning, timeout, bounded stdout/stderr e cancelamento.
9. **Privacidade:** ocultar path local completo em UI/logs; permitir redaction e descarte de temporários.
10. **Direitos:** exigir declaração de direitos sobre áudio, letra, imagem, voz, rosto e marcas quando relevantes; arquivar comprovantes de licença.

## 11. Provedores e limites operacionais

A MediaProviderRegistry não deve ser uma extensão do catálogo LLM. Um serviço de texto/chat possui protocolo e cobrança distintos de API de áudio/vídeo. Compartilhar apenas infraestrutura realmente transversal, como armazenamento seguro de credenciais, rede restrita, observabilidade e políticas, sem forçar contrato OpenAI-compatível sobre APIs assíncronas e binárias.

Cada modelo deve declarar:
- modalities / input kinds / output kinds;
- duração mínima/máxima;
- proporções, resoluções e FPS;
- suporte a referência de imagem/áudio/vídeo;
- áudio nativo, lip sync ou voice reference;
- status/cancelamento/callback;
- unidade de preço e validade da tabela;
- limite de taxa/concurrency;
- termos de retenção e licenciamento.

Sem capacidade documentada, usar UNKNOWN e desabilitar a função até homologação.

## 12. Observabilidade e recuperação

Todos os jobs devem ter correlationId, requestId do provedor quando existir, timestamps de transição, duração da etapa, quantidade de polling, custo e asset ids. Logs não podem conter API keys, conteúdo sensível integral ou URLs de download assinadas.

Recuperação ao iniciar:
- carregar manifest e jobs não terminais;
- validar consistência de arquivos referenciados;
- reconciliar SUBMITTED/RUNNING/UNKNOWN_PROVIDER_STATE com o provedor quando autorizado;
- não disparar chamadas geradoras automaticamente;
- tratar output remoto expirado como falha recuperável apenas se fornecedor permitir geração/recuperação;
- apresentar ao usuário operações pendentes sem reenvio pago.

## 13. Critérios de aceitação arquitetural

- [ ] Chat e agentes atuais não são substituídos.
- [ ] Estado de mídia pertence aos serviços de mídia, não ao Renderer.
- [ ] Binários e metadados ficam separados.
- [ ] Nenhuma chave chega ao Renderer.
- [ ] A aprovação é one-shot e vinculada ao payload/custo.
- [ ] Jobs assíncronos têm reconciliação e prevenção de cobrança duplicada.
- [ ] Adaptadores não dependem de protocolo LLM.
- [ ] ProjectTrashService existente é reutilizado.
- [ ] AttachmentService não recebe mídia pesada sem política específica.
- [ ] Cada output é validado e tem hash/proveniência.
- [ ] Falhas, cancelamento e timeout têm estados explícitos.
- [ ] Documentos distinguem PROPOSTA de IMPLEMENTADO.

## 14. Fora do escopo desta revisão

Nenhum serviço foi criado ou testado, nenhum pacote instalado, nenhuma API chamada e nenhum custo realizado. Hardware, FFmpeg/FFprobe instalados no Windows, permissões reais de pastas e desempenho local não foram verificados nesta revisão documental.
