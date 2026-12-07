# ADR-007 — Plataforma híbrida ORION IA + Media Core

**Estado:** aceito como direção de produto; implementação incremental.  
**Data:** 2026-12-07  
**Escopo:** evolução do ORION IA para criação musical e audiovisual.

## Contexto

O ORION IA possui aplicação desktop Electron, runtime CommonJS, Composition Root, chat, roteamento de modelos, políticas de acesso, sessões, memória de projeto, gerenciamento de ferramentas e servidor local. A auditoria da branch principal não encontrou implementação ativa de jobs de mídia, armazenamento de assets, adaptadores de geração de música/imagem/vídeo, timeline ou render.

O inventário Freebeat fornecido identifica dez workflows: criação musical, estúdio de imagem, normalização de entradas, performance, dança, lyric video, videoclipe, estúdio de vídeo, efeitos e resultados de tarefas. O ZIP e o conteúdo original das skills não estão presentes na árvore Git atual; os nomes e mapeamentos podem ser catalogados, mas não se deve inventar o conteúdo das skills nem tratar o catálogo como API de provedor.

## Decisão

Construir uma plataforma híbrida, local-first e API-first, preservando o desktop atual e acrescentando um cliente web independente. Os dois clientes reutilizam contratos e serviços de domínio do ORION.

### Perfis de execução

1. **Desktop local:** Electron permanece como aplicação instalada. O Main é a autoridade para credenciais, permissões de arquivo, aprovações, rede externa e subprocessos. O Renderer usa somente IPC allowlisted pelo Preload.
2. **Web local/híbrida:** uma interface web independente comunica-se com backend HTTP autenticado. Não depende de APIs Electron ou de APIs globais privadas da shell.
3. **Web hospedada/SaaS:** é um perfil futuro permitido pela separação de transporte e domínio, mas não é considerado entregue. Exige identidade e autorização multiusuário, isolamento por tenant, TLS, quota, storage de objetos, banco relacional, fila durável e observabilidade antes de exposição pública.

## Topologia lógica

Clientes: Desktop Electron e Web Studio.  
Transportes: Preload allowlist + IPC no desktop; HTTP API autenticada no cliente Web.  
Domínio compartilhado: MediaFacade, MediaProject/Asset, MediaJobService, MediaPipelineOrchestrator, MediaProviderRegistry/Adapters e Approval/Cost Gate.  
Infraestrutura local: JsonStore, filesystem gerenciado e fila local limitada.  
Infraestrutura hospedada futura: banco relacional, object storage e workers/fila distribuída.

## Invariantes

- O núcleo de domínio não importa Electron, DOM, React ou componentes de interface.
- Electron e Web são clientes; nenhum Renderer recebe chaves de provedor.
- Credenciais e chamadas externas permanecem no backend confiável: Main no desktop e API server no perfil web.
- Toda operação faturável exige aprovação one-shot vinculada ao digest do pedido, provedor, modelo e teto de custo.
- CloudProviderService e ModelRouter continuam responsáveis por LLM/chat. Adaptadores de áudio, imagem e vídeo pertencem ao Media Core.
- MediaJobService é dono do ciclo de vida do job. HistoryStore, ProjectMemory e ProjectExecutionManager não o substituem.
- Metadados JSON e binários têm armazenamentos diferentes. Nenhum arquivo grande é serializado em JSON.
- Um job só termina em completed após a validação técnica de pelo menos um asset final com hash.
- Jobs interrompidos durante uma chamada remota não são reenviados às cegas; seu estado exige reconciliação.
- ProjectTrashService permanece proprietário da lixeira da aplicação.
- Workflows Freebeat são receitas/contratos de fluxo, não prova de endpoint, credencial, custo ou licença comercial de um fornecedor.

## Persistência e escalabilidade

O perfil desktop/local começa com JsonStore e diretório de dados gerenciado, coerentes com a base single-user existente. A primeira fila é limitada ao processo local e não promete concorrência distribuída. Interfaces de persistência e fila devem permitir futura substituição por PostgreSQL/object storage e fila durável no perfil hospedado. Redis/BullMQ não será adicionado antes de existir requisito comprovado de concorrência e operação distribuída.

## Segurança

- API web remota exige TLS, autenticação, autorização por projeto/asset/job e limites por usuário/tenant.
- CORS deve usar origens explícitas; não usar * com credenciais.
- Upload exige limite de tamanho, extensão, MIME, inspeção do conteúdo, hash e destino gerenciado.
- URLs de provedores e callbacks pertencem aos adaptadores configurados; o cliente não escolhe endpoint arbitrário.
- Segredos não entram em payload de jobs, logs, histórico, resultados ou respostas destinadas ao Renderer.
- Aprovação de custo deve ser verificada e consumida atomicamente no backend confiável; o orquestrador exige approvalId, consumed=true, approvalDigest e correspondência de provedor/modelo. Um booleano vindo do Renderer não é prova suficiente. A persistência e o consumo durável do grant serão responsabilidade do UserApprovalService, a integrar antes de expor a operação a clientes.

## Alternativas consideradas

| Alternativa | Decisão | Motivo |
|---|---|---|
| Reconstruir o ORION como SaaS web e descartar Electron | Rejeitada | Perde runtime local, permissões e investimento existentes; aumenta risco de migração. |
| Manter apenas Electron/IPC | Rejeitada como destino final | Não entrega o cliente web independente solicitado. |
| Microserviços, Kubernetes e Redis desde o primeiro commit | Rejeitada nesta fase | Acrescenta custo operacional sem demanda multiusuário homologada. |
| Domínio compartilhado com adaptadores IPC e HTTP | **Aceita** | Preserva desktop, habilita web e mantém fronteiras de confiança explícitas. |

## Plano de implementação e gates

| Fase | Entrega | Gate |
|---|---|---|
| 0 | Contratos de projeto/job/asset, stores, registry de adapters, orquestrador e catálogo workflows | Testes de schema, persistência, transições, recuperação e autorização |
| 1 | MediaAssetStore, importação de áudio/imagem e biblioteca | Hash, MIME, tamanho, path e lifecycle verificados; original preservado |
| 2 | API HTTP autenticada, status, eventos e cliente Web | CORS fechado, auth, autorização por recurso e E2E local |
| 3 | Integração IPC/Preload e workspace de mídia desktop | Paridade de casos de uso com API e sem regressão Electron |
| 4 | Análise musical, direção criativa e storyboard | Relatórios versionados com confiança/proveniência e revisão do usuário |
| 5 | Um adaptador real de música; depois imagem/vídeo | Contrato, preço, licença, aprovação, polling, download e outputs validados |
| 6 | Timeline, render local e exportação | FFmpeg/FFprobe homologados, duração/streams/hash conferidos |
| 7 | Perfil SaaS multi-tenant | Identidade, tenant isolation, DB, object storage, fila durável, quotas e auditoria |

## Escopo do primeiro incremento

A Fase 0 começa com contrato de job, armazenamento isolado de jobs, catálogo de adaptadores, orquestração com aprovação explícita e testes usando adaptador fixture. Nenhum provedor real ou chamada paga é habilitado nesta entrega. A integração com Composition Root, API HTTP, interface Web, IPC de mídia, MediaAssetStore e operações de áudio/vídeo permanece em fases posteriores.

## Relação com a arquitetura Media Core existente

A arquitetura de domínio descrita em ARQUITETURA-MEDIA-CORE, ARQUITETURA-GERACAO-MUSICAL e ARQUITETURA-GERACAO-AUDIOVISUAL permanece como base para entidades, provenance, custos, storyboard, revisões e timeline. Esta ADR atualiza a topologia de clientes: o Electron deixa de ser o único perfil permitido, sem alterar as fronteiras de domínio e segurança.
