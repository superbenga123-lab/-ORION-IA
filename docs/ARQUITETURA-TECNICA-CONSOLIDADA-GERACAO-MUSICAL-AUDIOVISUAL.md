# Arquitetura técnica consolidada — geração musical e audiovisual

**Projeto:** ORION IA
**Repositório:** <https://github.com/superbenga123-lab/-ORION-IA>
**Documento:** `docs/ARQUITETURA-TECNICA-CONSOLIDADA-GERACAO-MUSICAL-AUDIOVISUAL.md`
**Versão:** 2.0.0 (substitui o índice 1.0.0, preservando seu conteúdo e seus links)
**Data de emissão:** 2026-12-06
**Base arquitetural observada:** `main @ df9511c` (merge da PR #10)
**Natureza:** especificação arquitetural. **Nenhuma capacidade de mídia descrita aqui está implementada.** Nenhuma linha de código de execução foi alterada por esta entrega.
**Status:** pronta para revisão independente; implementação bloqueada até autorização expressa.

---

## 0. Controle do documento

### 0.1 O que mudou nesta versão

A versão 1.0.0 deste caminho era um **índice** que apontava para sete documentos normativos, criado para eliminar duas especificações concorrentes. Esta versão **mantém** o índice, as doze decisões e as limitações, e acrescenta o conteúdo consolidado exigido pela ordem master: diagnóstico com evidências, quatro camadas, Media Core, arquitetura musical e audiovisual, equipe de agentes, provedores com preços datados, interface, modelos de dados, contratos, fila, custos, segurança, biblioteca, timeline/render, matriz de 78 requisitos, plano de 10 fases, testes, riscos, ADRs, pendências e parecer.

Os sete documentos normativos **não foram substituídos, alterados ou removidos**. Eles continuam sendo a especificação detalhada de cada domínio; este documento é a camada de consolidação e de decisão.

### 0.2 Escopo e limites desta entrega

Autorizado e executado: leitura de código, consulta de documentação oficial, verificação de preços, análise arquitetural, testes não destrutivos e produção deste documento.

Não executado: alteração de código, criação de serviços, instalação de dependências, alteração de configuração, contratação de provedor, criação de conta, consumo de créditos, migração, alteração de banco ou de arquivo de usuário.

### 0.3 Documentos normativos e sua responsabilidade

| Documento | Responsabilidade | Linhas |
| --- | --- | --- |
| `docs/engenharia-reversa/BUZZY-ENGENHARIA-REVERSA-FUNCIONAL.md` | Fluxo público de vídeo musical da Buzzy, recursos anunciados, evidência e lacunas | 146 |
| `docs/engenharia-reversa/MUSICCREATOR-ENGENHARIA-REVERSA-FUNCIONAL.md` | Recursos do site MusicCreator separados da API pública, endpoints, preços e lacunas | 173 |
| `docs/engenharia-reversa/MATRIZ-COMPARATIVA-DE-REFERENCIAS.md` | Matriz Buzzy × MusicCreator × capacidade proposta do ORION | 142 |
| `docs/ARQUITETURA-MEDIA-CORE.md` | Camada central de mídia: componentes, estado, jobs, aprovação, IPC, armazenamento, segurança | 385 |
| `docs/ARQUITETURA-GERACAO-MUSICAL.md` | Geração musical, análise de áudio, contratos e provedores candidatos | 238 |
| `docs/ARQUITETURA-GERACAO-AUDIOVISUAL.md` | Direção, Bíblia Visual, storyboard, cenas, lip sync, timeline, render e vídeo | 445 |
| `docs/PLANO-DE-ADAPTACAO-MIGRACAO-INCREMENTAL.md` | Reuso do legado, fases, gates, testes e autorização | 357 |

### 0.4 Relatórios de origem citados pela ordem

| ID | Documento | Situação |
| --- | --- | --- |
| DOC-1 | ORION IA — Análise de Viabilidade da Nova Estrutura (1.1.0) | Entregue em 2026-12-06 como artifact de conversa; **não versionado** (pendência P-02) |
| DOC-2 | ORION IA — Viabilidade: Motores de Música e Videoclipe com IA | Entregue em 2026-12-06 como artifact de conversa; **não versionado** (pendência P-02) |

O conteúdo substantivo de ambos está absorvido nas seções 2, 7, 8 e 10. Onde DOC-1 e DOC-2 divergiam, a resolução está registrada em 2.6.

### 0.5 Método

1. **Inventário do código real**: boot (`05-APLICACAO/services/nucleo/composition.cjs`), IPC (`01-INTERFACE/main.js`, `preload.js`), UI (`01-INTERFACE/src/renderer/pro-shell.js`), persistência (`05-APLICACAO/services/json-store.cjs`), anexos, lixeira, agentes, ferramentas.
2. **Classificação de estado** em quatro níveis: `CAT` (catalogado), `CFG` (configurado), `EXEC` (executado em teste), `VAL` (validado com resultado real).
3. **Verificação externa** em documentação oficial, com data, URL, modelo e preço (seção 10).
4. **Testes não destrutivos**: suíte existente e `scripts/verify-runtime.mjs †` (resultado em 21.2).
5. **Reconciliação**: contagem A–F × matriz × fases, conferida por script (21.9).

### 0.6 Ambiente desta verificação

| Item | Valor | Consequência |
| --- | --- | --- |
| SO | Linux (VM) | Sem Electron, sem GPU, sem `winget`, sem Windows real |
| Node.js | v24.22.1 | Compatível com `engines: >=24.2` |
| Electron | 45.4.1 (declarado) | App **não executado** |
| App | `orion-ia-desktop` 0.2.9 | — |
| GPU | ausente | Geração local **não testada** |
| Modelos GGUF / `llama-server.exe` | ausentes (esperado fora do Git) | Runtime local não inicializado |
| Superfície IPC | **105** handlers `ipcMain.handle` | Medido nesta árvore |
| Suíte | 7 arquivos / 64 testes | Executada: 64/64 (21.2) |
| `verify-runtime.mjs` † | exit 0, 3 avisos offline esperados | Estrutura e referências consistentes |

### 0.7 Convenções

- Caminhos relativos à raiz do repositório.
- **†** marca arquivos do pacote 1.1.0 presentes no índice da árvore de trabalho desta sessão, mas **ainda não commitados** (loja de componentes, integridade de modelos, smoke). Em `main`, esses caminhos não existem; a Fase 0 exige consolidá-los antes de qualquer fase de mídia.
- **Configurado ≠ conectado ≠ executado ≠ validado.**
- Valores em USD, preço de lista, sem impostos, cotados em 2026-12-06.
- "Não confirmado" = não comprovado em fonte oficial na data; não serve de base comercial.

### 0.8 Nomes canônicos e aliases

A documentação normativa do repositório já fixou nomes. Este documento os adota como canônicos e mantém os apelidos apenas para leitura cruzada.

| Nome canônico (usar) | Alias aceitável | Responsabilidade |
| --- | --- | --- |
| `MediaProject` / `MediaProjectService` | Media Projects | Unidade de produção audiovisual |
| `MediaAssetStore` | MediaStore | Assets por hash + metadados |
| `MediaJobService` | JobQueue, fila de mídia | Ciclo de vida de jobs |
| `MediaProviderRegistry` | ProviderRegistry | Catálogo de provedores/modelos |
| `MediaProviderAdapter` | ProviderAdapter | Contrato de fornecedor |
| `CostLedger` | CostLedgerService | Registro financeiro |
| `UserApprovalService` | BudgetPolicyService | Autorização one-shot por custo/payload |
| `AudioAnalysisService` | — | BPM, beats, tonalidade, estrutura, energia |
| `CreativeDirectionService` | — | Briefing e direção criativa |
| `VisualBible` | — | Identidade visual, personagens, cenários |
| `StoryboardService` | — | Storyboard e cenas |
| `SyncPlanner` | — | Alinhamento música ↔ cena ↔ letra |
| `TimelineService` | — | Montagem multipista |
| `RenderService` | — | Render via FFmpeg |
| `MediaQaService` | — | Verificação técnica e de consistência |
| `MediaFacade` | MediaCore, MediaIpcBridge | Fachada IPC/eventos do domínio |

---

## 1. Resumo executivo

### 1.1 O que existe hoje (comprovado no código)

O ORION IA é um aplicativo Electron/CommonJS com `contextIsolation` e `sandbox` ativos, composition root central (`composition.cjs`, ~40 serviços), chat em streaming com cancelamento, múltiplos provedores de LLM em nuvem com chaves em `safeStorage`, runtime local `llama.cpp` supervisionado, um agente embutido (`ORION Geral`), orquestração multiagente genérica, memória de projeto, histórico de sessões, anexos de documentos/imagens, política de acesso a pastas, lixeira com verificação de hash e a Loja Inteligente do pacote 1.1.0. A persistência é JSON atômico com backup e SHA-256. A superfície IPC tem 105 handlers concentrados em `main.js`.

### 1.2 O que não existe (comprovado)

Nenhum subsistema de mídia: sem serviço de áudio/vídeo, sem fila de jobs, sem modelo de assets, sem player, sem storyboard, sem timeline, sem render, sem adaptador de provedor de mídia, sem controle de custo por operação. O `AttachmentService` aceita `.pdf/.docx/.xlsx/.png/.jpg/.jpeg/.webp` e **não aceita áudio nem vídeo**. O `ffmpeg` está catalogado no registro de ferramentas com caminho fixo `D:\ORION IA\...` e **sem ação segura declarada**.

### 1.3 Decisão central

> **Um subsistema de mídia independente (Media Core), orientado a jobs e assets, com adaptadores de provedor plugáveis, fila persistente, aprovação financeira one-shot e versionamento de cena — integrado ao ORION por IPC tipado e por eventos, sem tocar no núcleo de chat e sem expor credenciais ao renderer.**

Cinco invariantes derivam dela e não são negociáveis:

1. Toda operação paga é um `MediaJob` persistido, executado no processo Main, com estado, tentativas, custo e artefatos.
2. Todo fornecedor entra por `MediaProviderAdapter`; trocar de fornecedor não muda a arquitetura.
3. Nenhum `submit` ocorre sem `UserApproval` compatível com payload e custo estimado.
4. Cena aprovada é imutável; regenerar cria `SceneRevision` nova.
5. Render e análise montam argumentos por allowlist declarativa; não existe shell livre.

### 1.4 Números da consolidação

| Classe | Itens | Papel |
| --- | --- | --- |
| A — existente e funcional | 14 | Reutilizar como está |
| B — existente a expandir | 12 | Reutilizar com extensão contratual |
| C — integrações necessárias | 14 | Conectar fornecedores/ferramentas |
| D — serviços a desenvolver | 26 | Código novo |
| E — refatoração pontual | 7 | Ajuste localizado |
| F — não implementar | 5 | Descartado com justificativa |
| **Total** | **78** | Base da matriz da seção 19 |

**Metodologia do percentual (explícita).** Dos 78 itens, 33 (A+B+E) reutilizam código existente = **42,3%**; 40 (C+D) exigem código/integração novos = **51,3%**; 5 (F) descartados = **6,4%**. Sobre os 73 implementáveis (78−5), a reutilização é **45,2%**. Este número **não é** o "≈72%" do DOC-1, que media outro universo (aderência da estrutura 1.1.0 ao código então existente). Ver 2.6.

### 1.5 Custo de referência de um videoclipe de 3 minutos

Premissa: 12 cenas × 10 s = 120 s de vídeo, 12 keyframes, 3 min de música, 30% de reroll, 60 s de lip sync. Preços de lista de 2026-12-06 (seção 10).

| Cenário | Música | Storyboard | Vídeo | Rerolls | Lip sync | Total |
| --- | --- | --- | --- | --- | --- | --- |
| Econômico | US$ 0,08 (Lyria 3.5) | US$ 0,48 (Imagen 4) | US$ 6,00 (Gen-4 Turbo) | US$ 1,94 | US$ 2,40 (lipsync-2) | **≈ US$ 10,90** |
| Típico | US$ 0,10 (MusicCreator) | US$ 1,61 (Gemini 3 Pro Image) | US$ 14,40 (Gen-4.5) | US$ 4,83 | US$ 2,40 | **≈ US$ 23,34** |
| Premium | US$ 0,75 (Eleven Music, 5 min) | US$ 1,61 | US$ 48,00 (Veo 3.1 com áudio) | US$ 15,11 | US$ 6,40 (sync-3) | **≈ US$ 71,87** |

O intervalo de **US$ 12–38** do DOC-2 está contido nesta faixa; a diferença vem de premissas de reroll e de modelo de vídeo (10.5). **Nenhuma geração real foi executada**: são estimativas de tabela, não consumo medido.

### 1.6 Parecer

**O projeto está apto a se tornar um gerador de música e vídeo — como evolução, não como reescrita.** A aptidão não vem de já possuir mídia (não possui), mas de três ativos reais: (i) um composition root com contratos claros onde um subsistema novo se encaixa sem tocar no chat; (ii) persistência atômica com hash, exatamente o que assets e jobs exigem; (iii) uma shell Electron com preload fechado, que já impede o renderer de ver credenciais — o pré-requisito de segurança mais difícil de obter depois.

As três condições não negociáveis: fila persistente com recuperação; orçamento e autorização antes de qualquer `submit`; consistência visual versionada por cena. Sem elas, o produto vira um console de prompts caro e imprevisível.
---

## 2. Consolidação das auditorias

### 2.1 A — Infraestrutura existente e funcional (14)

| ID | Componente | Evidência | Estado | Observação |
| --- | --- | --- | --- | --- |
| A-01 | Composition root com injeção | `05-APLICACAO/services/nucleo/composition.cjs` (530 linhas; `REQUIRED_PATHS`, `REQUIRED_ADAPTERS`) | VAL (estrutural) | Ponto único de instanciação |
| A-02 | JSON atômico com backup e hash | `05-APLICACAO/services/json-store.cjs` | VAL | `.tmp` + `renameSync`, SHA-256, bloqueio de symlink/junction, 16 MB, 5 backups |
| A-03 | Histórico e sessões | `05-APLICACAO/services/history-store.cjs`; IPC `orion:history:*`, `orion:session:*` | VAL | Exportar/importar, arquivar, ramificar |
| A-04 | Memória de projeto | `05-APLICACAO/services/project-memory.cjs` | VAL | Por projeto, limite 2 MB |
| A-05 | Registro de agentes + agente embutido | `05-APLICACAO/services/agent-registry.cjs`; `07-CONFIGURACOES/agentes.json` | VAL | **Um** agente embutido (`geral`) |
| A-06 | Chat streaming e cancelamento | `05-APLICACAO/services/chat-service.cjs`; `orion:chat-stream`, `orion:chat-cancel` | VAL | Base do chat de produção |
| A-07 | Provedores de nuvem com credencial protegida | `05-APLICACAO/services/cloud-provider-service.cjs`; `orion:cloud:*`, `orion:provider:*` | VAL | Chaves em `safeStorage`, nunca no renderer |
| A-08 | Runtime local supervisionado | `local-runtime-controller.cjs`, `06-SERVIDOR-LOCAL/process-supervisor.cjs` | VAL | Modelos ausentes nesta VM |
| A-09 | Tool Manager / Broker com allowlist | `01-INTERFACE/src/main/services/tool-manager/index.cjs` (SAFE_ACTIONS), `tool-broker.cjs` | VAL (allowlist) | Hash de executável, auditoria; sem IPC/UI própria |
| A-10 | Anexos com validação | `05-APLICACAO/services/attachment-service.cjs` | VAL | Sem áudio/vídeo |
| A-11 | Lixeira com hash | `05-APLICACAO/services/project-trash-service.cjs` | VAL | Mover/restaurar/excluir/esvaziar; sem retenção |
| A-12 | Loja + detectores † | `config/store/catalog.json` (47 componentes/20 categorias), `src/main/services/store/*.cjs`, `orion:store:*` | EXEC (Linux) | 6 componentes detectados na VM; 0 erros de catálogo |
| A-13 | Integridade de modelos † | `src/main/services/model-integrity.cjs`, `config/models/manifest.json` | EXEC (parcial) | Exige binário e GGUFs reais |
| A-14 | Shell com `contextBridge` | `src/renderer/pro-shell.js` (6.737 linhas), `preload.js` (82 linhas) | VAL (estrutural) | **Nunca renderizada** nesta análise (sem Electron) |

### 2.2 B — Existente que precisa de expansão (12)

| ID | Componente | Limite comprovado | Expansão | Impacto se não expandir |
| --- | --- | --- | --- | --- |
| B-01 | `AttachmentService` | Whitelist sem áudio/vídeo | Adicionar `mp3/wav/flac/ogg/m4a` e `mp4/mov/webm`, `ffprobe`, streaming por partes | Não se importa a matéria-prima |
| B-02 | `JsonStore` | 16 MB/arquivo, leitura síncrona | Índices pequenos em JSON; binário no Media Store com sidecar | Biblioteca cresce até falhar |
| B-03 | `ProjectMemory` | Memória textual | Memória de produção estruturada (briefing, decisões, continuidade) | Agentes perdem contexto entre fases |
| B-04 | Coordenação multiagente | Papéis genéricos, sem handoff tipado | Papéis de produção com entradas/saídas e limite de delegação | "Equipe" vira prompt único |
| B-05 | Tool Manager / `registry.json` | 12 ferramentas, caminho `D:\`; `ffmpeg` sem ação | Ações declarativas (probe, transcode, loudnorm, concat) | Render impossível sem shell livre |
| B-06 | `CloudProviderService` | Credencial de LLM | Credenciais por fornecedor de mídia, com escopo e teste | Chaves de mídia no domínio de chat |
| B-07 | `pro-shell.js` | Monolito, nenhuma view de mídia | Views em módulos + player/waveform/timeline | Regressão global a cada tela nova |
| B-08 | `main.js` | 2.767 linhas, 105 handlers | Registro por domínio + `media-ipc` isolado | Acoplamento e conflito de merge |
| B-09 | Lixeira | Sem retenção; só projeto | Escopo de mídia + retenção configurável | Crescimento sem limite |
| B-10 | Registro de ferramentas | `allowExecutablesOutsideD: false` | Resolver ferramentas empacotadas por política | Pipeline depende de caminho fixo |
| B-11 | Histórico | Sessões de chat | Correlação sessão ↔ projeto ↔ jobs | Perde-se a trilha de autoria e custo |
| B-12 | Preferências | Sem schema de orçamento/mídia | `media-settings.schema.json` versionado | Sem limite diário nem bloqueio |

### 2.3 C — Integrações necessárias (14)

Verificadas em fonte oficial em 2026-12-06 (detalhes em 10).

| ID | Integração | Tipo | API oficial | Papel |
| --- | --- | --- | --- | --- |
| C-01 | MusicCreator AI | Música (generate/extend/cover/replace) | Sim — `musiccreator.ai/openapi/v1`, Bearer, assíncrona | Provedor musical de entrada |
| C-02 | ElevenLabs Music | Música texto→canção | Sim — `POST /v1/music` | Qualidade; uso comercial por plano |
| C-03 | Google Lyria 3.5 | Música texto/imagem→canção | Sim — Gemini API `lyria-3.5` | Menor custo por faixa |
| C-04 | Stable Audio 3.0 | Texto→áudio, áudio→áudio, inpaint | Sim — `v2beta/audio/stable-audio/*` | Transformação e extensão |
| C-05 | Runway Dev | Vídeo multi-modelo | Sim — API por créditos | Motor principal de cenas |
| C-06 | Kling 4.0 | Vídeo até 30 s, referências | Sim — API Kling; também via Runway Dev | Alternativa de custo/qualidade |
| C-07 | Google Veo 3.1 | Vídeo com áudio nativo | Sim — via Runway Dev (40 cr/s com áudio) | Cenas com áudio |
| C-08 | Gemini 3 Pro Image / Imagen 4 | Imagem | Sim — Gemini API / Vertex AI | Keyframes, personagens, cenários |
| C-09 | OpenAI Images gpt-image-2.x | Imagem | Sim — `POST /images/generations` | Alternativa/edição |
| C-10 | sync.so | Lip sync | Sim — `api.sync.so/v2` | Sincronização labial |
| C-11 | FFmpeg / FFprobe | Processamento local | Ferramenta local | Probe, transcode, concat, loudnorm |
| C-12 | Whisper | Transcrição/alinhamento | Ferramenta local (MIT) | Legendas e timing |
| C-13 | Basic Pitch | Áudio→MIDI | Ferramenta local (Apache-2.0) | MIDI/melodia |
| C-14 | Sidecar Python (librosa) | Análise de áudio | Ferramenta local (ISC) | BPM, beats, tonalidade, energia |

### 2.4 D — Serviços a desenvolver (26)

| ID | Serviço | Responsabilidade | Depende de |
| --- | --- | --- | --- |
| D-01 | `MediaCore` bootstrap | Instanciar e conectar o domínio no composition root | A-01 |
| D-02 | `MediaAssetStore` | Assets por hash, sidecar, dedupe, provenance | A-02 |
| D-03 | `MediaJobService` | Persistir, agendar, executar, retomar, cancelar | D-02 |
| D-04 | `MediaProviderRegistry` | Provedores, modelos, capacidades, preços, limites | D-05 |
| D-05 | `MediaProviderAdapter` + HTTP seguro | Normalizar chamada, erro e resultado | C-* |
| D-06 | `AudioAnalysisService` | BPM, beats, tonalidade, energia, estrutura | C-11, C-14 |
| D-07 | `LyricsService` | Transcrever, alinhar, versionar letra | C-12 |
| D-08 | `MusicGenerationService` | Briefing → provedor → análise → aprovação | D-03, D-04, D-06 |
| D-09 | `MidiService` | Áudio→MIDI e edição simbólica | C-13 |
| D-10 | `StemSeparationService` | Vocais/instrumentos (opcional) | Demucs (licença a confirmar) |
| D-11 | `MasteringService` | Loudness e master | C-11 |
| D-12 | `ImageGenerationService` | Keyframes, personagens, cenários | D-04 |
| D-13 | `StoryboardService` | Montar, versionar, aprovar storyboard | D-12, D-17 |
| D-14 | `ScenePlannerService` | Storyboard → cenas com prompt estruturado | D-13, D-06 |
| D-15 | `VideoGenerationService` | Submeter, acompanhar, baixar, validar cenas | D-03, D-04 |
| D-16 | `ConsistencyService` | Referências fixas; impedir deriva visual | D-12, D-15 |
| D-17 | `LipsyncService` | Sincronizar fala/canto | C-10 |
| D-18 | `TimelineService` | Modelo e edição da montagem | D-02 |
| D-19 | `RenderService` | Render via FFmpeg com argumentos validados | C-11 |
| D-20 | `ExportService` | MP4/MP3/WAV com presets e verificação | D-19 |
| D-21 | `CostLedger` | Estimado vs. real por job/projeto/dia | D-03 |
| D-22 | `UserApprovalService` | Limites e autorização one-shot | D-21 |
| D-23 | `MediaProjectService` | Ciclo de vida do projeto | D-02, D-18 |
| D-24 | `MediaQaService` | Duração, silêncio, preto, loudness, artefatos | C-11, C-12 |
| D-25 | `MediaEventBus` | Progresso/estado para UI e agentes | A-06 |
| D-26 | `MediaFacade` (IPC) | Contratos IPC tipados e validados | B-08, A-14 |

### 2.5 E — Refatoração pontual (7) e F — não implementar (5)

| ID | Alvo | Mudança mínima | Motivo |
| --- | --- | --- | --- |
| E-01 | `main.js` | Registrar handlers por domínio; `media-ipc` separado | Evitar arquivo de 5 mil linhas |
| E-02 | `pro-shell.js` | Views de mídia em `src/renderer/media/*.js` | Isolar regressão |
| E-03 | `attachment-service.cjs` | Generalizar tipos sem quebrar contrato | Ingestão de áudio/vídeo |
| E-04 | `agent-registry.cjs` | `role`, `capabilities`, `allowedTools` retrocompatíveis | Equipe de produção sem quebrar agentes do usuário |
| E-05 | `model-router.cjs` | Remover `D:\` fixo; injetar config | Portabilidade; módulo hoje não instanciado |
| E-06 | `registry.json` | Ações de `ffmpeg`/`ffprobe` | Render sem shell |
| E-07 | `project-trash-service.cjs` | Escopo de mídia + retenção | Quarentena previsível |

| ID | Descartado | Justificativa | Alternativa |
| --- | --- | --- | --- |
| F-01 | Banco relacional na Fase 0 | Volume de dezenas a milhares de assets por projeto; JSON atômico particionado atende; migrar agora cria segundo dono de estado, driver nativo e migrações | Índices JSON; reavaliar só se >10 mil jobs ativos ou consulta analítica concorrente (ADR-07) |
| F-02 | Wrappers não oficiais de Suno/Udio | Sem API pública; engenharia reversa viola termos e quebra sem aviso | Apenas fornecedores com API oficial |
| F-03 | Download de áudio de serviço sem API | ToS e risco jurídico | Idem F-02; exibir "não integrado" |
| F-04 | Essentia no núcleo distribuído | AGPLv3 contaminaria a distribuição | `librosa` (ISC) no sidecar; Essentia só como plugin do usuário |
| F-05 | Modelo próprio / render farm | Custo desproporcional antes de validar o fluxo | API primeiro; ACE-Step local opcional na Fase 3 |

### 2.6 Divergências e sua resolução

| # | Divergência | Fontes | Resolução |
| --- | --- | --- | --- |
| 1 | Percentual de aproveitamento | DOC-1 "≈72%" | Métricas diferentes. Aqui: 33/78 = 42,3% (metodologia em 1.4). O 72% **não** é usado como número deste documento |
| 2 | Contagem de IPC | DOC-1 "92" | Recontagem direta: **105** `ipcMain.handle` em `main.js` |
| 3 | Fila de jobs | DOC-1 "não existe"; DOC-2 propõe | Consistente: não existe; é D-03, pré-requisito de tudo que é pago |
| 4 | Custo por clipe | DOC-2 "US$ 12–38" | Subconjunto da faixa de 1.5, com premissas explícitas |
| 5 | Datas de preços | DOC-2 "06/12/2026" | Revalidados em 2026-12-06 nas páginas oficiais; nenhuma data futura usada (10.6) |
| 6 | "Agentes especializados" | DOC-1 (loja de agentes) | Hoje há **1** agente embutido; especialistas são implementação nova (seção 9) |
| 7 | Ferramenta catalogada vs. instalada | DOC-1 catálogo; DOC-2 pressupõe ffmpeg | `ffmpeg` catalogado e sem ação; Fase 1 inclui detector + ação declarativa |
| 8 | Número de fases | Ordem master propõe 8 (0–8); repo tem 9 (0–9) | Adotado 0–9 do repositório: importação/biblioteca separada da fundação e integração com chat ao final. Justificativa em 20.1 |
| 9 | Buzzy como referência | DOC-2 | Referência **funcional** pública; nenhuma API interna presumida |

### 2.7 Fronteiras confirmadas

| Confusão frequente | Realidade comprovada |
| --- | --- |
| "Existe serviço, logo funciona" | Serviços são instanciados no composition root; funcionamento só se comprova por teste com resultado |
| "Agentes configuráveis = especialistas prontos" | `agent-registry.cjs` entrega um agente embutido; os demais são instruções salvas |
| "Ferramenta catalogada = instalada" | 47 no catálogo; 6 detectados nesta VM; `ffmpeg` sem ação |
| "Integração de provedor = geração" | Existe integração de chat; nenhum adaptador de mídia |
| "Storyboard = vídeo" | Não há storyboard, cena, timeline ou render |
| "Processar arquivo = editar audiovisual" | Anexos extraem texto/planilha/PDF; não decodificam áudio/vídeo |
---

## 3. Diagnóstico atual

### 3.1 Mapa de execução

```mermaid
flowchart TD
  subgraph UI["01-INTERFACE (Electron)"]
    R["pro-shell.js · 6.737 linhas"]
    P["preload.js · contextBridge"]
    M["main.js · 2.767 linhas · 105 handlers"]
  end
  subgraph CORE["05-APLICACAO (CommonJS)"]
    CR["nucleo/composition.cjs · ~40 serviços"]
    CH["chat-service"]
    AG["agent-registry + coordenação"]
    MEM["project-memory / history"]
    TOOLS["tool-broker / tool-manager"]
    ATT["attachment-service"]
    TRASH["project-trash-service"]
    JSON["json-store atômico"]
  end
  subgraph LOCAL["03-MOTOR-IA / 06-SERVIDOR-LOCAL"]
    SUP["process-supervisor"]
    LLAMA["llama.cpp (ausente nesta VM)"]
    MCP["mcp-filesystem"]
  end
  subgraph CLOUD["Nuvem"]
    LLM["LLM / chat"]
  end
  subgraph STORE["Loja 1.1.0 †"]
    CAT["catalog-service / detectores"]
    INT["model-integrity"]
  end
  R -->|IPC| M --> P
  M --> CR
  CR --> CH & AG & MEM & TOOLS & ATT & TRASH & JSON
  CH --> LLM
  CH --> SUP --> LLAMA
  M --> STORE --> JSON
```

Leitura: o desenho é limpo e centralizado. É por isso que o Media Core entra **ao lado** do chat, não dentro dele.

### 3.2 Lacunas por domínio

| Domínio | Existe | Falta | Consequência |
| --- | --- | --- | --- |
| Arquivos de mídia | Anexos de documento/imagem | MP3/WAV/MP4, probe, hash, thumbnail | Não se começa um projeto com uma música |
| Metadados musicais | Nada | BPM, beats, tonalidade, estrutura, energia, letra alinhada | Sem base para cortar cenas |
| Geração | Nada | Adaptadores, fila, orçamento, download, validação | Nenhuma música/cena produzível |
| Projeto audiovisual | Pastas de trabalho | Projeto, personagens, cenários, storyboard, cenas | Sem unidade de produção |
| Montagem | Nada | Timeline, clipes, transições, legendas | Sem como montar o clipe |
| Render | Nada | Serviço FFmpeg, presets, QA | Sem entrega final |
| Custos | Nada | Ledger, orçamento, alertas, bloqueio | Gasto descontrolado |
| UI | Chat/config/loja | Player, waveform, storyboard, timeline, painel de jobs | Produção invisível |
| Agentes | 1 genérico | 13 papéis com contrato | Sem direção criativa estruturada |

### 3.3 Riscos já visíveis

1. **Monolito de UI** (`pro-shell.js`): mitigação E-02 antes de qualquer tela de mídia.
2. **Caminhos `D:\`** em `registry.json` e `model-router.cjs`: mitigação E-05/E-06 e resolução injetada.
3. **Ausência de fila**: chamada longa dentro de handler trava a UI e perde trabalho ao fechar. D-03 antes de tudo que é pago.
4. **Ausência de orçamento**: loop de "gerar de novo" consome dezenas de dólares sem registro. D-21/D-22 antes de D-08/D-15.
5. **Dependência de GPU**: a arquitetura trata motor local como opcional, nunca como caminho obrigatório.

### 3.4 O que a suíte atual comprova

Cobre segurança de ciclo de vida de provedores, consentimento local-first, integridade de modelos, busca de histórico, alerta de modelo, análise e fundação da loja. **Não** cobre mídia (inexistente), UI renderizada (sem Electron) nem geração real (sem créditos). Resultado desta execução em 21.2.

---

## 4. Arquitetura geral

### 4.1 As quatro camadas

| Camada | Responsabilidade | Não faz | Dono do estado |
| --- | --- | --- | --- |
| **1. Inteligência e Orquestração** | Interpretar pedido, planejar, decidir, pedir aprovação, delegar | Não gera áudio/vídeo; não executa FFmpeg; não fala com fornecedor diretamente | Conversa, plano, decisões |
| **2. Motores de Geração** | Produzir elementos: música, vocal, MIDI, imagem, vídeo, lip sync, análise, separação, processamento | Não decide estética; não escolhe orçamento | Artefatos brutos + resultado normalizado |
| **3. Produção Audiovisual** | Transformar elementos em produção: direção, roteiro, personagens, cenários, storyboard, cenas, sincronização, timeline, render | Não faz chamada de rede a provedor; não guarda credencial | MediaProject, VisualBible, Storyboard, Timeline |
| **4. Gerenciamento** | Projetos, biblioteca, fila, lojas, provedores, credenciais, custos, histórico, backup, lixeira, configurações | Não produz conteúdo criativo | Assets, jobs, ledger, configurações |

### 4.2 Diagrama das quatro camadas

```mermaid
flowchart TB
  subgraph L1["CAMADA 1 — Inteligência e Orquestração"]
    U["Chat central"] --> ORQ["Orquestrador de produção"]
    ORQ --> PLAN["Planejamento de tarefas"]
    ORQ --> AGENTS["Agentes especializados"]
    ORQ --> APPROVE["Aprovação humana"]
    ORQ --> TOOLS["Controle de ferramentas"]
    AGENTS <--> MEM["Memória de projeto / histórico"]
  end
  subgraph L2["CAMADA 2 — Motores de Geração"]
    MUS["Música / vocal / MIDI"]
    IMG["Imagem"]
    VID["Vídeo"]
    LIP["Lip sync"]
    ANA["Análise / separação / processamento"]
  end
  subgraph L3["CAMADA 3 — Produção Audiovisual"]
    DIR["Direção criativa / roteiro"]
    VIS["Personagens / cenários / VisualBible"]
    SB["Storyboard / cenas"]
    SYNC["Sincronização / timeline / edição"]
    RENDER["Render / exportação"]
  end
  subgraph L4["CAMADA 4 — Gerenciamento"]
    PROJ["Projetos"]
    LIB["Biblioteca / MediaAssetStore"]
    JOB["MediaJobService"]
    PROV["Provedores / credenciais"]
    COST["CostLedger / orçamento"]
    LOJA["Lojas de modelo/agente/ferramenta"]
    TRASH["Lixeira / backup"]
  end
  ORQ -->|"intenção + briefing"| DIR
  AGENTS -->|"prompt estruturado"| SB
  PLAN -->|"cria job"| JOB
  DIR --> VIS --> SB
  SB -->|"scene spec"| JOB
  JOB -->|"dispatch"| MUS & IMG & VID & LIP & ANA
  MUS & IMG & VID & LIP -->|"asset + custo"| LIB
  ANA --> SYNC
  LIB --> SYNC --> RENDER
  JOB --> COST
  PROV --> JOB
  RENDER -->|"entrega"| ORQ
  L4 -->|"estado e limites"| ORQ
```

### 4.3 Regras de fronteira (obrigatórias)

1. **Camada 1 nunca chama fornecedor.** Ela pede ao orquestrador, que cria job. Isso mantém credencial e rede fora do caminho do LLM e permite auditoria.
2. **Camada 2 nunca decide estética.** Recebe prompt/parâmetros normalizados e devolve asset + metadados + custo real.
3. **Camada 3 nunca executa rede.** Só compõe especificações e usa serviços da camada 2/4.
4. **Camada 4 é o único dono de assets, jobs, ledger e credenciais.** Nenhum outro módulo escreve nesses diretórios.
5. **A UI não é camada.** É cliente da fachada IPC; não contém regra de negócio.

### 4.4 Fluxo fim a fim (visão única)

```mermaid
sequenceDiagram
  participant U as Usuário
  participant UI as Renderer (pro-shell)
  participant F as MediaFacade (IPC)
  participant O as Orquestrador
  participant J as MediaJobService
  participant P as ProviderAdapter
  participant S as MediaAssetStore
  participant L as CostLedger
  U->>UI: "quero um clipe dessa música"
  UI->>F: media:project:create
  F-->>UI: projeto + biblioteca vazia
  UI->>F: media:audio:import (mp3)
  F->>S: hash + probe + sidecar
  F->>J: job audio.analyze
  J->>J: executa análise (local, sem custo)
  J-->>UI: evento media:job:progress
  UI->>F: media:brief:submit
  F->>O: planeja direção, storyboard, cenas
  O-->>UI: storyboard proposto + custo estimado
  UI->>F: media:approval:grant (custo, payload)
  F->>J: cria jobs de imagem e cena
  J->>P: submit / poll / normalize
  P-->>J: asset + custo real
  J->>L: registra estimado vs real
  J->>S: persiste asset versionado
  UI->>F: media:timeline:commit
  F->>J: job render
  J-->>UI: arquivo final + QA
```

### 4.5 Por que não um "serviço único de geração"

Um serviço monolítico de geração concentraria credenciais, rede, custo e falha em um único ponto, sem retomada, sem auditoria e sem troca de fornecedor. A separação em adaptadores + fila permite: trocar provedor sem tocar no domínio; retomar após queda; cobrar por projeto; testar com fornecedor simulado; e desligar um fornecedor sem afetar os demais.
---

## 5. Diagrama de componentes

### 5.1 Componentes do Media Core

```mermaid
flowchart LR
  subgraph MAIN["Processo Main (Electron)"]
    FAC["MediaFacade<br/>IPC + eventos"]
    PROJ["MediaProjectService"]
    ASSET["MediaAssetStore"]
    JOB["MediaJobService"]
    REG["MediaProviderRegistry"]
    COST["CostLedger"]
    APP["UserApprovalService"]
    QA["MediaQaService"]
    BUS["MediaEventBus"]
  end
  subgraph PROD["Domínio de produção"]
    ANA["AudioAnalysisService"]
    MUS["MusicGenerationService"]
    LYR["LyricsService"]
    MID["MidiService"]
    MAS["MasteringService"]
    IMG["ImageGenerationService"]
    BIBLE["VisualBibleService"]
    SB["StoryboardService"]
    SCN["ScenePlannerService"]
    CON["ConsistencyService"]
    VID["VideoGenerationService"]
    LIP["LipsyncService"]
    SYN["SyncPlanner"]
    TL["TimelineService"]
    REN["RenderService"]
    EXP["ExportService"]
  end
  subgraph EXT["Externo ao processo"]
    ADP["MediaProviderAdapters<br/>(música, imagem, vídeo, lip sync)"]
    HTTP["HTTP client seguro"]
    FF["FFmpeg / FFprobe"]
    PY["Sidecar Python (librosa)"]
  end
  FAC --> PROJ & ASSET & JOB & COST & APP & QA
  PROJ --> ASSET
  JOB --> REG & ASSET & COST & BUS
  JOB --> MUS & IMG & VID & LIP & ANA & REN
  MUS --> ADP
  IMG --> ADP
  VID --> ADP
  LIP --> ADP
  ADP --> HTTP
  ANA --> FF & PY
  MUS --> ANA & LYR & MAS
  BIBLE --> IMG
  SB --> BIBLE & IMG
  SCN --> SB & ANA
  CON --> BIBLE & IMG
  VID --> CON & QA
  SYN --> ANA & SB
  TL --> SYN & ASSET
  REN --> TL & FF
  EXP --> REN & QA
  BUS --> FAC
```

### 5.2 Estrutura de módulos proposta

```text
05-APLICACAO/
  services/
    media/
      index.cjs                  # MediaCore: cria e conecta o domínio
      media-facade.cjs           # IPC tipado + eventos (D-26)
      media-project-service.cjs  # D-23
      media-asset-store.cjs      # D-02
      media-job-service.cjs      # D-03
      media-event-bus.cjs        # D-25
      media-qa-service.cjs       # D-24
      cost-ledger.cjs            # D-21
      user-approval-service.cjs  # D-22
      providers/
        registry.cjs             # D-04
        adapter-base.cjs         # D-05
        http-client.cjs          # D-05 (timeout, retry, SSRF)
        musiccreator.cjs
        elevenlabs-music.cjs
        lyria.cjs
        stable-audio.cjs
        runway.cjs
        kling.cjs
        gemini-image.cjs
        openai-image.cjs
        syncso.cjs
      audio/
        analysis-service.cjs     # D-06
        lyrics-service.cjs       # D-07
        midi-service.cjs         # D-09
        stem-service.cjs         # D-10
        mastering-service.cjs    # D-11
      music/
        music-generation-service.cjs # D-08
      visual/
        image-generation-service.cjs # D-12
        visual-bible-service.cjs
        consistency-service.cjs  # D-16
      video/
        storyboard-service.cjs   # D-13
        scene-planner-service.cjs# D-14
        video-generation-service.cjs # D-15
        lipsync-service.cjs      # D-17
      edit/
        sync-planner.cjs
        timeline-service.cjs     # D-18
        render-service.cjs       # D-19
        export-service.cjs       # D-20
      schemas/                   # JSON Schemas versionados
      tools/                     # ações declarativas ffmpeg/ffprobe
01-INTERFACE/
  src/main/services/media-ipc.cjs        # registro dos canais orion:media:*
  src/renderer/media/                     # views (E-02)
    media-workspace.js
    audio-player.js
    waveform.js
    storyboard-view.js
    timeline-view.js
    jobs-panel.js
  config/media/
    providers.json                        # capacidades/preços (sem segredo)
    media-settings.schema.json
```

### 5.3 Ownership de estado

| Estado | Dono único | Nunca escrito por |
| --- | --- | --- |
| Conversa, plano, mensagens | `history-store` / `project-memory` | Media Core |
| Projeto de mídia e briefing | `MediaProjectService` | Agentes, renderer |
| Assets e metadados | `MediaAssetStore` | Provedores, renderer |
| Jobs e tentativas | `MediaJobService` | UI, adaptadores |
| Custo e orçamento | `CostLedger` / `UserApprovalService` | Adaptadores |
| Credenciais de mídia | `safeStorage` via Main | Renderer, logs, JSON de projeto |
| Timeline | `TimelineService` | Render |
| Render final | `RenderService` / `ExportService` | Timeline |

Compatibilidade: `MediaProjectService` não reutiliza `UiProjectStore`; são conceitos diferentes (projeto de trabalho × projeto audiovisual). O vínculo é por `workspaceId` opcional.

---

## 6. Media Core

### 6.1 Responsabilidades

| Serviço | Faz | Não faz |
| --- | --- | --- |
| `MediaProjectService` | Cria, abre, arquiva e versiona projetos; valida escopo | Não gera conteúdo |
| `MediaAssetStore` | Importa, copia, calcula SHA-256, gera sidecar, deduplica, resolve caminho, versiona | Não interpreta áudio |
| `MediaJobService` | Persiste, agenda, executa, retoma, cancela, emite progresso | Não conhece regra de fornecedor |
| `MediaProviderRegistry` | Declara provedor/modelo/capacidade/preço/limite; escolhe candidato | Não chama rede |
| `MediaProviderAdapter` | Traduz domínio ↔ API; normaliza erro/resultado | Não decide custo; não persiste asset |
| `CostLedger` | Registra estimado/real por job, projeto, dia | Não autoriza |
| `UserApprovalService` | Emite aprovação one-shot vinculada a payload+custo; aplica limites | Não estima preço |
| `MediaQaService` | Verifica arquivo final (duração, loudness, preto, silêncio, hash, lip sync) | Não corrige conteúdo |
| `MediaEventBus` | Publica eventos de estado/progresso | Não persiste estado |
| `MediaFacade` | Expõe IPC validado e assina eventos | Não contém regra de negócio |

### 6.2 Ciclo de vida de um asset

```mermaid
stateDiagram-v2
  [*] --> imported: arquivo do usuário
  [*] --> generated: job concluído
  imported --> hashed: SHA-256 + probe
  generated --> hashed: download + SHA-256 + probe
  hashed --> stored: cópia atômica no store
  stored --> linked: vinculado a projeto/cena
  linked --> approved: aprovado pelo usuário
  linked --> rejected: descartado
  rejected --> trashed: quarentena
  approved --> trashed: remoção posterior
  trashed --> restored: restauração com hash
  trashed --> purged: expurgo após retenção
```

Invariantes do asset: hash imutável; caminho sempre resolvido sob a raiz autorizada; sidecar obrigatório; nenhum asset é sobrescrito — nova geração = novo asset + nova revisão.

### 6.3 Eventos e IPC

Canais propostos (todos validados no Main, com payload tipado e sem credencial):

| Canal | Direção | Payload mínimo |
| --- | --- | --- |
| `orion:media:project:create` / `open` / `archive` | invoke | `{ name, workspaceId? }` |
| `orion:media:asset:import` | invoke | `{ projectId, filePaths[] }` |
| `orion:media:asset:list` / `remove` | invoke | `{ projectId, filter? }` |
| `orion:media:audio:analyze` | invoke | `{ projectId, assetId }` |
| `orion:media:brief:submit` | invoke | `{ projectId, brief }` |
| `orion:media:storyboard:approve` | invoke | `{ projectId, storyboardId, revision }` |
| `orion:media:scene:generate` / `regenerate` | invoke | `{ projectId, sceneId, params }` |
| `orion:media:approval:grant` / `revoke` | invoke | `{ approvalId, scope, maxCost }` |
| `orion:media:job:list` / `cancel` / `retry` | invoke | `{ jobId? }` |
| `orion:media:timeline:commit` | invoke | `{ projectId, timeline }` |
| `orion:media:render:start` / `export` | invoke | `{ projectId, preset }` |
| `orion:media:cost:summary` | invoke | `{ projectId, period }` |
| `orion:media:job:progress` | event → renderer | `{ jobId, state, progress, cost }` |
| `orion:media:asset:created` | event → renderer | `{ assetId, kind, thumb }` |
| `orion:media:error` | event → renderer | `{ code, message, jobId }` |

Regras: nenhum canal aceita caminho arbitrário; `filePaths` só em `asset:import` e sempre validado; nenhuma resposta contém chave de API; toda mutação exige `isSameOrigin`/janela confiável, como já ocorre no IPC atual.

### 6.4 Contrato de dados do Media Core

`MediaProject` (resumo; schema completo em 12):

```json
{
  "id": "prj_01J...",
  "schemaVersion": 1,
  "name": "Clipe — Noite de Verão",
  "workspaceId": null,
  "createdAt": "2026-12-06T12:00:00.000Z",
  "updatedAt": "2026-12-06T12:00:00.000Z",
  "state": "draft",
  "budget": { "limitUsd": 25, "spentUsd": 0, "dailyLimitUsd": 10 },
  "brief": null,
  "visualBibleId": null,
  "storyboardId": null,
  "timelineId": null,
  "musicAssetId": null,
  "exportAssetIds": []
}
```

`MediaAsset`:

```json
{
  "id": "ast_01J...",
  "schemaVersion": 1,
  "projectId": "prj_01J...",
  "kind": "audio",
  "path": "assets/ab/cd/abcdef....mp3",
  "mime": "audio/mpeg",
  "bytes": 5242880,
  "sha256": "9f2c...",
  "durationSec": 182.4,
  "width": null,
  "height": null,
  "sampleRate": 44100,
  "channels": 2,
  "source": { "type": "generated", "provider": "musiccreator", "model": "V2_5", "jobId": "job_01J..." },
  "prompt": "…",
  "license": "commercial-per-plan",
  "costUsd": 0.1,
  "createdAt": "2026-12-06T12:05:00.000Z",
  "parentAssetId": null,
  "revisionOf": null
}
```

`MediaJob`:

```json
{
  "id": "job_01J...",
  "schemaVersion": 1,
  "projectId": "prj_01J...",
  "kind": "video.scene.generate",
  "provider": "runway",
  "model": "gen4_turbo",
  "state": "running",
  "progress": 0.42,
  "attempts": 1,
  "maxAttempts": 3,
  "request": { "prompt": "…", "durationSec": 10, "ratio": "1280:720" },
  "estimateUsd": 0.5,
  "actualUsd": null,
  "approvalId": "apr_01J...",
  "externalId": "task_abc",
  "artifacts": [],
  "error": null,
  "createdAt": "2026-12-06T12:10:00.000Z",
  "startedAt": "2026-12-06T12:10:02.000Z",
  "finishedAt": null
}
```

### 6.5 Armazenamento e integridade no Media Core

```text
<userData>/media/
  projects/<projectId>/project.json
  projects/<projectId>/brief.json
  projects/<projectId>/visual-bible.json
  projects/<projectId>/storyboard.json
  projects/<projectId>/timeline.json
  projects/<projectId>/jobs/<jobId>.json
  projects/<projectId>/ledger.json
  assets/ab/cd/<sha256>.<ext>          # conteúdo imutável
  assets/ab/cd/<sha256>.json           # sidecar de metadados
  thumbnails/<sha256>.jpg
  renders/<projectId>/<renderId>.mp4
  tmp/                                  # downloads em andamento
```

Regras: escrita por `JsonStore` (atômica, com backup); binário escrito em `tmp/` e movido com `rename` após hash; sidecar escrito **depois** do binário e **antes** de publicar o asset; nenhum asset sem sidecar aparece na biblioteca; o expurgo só remove órfãos com confirmação e retenção vencida.

### 6.6 Sistema de QA

| Verificação | Método | Critério |
| --- | --- | --- |
| Integridade | SHA-256 do arquivo vs. sidecar | Igual, sem exceção |
| Container/codec | `ffprobe -show_streams` | Codec e container do preset |
| Duração | `ffprobe` | ±0,2 s do planejado por cena |
| Loudness | `ffmpeg -af loudnorm=print_format=json` | −14 LUFS ±1 (streaming), true peak ≤ −1 dBTP |
| Silêncio | `silencedetect` | Sem silêncio > 1,5 s fora do previsto |
| Preto | `blackdetect` | Sem preto > 0,5 s fora do previsto |
| Sincronização | desvio cena × beat | ≤ 80 ms no ponto de corte |
| Lip sync | amostragem visual + f0 | Aceite humano obrigatório; métrica auxiliar |
| Prompt/adherence | revisão humana no storyboard | Aprovação explícita por cena |

QA **não** decide gosto. Ele bloqueia entrega tecnicamente inválida; a aprovação estética é humana.
---

## 7. Arquitetura de geração musical

### 7.1 Fluxo completo (15 passos)

| # | Passo | Camada | Serviço | Saída | Custo |
| --- | --- | --- | --- | --- | --- |
| 1 | Usuário pede uma música | UI/Chat | `chat-service` | intenção | 0 |
| 2 | Chat interpreta a solicitação | 1 | LLM | texto estruturado | LLM (já pago no chat) |
| 3 | Produtor musical prepara o briefing | 1 | agente `music-producer` | `MusicBrief` | 0 |
| 4 | Sistema identifica gênero, BPM, tonalidade, idioma | 1 | agente + `AudioAnalysisService` (se referência) | campos do brief | 0 |
| 5 | Usuário revisa o briefing | UI | `MediaFacade` | brief aprovado | 0 |
| 6 | Sistema apresenta provedores compatíveis | 4 | `MediaProviderRegistry` | lista com capacidades | 0 |
| 7 | Sistema apresenta estimativa de custo | 4 | `CostLedger.estimate` | US$ estimado | 0 |
| 8 | Usuário autoriza | UI | `UserApprovalService` | `approvalId` | 0 |
| 9 | Adaptador executa a solicitação | 2 | `MusicGenerationService` → adapter | `externalId` | cotado |
| 10 | Job acompanha o processamento | 4 | `MediaJobService` | progresso | — |
| 11 | Música é recebida e armazenada | 4 | `MediaAssetStore` | asset + hash | — |
| 12 | Análise musical é realizada | 2 | `AudioAnalysisService` | BPM/estrutura/energia | 0 (local) |
| 13 | Resultado no player | UI | waveform + player | audição | 0 |
| 14 | Aprovar, editar ou pedir outra versão | 1/3 | orquestrador | decisão/revisão | se gerar de novo |
| 15 | Resultado aprovado é vinculado ao projeto | 4 | `MediaProjectService` | `musicAssetId` | 0 |

```mermaid
sequenceDiagram
  participant U as Usuário
  participant C as Chat/Agente produtor
  participant R as Registry
  participant A as UserApproval
  participant J as Job
  participant P as Adapter
  participant S as AssetStore
  participant N as AudioAnalysis
  U->>C: "faixa synthwave, 120 BPM, vocal feminino, 2min"
  C->>C: MusicBrief
  C-->>U: briefing + 3 provedores + custo
  U->>A: autoriza US$ 0,10
  A->>J: cria job music.generate
  J->>P: submit(brief)
  P-->>J: externalId
  loop poll
    J->>P: poll(externalId)
    P-->>J: 40% / 80% / done
  end
  P-->>J: URL(s) + custo real
  J->>S: download + hash + sidecar
  J->>N: analisar
  N-->>U: BPM, tom, estrutura, waveform
  U->>J: aprova faixa
```

### 7.2 Capacidades previstas e classificação real

`API` = disponível em API oficial; `LOCAL` = ferramenta local viável; `DEV` = exige desenvolvimento; `N/C` = não confirmado.

| Capacidade | MusicCreator | ElevenLabs | Lyria | Stable Audio | ACE-Step | Classificação ORION |
| --- | --- | --- | --- | --- | --- | --- |
| Texto → música | API | API | API | API | LOCAL | Pronto por adaptador |
| Letra → música | API (mode/lyrics) | API (composition plan) | API (letra no prompt) | Parcial | LOCAL | Pronto por adaptador |
| Instrumental | API | API | API | API | LOCAL | Pronto |
| Rap | API (modelos/estilo) | Parcial | Parcial | N/C | LOCAL (LoRA RapMachine) | Depende do provedor |
| Cover | API | N/C | N/C | áudio→áudio | LOCAL | Pronto no MusicCreator |
| Extensão | API (extend) | N/C | N/C | continuação | LOCAL (repaint/extend) | Pronto |
| Remix | API | N/C | N/C | áudio→áudio | LOCAL | Pronto |
| Melodia | N/C | N/C | N/C | N/C | LOCAL (copy melody) | DEV/local |
| MIDI | N/C | N/C | N/C | N/C | N/C | `MidiService` + Basic Pitch |
| Áudio → MIDI | N/C | N/C | N/C | N/C | N/C | `MidiService` + Basic Pitch |
| Separação de instrumentos | site (não API) | N/C | N/C | N/C | parcial (lego/extract) | `StemSeparationService` local |
| Remoção vocal | site (não API) | Voice Isolator (API, US$ 0,12/min) | N/C | N/C | N/C | Adaptador ElevenLabs ou local |
| BPM / tonalidade | N/C | N/C | N/C | N/C | N/C | `AudioAnalysisService` local |
| Masterização | site (não API) | N/C | N/C | N/C | N/C | `MasteringService` (FFmpeg loudnorm) |
| Exportação | API (download) | API | API | API | local | `ExportService` |

> Ressalva explícita: "cover", "stem splitter", "vocal remover" e "mastering" são **recursos do site** do MusicCreator; a API pública documentada expõe `generate`, `extend`, `remix` (cover), `replace` e `tasks/status`. Recurso de site **não** foi presumido como disponível em API. Quando o produto precisa de stems, o caminho é local (Demucs sob avaliação de licença) ou outro fornecedor com API.

### 7.3 `MusicBrief` (contrato de entrada)

```json
{
  "schemaVersion": 1,
  "projectId": "prj_01J...",
  "intent": "faixa original para videoclipe",
  "genre": ["synthwave", "dream pop"],
  "mood": ["nostálgico", "noturno"],
  "bpm": 118,
  "key": "F# minor",
  "language": "pt-BR",
  "durationSec": 150,
  "instrumental": false,
  "vocal": { "style": "feminino", "range": "mezzo", "effects": ["reverb"] },
  "lyrics": { "mode": "generated|user", "text": null, "structure": ["verse", "chorus", "verse", "chorus", "bridge", "chorus"] },
  "references": [{ "assetId": "ast_...", "role": "style" }],
  "constraints": { "maxUsd": 0.5, "noCopyrightedLyrics": true }
}
```

### 7.4 `AudioAnalysisReport` (contrato de saída)

```json
{
  "schemaVersion": 1,
  "assetId": "ast_...",
  "analyzer": { "name": "librosa", "version": "0.11.x", "paramsHash": "…" },
  "durationSec": 182.37,
  "bpm": { "value": 118.0, "confidence": 0.86, "method": "beat_track", "halfDoubleTime": false },
  "beats": [0.52, 1.03, 1.54],
  "downbeats": [0.52, 3.57, 6.62],
  "onsets": [0.52, 0.78],
  "key": { "value": "F# minor", "confidence": 0.71 },
  "energyCurve": [{ "t": 0.0, "rms": 0.12 }],
  "sections": [{ "label": "verse", "startSec": 8.2, "endSec": 30.4, "confidence": 0.6 }],
  "loudness": { "integratedLufs": -9.8, "truePeakDb": -0.4 },
  "lyrics": { "text": "…", "timed": [{ "start": 8.4, "end": 10.1, "text": "…" }], "source": "whisper|user|none" },
  "warnings": ["section estimation low confidence on chorus 2"]
}
```

Campos incertos são **publicados com confiança e warning**, nunca inventados. Quando BPM é ambíguo (half/double time), a UI oferece correção manual e o pipeline usa a correção aprovada.

### 7.5 Regras de seleção do primeiro provedor musical

Critérios objetivos, nesta ordem: (1) API oficial com contrato estável; (2) preço por faixa conhecido; (3) duração compatível com 2–3 min; (4) licença comercial clara para o uso pretendido; (5) latência aceitável (≤ 3 min); (6) cancelamento/reembolso documentado. Recomendação para o piloto: **MusicCreator** (menor barreira, preço fixo, edição por `extend/remix/replace`) e **Lyria 3.5** como segunda rota de custo. ElevenLabs entra se o uso comercial do plano estiver confirmado por escrito; Stable Audio entra para transformação/ambiente.

---

## 8. Arquitetura de geração audiovisual

### 8.1 Jornada completa (22 passos)

| # | Passo | Camada | Serviço | Artefato |
| --- | --- | --- | --- | --- |
| 1 | Usuário fornece/seleciona música | UI | `MediaFacade` | `musicAssetId` |
| 2 | Sistema analisa a faixa | 2 | `AudioAnalysisService` | `AudioAnalysisReport` |
| 3 | Identifica BPM, beats, estrutura, energia, duração | 2 | idem | campos do report |
| 4 | Interpreta a letra | 2 | `LyricsService` + LLM | letra alinhada + temas |
| 5 | Diretor criativo desenvolve conceitos | 1 | agente `creative-director` | 3 conceitos |
| 6 | Usuário escolhe a direção visual | UI | `MediaFacade` | `CreativeBrief` |
| 7 | Roteirista desenvolve a narrativa | 1 | agente `screenwriter` | `NarrativeScript` |
| 8 | Agentes definem personagens e cenários | 1 | `character-designer`, `set-designer` | `VisualBible` |
| 9 | Sistema produz o storyboard | 3 | `StoryboardService` | `Storyboard` + keyframes |
| 10 | Usuário aprova o storyboard | UI | `UserApprovalService` | aprovação versionada |
| 11 | Sistema planeja as cenas | 3 | `ScenePlannerService` | `Scene[]` |
| 12 | Cada cena recebe prompt estruturado | 3 | `ScenePlannerService` | `SceneSpec` |
| 13 | Registry escolhe o motor adequado | 4 | `MediaProviderRegistry` | provedor/modelo |
| 14 | Cenas são geradas individualmente | 2 | `VideoGenerationService` | `SceneRevision` |
| 15 | Sistema verifica qualidade e consistência | 4 | `MediaQaService` + `ConsistencyService` | relatório |
| 16 | Cenas inadequadas são regeneradas individualmente | 3 | `VideoGenerationService` | nova revisão |
| 17 | Cenas aprovadas seguem para a timeline | 3 | `TimelineService` | `Timeline` |
| 18 | Sincroniza música, cenas e legendas | 3 | `SyncPlanner` | mapa temporal |
| 19 | Lip sync quando necessário | 2 | `LipsyncService` | asset sincronizado |
| 20 | Editor organiza a montagem | UI/3 | `TimelineService` | timeline commitada |
| 21 | Render Service produz o vídeo | 3 | `RenderService` | `RenderJob` |
| 22 | Resultado para revisão e exportação | UI | `ExportService` | MP4 + QA |

```mermaid
flowchart TD
  A["Música importada/gerada"] --> B["Análise: BPM, beats, seções, energia"]
  B --> C["Letra alinhada e temas"]
  C --> D["3 conceitos criativos"]
  D --> E{"Usuário escolhe"}
  E --> F["Roteiro + VisualBible"]
  F --> G["Storyboard + keyframes"]
  G --> H{"Aprovação"}
  H -->|ajustar| F
  H -->|aprovar| I["Plano de cenas"]
  I --> J["Job por cena"]
  J --> K["QA + consistência"]
  K -->|reprovada| L["Regenerar apenas a cena"]
  L --> K
  K -->|aprovada| M["Timeline + SyncPlanner"]
  M --> N["Lip sync onde há fala/canto"]
  N --> O["Render FFmpeg"]
  O --> P["QA final + exportação"]
```

### 8.2 `CreativeBrief` e `VisualBible`

`CreativeBrief` fixa: conceito escolhido, paleta, época, textura, câmera, ritmo de corte, referências e restrições (sem marcas, sem rostos reais, idioma de legenda).

`VisualBible` é o contrato de consistência, versionado por projeto:

```json
{
  "schemaVersion": 1,
  "projectId": "prj_01J...",
  "revision": 3,
  "identity": { "palette": ["#0b1020", "#e2b04a"], "filmStock": "35mm grain", "lighting": "neon practicals", "aspect": "16:9" },
  "characters": [{
    "id": "chr_01",
    "name": "Lia",
    "canonicalAssetId": "ast_char_lia_front",
    "referenceAssetIds": ["ast_lia_side", "ast_lia_smile"],
    "invariants": ["cabelo curto preto", "jaqueta couro bordo", "cicatriz sobrancelha esquerda"],
    "avoid": ["chapéu", "óculos"],
    "consent": "synthetic-person"
  }],
  "locations": [{
    "id": "loc_01",
    "name": "Rooftop noturno",
    "canonicalAssetIds": ["ast_roof_wide"],
    "invariants": ["antena vermelha", "skyline com torre dupla"],
    "timeOfDay": "noite"
  }]
}
```

Regras: personagem sem `canonicalAssetId` não entra em cena com rosto; toda cena referencia `visualBibleRevision`; alterar a bíblia invalida cenas que a citam (marca `stale`, não apaga); referências de pessoas reais exigem consentimento registrado.

### 8.3 Storyboard, Scene e SceneRevision

| Estrutura | Campos obrigatórios |
| --- | --- |
| `Storyboard` | `id`, `projectId`, `revision`, `visualBibleRevision`, `scenes[]`, `totalDurationSec`, `approvedAt`, `approvedBy` |
| `Scene` | `id`, `index`, `startSec`, `endSec`, `beatAnchor`, `lyricRange`, `description`, `camera`, `characters[]`, `locationId`, `prompt`, `negativePrompt`, `referenceAssetIds[]`, `providerHint`, `state`, `approvedRevisionId` |
| `SceneRevision` | `id`, `sceneId`, `revision`, `provider`, `model`, `params`, `jobId`, `assetId`, `costUsd`, `qa`, `createdAt`, `supersededBy` |

Regra de imutabilidade: uma cena aprovada não é modificada. Regenerar cria `SceneRevision` com `revision + 1`; a anterior permanece com `supersededBy` preenchido apenas quando o usuário aprova a nova. A timeline referencia `sceneId + revisionId`, nunca "a última".

### 8.4 Planejamento de cenas e duração

- Duração alvo por cena: 6–12 s (limite prático dos modelos atuais; Kling 4.0 aceita até 30 s, mas custo e consistência pioram).
- Número de cenas: `ceil(duração da música / 10)` ajustado a âncoras de beat e seções; uma cena não cruza mudança de seção sem intenção explícita.
- Planos: mínimo 3 tamanhos distintos por minuto (wide/medium/close) para evitar monotonia.
- Cada corte deve cair em downbeat ou onset forte quando `SyncPlanner` tiver confiança ≥ 0,7.

### 8.5 Sincronização

| Fonte | Uso |
| --- | --- |
| Beat grid | Cortes e pulsos de câmera |
| Seções | Mudança de cenário/figurino |
| Letra alinhada | Legendas e plano de fala/canto |
| Energia (RMS) | Intensidade do movimento e frequência de corte |
| Marcas do usuário | Override manual sempre vence |

`SyncPlanner` produz um mapa `cena → intervalo → âncora`, com desvio máximo de 80 ms no corte. Conflitos (letra atravessa corte) são resolvidos a favor da legibilidade da legenda.

### 8.6 Timeline multipista

| Track | Conteúdo | Regras |
| --- | --- | --- |
| `audio.music` | Faixa principal | Uma por timeline; volume e fades |
| `audio.vo` | Voz/overdub | Opcional; ducking da música |
| `video.main` | Cenas aprovadas | Clipes referenciam `sceneRevision` |
| `video.overlay` | Texto, logo, partículas | Alpha; sem recodificar o main |
| `subs` | Legendas | SRT/ASS gerado de `lyrics.timed` |
| `markers` | Estrutura e aprovações | Não renderiza |

Operações do editor: inserir/remover/deslizar clipe, dividir, aparar, transição (cut, fade, dip), velocidade, cor básica, ganho, mute/solo, snap em beat, ripple delete, undo/redo. Edição **não destrutiva**: a timeline é uma lista de referências; nada é recodificado até o render.

### 8.7 Renderização e exportação

Pipeline local: normalizar clipes (mesmo fps/resolução/SAR) → concat com transições → aplicar legendas → mixar áudio (loudnorm) → mux final → QA.

Presets mínimos: `master-1080p` (H.264, 8 Mbps, AAC 320k, 30/60 fps conforme projeto), `preview-720p` (CRF 28), `social-vertical` (1080×1920, crop seguro), `audio-only` (WAV 48k/24-bit e MP3 320k).

Regras de segurança do render: nenhum filtro vem do usuário como texto livre; o preset seleciona um `filtergraph` versionado no código; caminhos são resolvidos pelo `MediaAssetStore`; argumentos são um array, nunca uma string de shell; timeout e limite de saída; arquivo temporário em `tmp/` com hash ao final.
---

## 9. Arquitetura de agentes

### 9.1 Princípio: agente pensa, serviço executa

| Papel | Natureza | Por quê |
| --- | --- | --- |
| Direção, roteiro, conceito, avaliação de qualidade | **Agente** | Exige julgamento, negociação e explicação |
| Análise de áudio, render, chamada de provedor, download, hash | **Serviço determinístico** | Precisa ser reprodutível, auditável e testável |

Nenhum agente recebe credencial de fornecedor. Nenhum agente executa FFmpeg. O agente emite **intenção estruturada**; a orquestração valida, orça, aprova e executa.

### 9.2 Equipe de produção (13 papéis)

| # | Agente | Responsabilidade | Entradas | Saídas | Ferramentas permitidas | Conclusão |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `production-architect` | Quebrar o pedido em plano de produção com fases, dependências e orçamento | pedido, estado do projeto, catálogo de provedores | `ProductionPlan` | leitura de projeto, registry, ledger (read-only) | plano com jobs, custos e gates |
| 2 | `creative-director` | Gerar 3 conceitos visuais distintos e recomendar um | `AudioAnalysisReport`, letra, briefing | `Concept[]` com moodboard textual | leitura de assets, imagem (via job) | conceito escolhido pelo usuário |
| 3 | `music-producer` | Traduzir intenção musical em `MusicBrief` válido | pedido, referências, análise | `MusicBrief` | registry, ledger (read-only) | brief aprovado |
| 4 | `composer` | Propor estrutura, progressão, instrumentação e letra quando solicitado | brief, referências | `CompositionPlan`, letra | LLM | plano aceito pelo produtor |
| 5 | `audio-analyst` | Interpretar análise técnica e apontar problemas musicais | `AudioAnalysisReport` | parecer + correções sugeridas | leitura de análise | parecer com confiança declarada |
| 6 | `screenwriter` | Narrativa, arcos e letra por cena | conceito, letra, estrutura | `NarrativeScript` | LLM | script aprovado |
| 7 | `cinematographer` | Linguagem de câmera, lentes, movimento, luz | script, conceito | `ShotLanguage` | LLM | guia aplicável por cena |
| 8 | `character-designer` | Definir personagens e invariantes visuais | script, conceito | `CharacterBible` | imagem (via job) | referência canônica aprovada |
| 9 | `set-designer` | Definir cenários, materiais e continuidade | script, conceito | `ScenarioReference[]` | imagem (via job) | referência canônica aprovada |
| 10 | `storyboard-director` | Converter script em cenas com prompt e duração | script, shot language, bíblia, análise | `Storyboard` | imagem (via job), leitura de análise | storyboard aprovado |
| 11 | `video-producer` | Escolher provedor por cena, solicitar geração, avaliar resultado | storyboard, registry, ledger | jobs de cena + parecer | criação de job (sujeita a aprovação) | cenas aprovadas ou rejeitadas |
| 12 | `editor` | Propor montagem, cortes e transições | cenas aprovadas, análise | `TimelineDraft` | timeline (rascunho) | timeline aprovada |
| 13 | `quality-reviewer` | Verificar aderência ao brief, continuidade e QA técnico | entregáveis, QA | `ReviewReport` + bloqueios | leitura de QA | relatório com decisão |

### 9.3 Contrato de agente

```json
{
  "id": "storyboard-director",
  "role": "storyboard",
  "instructions": "…",
  "model": { "provider": "cloud|local", "id": "configurável", "temperature": 0.4 },
  "inputs": ["NarrativeScript", "ShotLanguage", "VisualBible", "AudioAnalysisReport"],
  "outputs": ["Storyboard"],
  "allowedTools": ["media.project.read", "media.image.request", "media.analysis.read"],
  "forbiddenTools": ["media.provider.credential", "media.render.execute", "shell"],
  "permissions": { "canCreateJob": true, "canApproveCost": false, "canWriteProject": false },
  "dependsOn": ["screenwriter", "cinematographer", "character-designer"],
  "completionCriteria": ["cada cena tem prompt, duração, personagem, cenário e âncora de beat"],
  "maxDelegationDepth": 1,
  "budgetUsd": 2.0
}
```

### 9.4 Governança

1. **Sem equipe autônoma nesta fase.** O chat continua sendo o centro; os papéis são executados sob demanda pelo orquestrador, com handoff explícito e limite de profundidade 1 (um agente não convoca cadeia infinita).
2. **Toda escrita é mediada.** Agente propõe; serviço persiste após validação de schema e permissão.
3. **Custo é gate, não sugestão.** Agente não pode aprovar o próprio gasto; `canApproveCost` é sempre `false`.
4. **Rastreabilidade.** Cada saída de agente registra `agentId`, `model`, `promptHash`, `inputsHash` e `createdAt` no projeto.
5. **Falha de agente não perde trabalho.** Saídas parciais ficam em `drafts/` e podem ser retomadas.

### 9.5 Comunicação entre agentes

```mermaid
flowchart LR
  P["production-architect"] --> MP["music-producer"]
  P --> CD["creative-director"]
  MP --> C["composer"] --> AA["audio-analyst"]
  CD --> SW["screenwriter"] --> CP["cinematographer"]
  CP --> CH["character-designer"] & SD["set-designer"]
  SW --> SB["storyboard-director"]
  CH --> SB
  SD --> SB
  SB --> VP["video-producer"] --> ED["editor"] --> QR["quality-reviewer"]
  QR -->|reprovado| VP
  QR -->|aprovado| P
```

Mensagens entre agentes são **artefatos tipados** (não texto livre): `ProductionPlan`, `MusicBrief`, `Concept`, `NarrativeScript`, `ShotLanguage`, `CharacterBible`, `ScenarioReference`, `Storyboard`, `TimelineDraft`, `ReviewReport`. Isso permite validar schema antes de qualquer gasto.

---

## 10. Arquitetura de provedores

### 10.1 Princípio: independente de fornecedor

`MediaProviderRegistry` declara, para cada modelo: `capabilities`, `pricing`, `limits`, `licensing`, `status`, `docsUrl`, `verifiedAt`. O adaptador implementa o contrato. O domínio nunca menciona nome de fornecedor em regra de negócio — apenas capacidades (`music.text2music`, `video.image2video`, `lipsync.video+audio`).

```json
{
  "id": "runway.gen4_turbo",
  "vendor": "runway",
  "model": "gen4_turbo",
  "capabilities": ["video.text2video", "video.image2video"],
  "pricing": { "unit": "second", "usd": 0.05, "verifiedAt": "2026-12-06" },
  "limits": { "durationSec": [2, 10], "ratios": ["1280:720", "720:1280"], "fps": [24, 30] },
  "licensing": { "commercial": "per-runway-terms", "outputOwnership": "per-terms" },
  "status": "candidate",
  "docsUrl": "https://docs.dev.runwayml.com/guides/pricing"
}
```

`status` possíveis: `candidate` (documentado, não testado), `piloted` (testado com sucesso), `active` (em uso), `degraded`, `disabled`. **Nenhum provedor está `piloted` hoje.**

### 10.2 Provedores musicais (verificado em 2026-12-06)

| Provedor | API / endpoint | Autenticação | Preço de lista | Limite | Licença/uso comercial | Status |
| --- | --- | --- | --- | --- | --- | --- |
| MusicCreator AI | `POST musiccreator.ai/openapi/v1/music/generate` (+`extend`, `remix`, `replace`, `tasks/status`) | Bearer | US$ 0,10 por generate/extend/cover; US$ 0,05 replace; tarefas falhas reembolsadas; saldo não expira | 1–2 min por tarefa; modelos V2_5 etc. | Licença comercial conforme plano; verificar termos da API | `candidate` |
| ElevenLabs Music | `POST /v1/music` (modelo `music_v2_5`; `music_v1` deprecia em 2027-01-31) | `xi-api-key` | US$ 0,15/min, inclusive em plano pago; até 5 min | 5 min por geração; 44,1 kHz | Uso comercial conforme plano (Starter+) e music terms | `candidate` |
| Google Lyria 3.5 | Gemini API `lyria-3.5` (Interactions API) | API key / OAuth | US$ 0,08 por música completa; `lyria-3-clip-preview` US$ 0,04/30 s | "alguns minutos"; MP3 44,1 kHz; saída de letra | Termos Gemini API; sem tier gratuito na tabela | `candidate` |
| Stability Stable Audio 3.0 | `POST /v2beta/audio/stable-audio/text-to-audio` (também `audio-to-audio`, `inpaint`) | `Authorization: Bearer` | 8 créditos por geração bem-sucedida; crédito a US$ 0,01 na plataforma → US$ 0,08 | até ~6 min; 44,1 kHz estéreo; assíncrono; resultado 24 h | Stability Community License (open weights Small/Medium); Large via API | `candidate` |
| ACE-Step 1.5 | Local (Python/CLI/ComfyUI) | — | 0 (hardware próprio) | 10 s–10 min; MIT | MIT (código); verificar pesos | `candidate` (sem GPU nesta VM) |

### 10.3 Provedores de imagem e vídeo

| Provedor / modelo | Uso | Preço de lista | Observações verificadas |
| --- | --- | --- | --- |
| Runway `gen4_turbo` | vídeo imagem→vídeo | US$ 0,05/s (5 créditos/s; 1 crédito = US$ 0,01) | Rápido; 2–10 s; bom para piloto |
| Runway `gen4.5` | vídeo texto/imagem→vídeo | US$ 0,12/s | Lançado 2026-02-10; 2–10 s |
| Runway `veo3.1` | vídeo com áudio | US$ 0,40/s com áudio; US$ 0,20/s sem áudio | Áudio nativo; útil para cena falada |
| Runway `veo3.1_fast` | vídeo com áudio | US$ 0,15/s com áudio; US$ 0,10/s sem | Alternativa econômica |
| Kling 4.0 (via Runway Dev) | vídeo texto/imagem/refs | US$ 0,157/s (720p), US$ 0,235/s (1080p), US$ 0,549/s (4K) | 3–30 s; até 10 frames/refs; 4K/HDR desde 2026-12-01 |
| Kling 4.0 Flash | vídeo | US$ 0,094/s | 720p, 3–20 s |
| Google Gemini 3 Pro Image | keyframes | ≈US$ 0,134 por imagem 1K/2K; US$ 0,24 por 4K | Excelente para referência de personagem |
| Google Gemini 3.1 Flash Image | keyframes rápidos | ≈US$ 0,045 (0,5K) a US$ 0,151 (4K) | Custo baixo, qualidade menor |
| Imagen 4 / 4 Fast | keyframes | US$ 0,04 / US$ 0,02 por imagem | Alternativa econômica |
| OpenAI gpt-image-2.5/2.6 | keyframes, edição | US$ 8/1M tokens de imagem de entrada, US$ 30/1M de saída; ≈US$ 0,05–0,21 por imagem conforme qualidade | `gpt-image-1` desligado em 2026-10-23 |
| sync.so `lipsync-2` | lip sync | US$ 0,04–0,05/s a 25 fps | Face 512×512; até 30 min por plano |
| sync.so `sync-3` | lip sync premium | US$ 0,107–0,133/s | 4K nativo, 95+ idiomas |

### 10.4 Ferramentas locais

| Ferramenta | Licença | Papel | Requisito |
| --- | --- | --- | --- |
| FFmpeg/FFprobe | LGPL-2.1+ (build padrão); GPL se `--enable-gpl` | probe, transcode, concat, loudnorm, legendas | binário empacotado, nunca do PATH do usuário |
| Whisper | MIT | transcrição/alinhamento | modelo local; CPU ok, GPU melhor |
| Basic Pitch | Apache-2.0 | áudio→MIDI | Python/TF; CPU |
| librosa | ISC | BPM, beats, tonalidade, energia | Python; CPU |
| ACE-Step 1.5 | MIT (código) | música local | ≥4 GB VRAM (DiT) / ≥6 GB (LLM+DiT); ~10 GB disco |
| Demucs | MIT (código); **pesos com licença não confirmada** | separação de stems | **não empacotar** até confirmar licença dos pesos |
| Essentia | AGPLv3 | análise avançada | **fora do núcleo** (F-04) |
| MusicGen / YuE2 | CC BY-NC | pesquisa | **não usar comercialmente** |

### 10.5 Premissas de custo (para a tabela 1.5)

- 12 cenas × 10 s = 120 s de vídeo; 30% de reroll = 36 s adicionais de vídeo e 4 imagens extras; keyframes 12 × US$ 0,134; música conforme provedor; lip sync 60 s.
- Não inclui: retrabalho de storyboard, legendas (local), armazenamento, LLM dos agentes (já existente), impostos e câmbio.
- Reroll é a variável mais sensível: 100% de reroll dobra o custo de vídeo.

### 10.6 Datas e fontes

Todas as consultas foram feitas em **2026-12-06**. Nenhum preço futuro ou de memória foi usado sem revalidação. Onde a página oficial não expõe preço por unidade (ex.: alguns modelos do Runway), usa-se o valor em créditos com a conversão oficial de US$ 0,01/crédito. URLs principais:

- ElevenLabs Music: <https://elevenlabs.io/pricing/api> · <https://elevenlabs.io/docs/api-reference/music/compose> · <https://elevenlabs.io/docs/overview/capabilities/music>
- Google Lyria: <https://ai.google.dev/gemini-api/docs/pricing> · <https://ai.google.dev/gemini-api/docs/lyria/music-generation> · <https://deepmind.google/models/lyria>
- Stability: <https://docs.stability.ai/api-reference/stable-audio/text-to-audio> · <https://docs.stability.ai/pricing>
- MusicCreator: <https://www.musiccreator.ai/open-api> · <https://www.musiccreator.ai/open-api/docs>
- Runway: <https://docs.dev.runwayml.com/guides/pricing> · <https://dev.runway.com/pricing> · <https://docs.dev.runwayml.com/guides/models>
- Kling: <https://kling.ai/document-api/api/video/4-0/text-to-video> · <https://dev.runway.com/learn/kling-4-0-api>
- Google imagens: <https://ai.google.dev/gemini-api/docs/pricing> · <https://cloud.google.com/model-garden/pricing>
- OpenAI imagens: <https://developers.openai.com/api/docs/pricing> · <https://developers.openai.com/api/docs/guides/image-generation>
- sync.so: <https://sync.so/docs/product/billing> · <https://docs.sync.so/api-reference>
- ACE-Step: <https://github.com/ace-step/ACE-Step-1.5> · <https://github.com/ace-step/ACE-Step-1.5/blob/main/docs/en/INSTALL.md>
---

## 11. Interface

### 11.1 Estratégia: evoluir a shell, não reconstruí-la

A `pro-shell.js` já tem navegação lateral, área central, painéis e settings. O estúdio entra como um **novo workspace de mídia** dentro dessa shell, com views isoladas em arquivos próprios (E-02). Nada de Electron novo, nada de framework novo.

| Navegação | View | Reaproveita | Novo |
| --- | --- | --- | --- |
| Projetos | Lista de projetos de trabalho + projetos de mídia vinculados | `orion:ui-project:*` | filtro por tipo, badge de estado |
| Chat | Chat central com comandos de produção | `chat-stream`, `chat-cancel` | comandos `/musica`, `/clipe`, `/aprovar` |
| Agentes | Painel de papéis, tarefa, estado | registro de agentes | timeline de handoff |
| Música | Brief, provedores, player, waveform | — | player + waveform + comparação A/B |
| Vídeo | Cenas, revisões, QA | — | grid de cenas com estado |
| Análise | BPM, beats, seções, letra | — | gráfico de energia + correção manual |
| Storyboard | Keyframes, ordem, duração | — | kanban de cenas |
| Personagens | Fichas e referências canônicas | — | galeria com invariantes |
| Cenários | Referências e continuidade | — | galeria |
| Editor | Timeline multipista | — | timeline + inspector |
| Biblioteca | Assets por tipo/projeto | — | busca, hash, proveniência |
| Lojas | Componentes/modelos/agentes | `orion:store:*` | aba de provedores de mídia |
| Fila | Jobs, progresso, custo, erro | — | painel com cancelar/retentar |
| Lixeira | Itens e restauração | `orion:trash:*` | escopo de mídia |
| Configurações | Preferências, credenciais, orçamento | `orion:save-settings` | seção de mídia e limites |

### 11.2 Layout do workspace de mídia

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Barra de projeto: nome · estado · orçamento (usado/limite) · [Exportar]  │
├───────────────┬─────────────────────────────────────┬────────────────────┤
│ Navegação     │ Área central                        │ Painel direito     │
│ Projetos      │  abas: Chat | Música | Storyboard   │ Agente ativo       │
│ Chat          │        | Cenas | Editor | Análise   │ Função / tarefa    │
│ Música        │                                     │ Estado / progresso │
│ Vídeo         │  player + waveform (fixo no topo)   │ ─────────────────  │
│ Storyboard    │  conteúdo da aba                    │ Fila de jobs       │
│ Editor        │                                     │ provedor · custo   │
│ Biblioteca    │                                     │ [cancelar][retry]  │
│ Fila          │                                     │ ─────────────────  │
│ Configurações │                                     │ Custos do projeto  │
└───────────────┴─────────────────────────────────────┴────────────────────┘
```

### 11.3 Componentes novos (mínimos)

| Componente | Responsabilidade | Estados obrigatórios |
| --- | --- | --- |
| `AudioPlayer` | tocar/pausar/seek/loop/A-B | vazio, carregando, tocando, erro |
| `Waveform` | forma de onda + beats + seções | sem análise, analisando, pronta |
| `StoryboardGrid` | cenas, ordem, duração, aprovação | rascunho, aprovado, stale |
| `SceneCard` | preview, prompt, provedor, custo, revisões | gerando, aprovada, reprovada, falhou |
| `TimelineEditor` | tracks, clipes, snap, zoom | vazia, editando, renderizando |
| `JobQueuePanel` | lista, progresso, custo, erro | ocioso, ativo, pausado, erro |
| `BudgetBar` | usado/limite/diário, alerta | normal, atenção (80%), bloqueado (100%) |
| `ProviderPicker` | capacidades, preço, prazo | candidato, indisponível, sem chave |
| `ApprovalDialog` | payload + custo + escopo | pendente, aprovado, expirado |

Acessibilidade: foco visível, navegação por teclado na timeline e no player, `aria-live` para progresso de job, contraste AA, respeito a `prefers-reduced-motion` (sem animação de waveform quando ativo).

### 11.4 Regras de UI

1. Nenhum botão pago sem mostrar **custo estimado** no próprio botão ou no diálogo.
2. Nenhuma geração começa sem `approvalId`; botão desabilitado com explicação.
3. Progresso é sempre visível e sobrevive à troca de aba.
4. Erro de provedor mostra código, mensagem e ação (retentar/cancelar/trocar provedor).
5. Estados vazios explicam o próximo passo, não apenas "nenhum item".
6. Cena `stale` (bíblia alterada) é marcada visualmente e bloqueia render até decisão.
7. Nada de credencial em tela; configuração de chave usa o fluxo `safeStorage` existente.

---

## 12. Modelos de dados

### 12.1 Convenções

- `schemaVersion` inteiro em todo documento; migração compatível obrigatória.
- IDs opacos com prefixo (`prj_`, `ast_`, `job_`, `scn_`, `rev_`, `apr_`, `tl_`, `ren_`).
- Datas ISO-8601 UTC.
- Dinheiro em USD com 4 casas, sempre `estimate` e `actual` separados.
- Nenhum campo de credencial em qualquer documento de projeto.
- JSON Schema em `services/media/schemas/*.schema.json`, validado na escrita e na leitura.

### 12.2 `MediaProject`

| Campo | Tipo | Obrigatório | Regra |
| --- | --- | --- | --- |
| `id` | string | sim | `prj_` + ULID |
| `schemaVersion` | int | sim | 1 |
| `name` | string | sim | 1–120 chars |
| `workspaceId` | string/null | não | vínculo opcional com projeto de trabalho |
| `state` | enum | sim | `draft`,`briefing`,`storyboard`,`generating`,`editing`,`rendering`,`delivered`,`archived` |
| `budget` | object | sim | `limitUsd`,`spentUsd`,`dailyLimitUsd` |
| `musicAssetId` | string/null | não | asset aprovado |
| `visualBibleId` | string/null | não | |
| `storyboardId` | string/null | não | |
| `timelineId` | string/null | não | |
| `exportAssetIds` | string[] | sim | pode ser vazio |
| `createdAt`/`updatedAt` | ISO | sim | |

### 12.3 `MediaAsset`

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id`, `projectId` | string | obrigatórios |
| `kind` | enum | `audio`,`music`,`video`,`image`,`subtitle`,`midi`,`render`,`thumb` |
| `path` | string | relativo, sob `assets/` |
| `mime`, `bytes`, `sha256` | — | obrigatórios; hash de 64 hex |
| `durationSec` | number/null | obrigatório para áudio/vídeo |
| `width`,`height`,`fps` | number/null | obrigatório para vídeo/imagem |
| `sampleRate`,`channels` | number/null | áudio |
| `source` | object | `type` (`imported`, `generated`, `derived`) + `provider?`, `model?`, `jobId?`, `parentAssetId?` |
| `prompt` | string/null | quando gerado |
| `license` | string | rótulo legível; nunca vazio |
| `costUsd` | number | 0 para local/importado |
| `tags` | string[] | livre |
| `createdAt` | ISO | |

### 12.4 `MediaJob`

Campos: `id`, `projectId`, `kind` (`audio.analyze`, `music.generate`, `image.keyframe`, `video.scene.generate`, `lipsync.apply`, `render.timeline`, `export.render`), `provider`, `model`, `state`, `progress`, `attempts`, `maxAttempts`, `request`, `estimateUsd`, `actualUsd`, `approvalId`, `externalId`, `artifacts`, `error`, `createdAt`, `startedAt`, `finishedAt`, `nextAttemptAt`, `cancelRequested`.

### 12.5 `VisualBible`, `Storyboard`, `Scene`, `SceneRevision`, `Timeline`

`Timeline`:

```json
{
  "id": "tl_01J...",
  "schemaVersion": 1,
  "projectId": "prj_01J...",
  "revision": 7,
  "durationSec": 182.4,
  "fps": 30,
  "resolution": "1920x1080",
  "tracks": [
    { "id": "trk_music", "kind": "audio", "clips": [{ "assetId": "ast_...", "startSec": 0, "inSec": 0, "outSec": 182.4, "gainDb": -3 }] },
    { "id": "trk_main", "kind": "video", "clips": [{ "sceneId": "scn_01", "revisionId": "rev_03", "startSec": 0, "inSec": 0, "outSec": 10.2, "transition": "cut" }] },
    { "id": "trk_subs", "kind": "subtitle", "clips": [{ "assetId": "ast_srt" }] }
  ],
  "markers": [{ "t": 8.4, "label": "chorus 1" }],
  "committedAt": "2026-12-06T13:40:00.000Z"
}
```

### 12.6 `CostLedger` e `UserApproval`

```json
{
  "schemaVersion": 1,
  "projectId": "prj_01J...",
  "entries": [{
    "jobId": "job_01J...",
    "provider": "runway",
    "model": "gen4_turbo",
    "unit": "second",
    "quantity": 10,
    "estimateUsd": 0.5,
    "actualUsd": 0.5,
    "approvalId": "apr_01J...",
    "at": "2026-12-06T12:10:00.000Z",
    "source": "response_metadata"
  }],
  "totals": { "day": "2026-12-06", "dayUsd": 3.2, "projectUsd": 3.2 }
}
```

```json
{
  "id": "apr_01J...",
  "schemaVersion": 1,
  "projectId": "prj_01J...",
  "scope": ["video.scene.generate"],
  "maxCostUsd": 6.0,
  "payloadHash": "sha256:…",
  "issuedAt": "2026-12-06T12:09:00.000Z",
  "expiresAt": "2026-12-06T12:39:00.000Z",
  "consumedBy": [],
  "status": "active"
}
```

A aprovação é **one-shot e vinculada**: muda o payload ou estoura o custo, precisa de nova aprovação. Expira em 30 min.

---

## 13. Contratos técnicos

### 13.1 `MediaProviderAdapter`

```ts
type ProviderCapability =
  | 'music.text2music' | 'music.lyrics2music' | 'music.extend' | 'music.cover'
  | 'music.instrumental' | 'audio.inpaint' | 'audio.transform'
  | 'image.text2image' | 'image.edit'
  | 'video.text2video' | 'video.image2video' | 'video.reference'
  | 'lipsync.video+audio';

interface CostEstimate {
  provider: string; model: string; unit: 'call'|'second'|'minute'|'image'|'song';
  quantity: number; usd: number; confidence: 'exact'|'estimated'; notes?: string;
}

interface ProviderError {
  code: 'auth'|'quota'|'rate_limit'|'invalid_request'|'content_policy'
      | 'timeout'|'server'|'unsupported'|'cancelled'|'unknown';
  message: string; retryable: boolean; retryAfterSec?: number; raw?: unknown;
}

interface NormalizedResult {
  assets: Array<{ kind: 'audio'|'video'|'image'|'midi'; remoteUrl?: string; bytes?: Buffer;
                  mime: string; durationSec?: number; width?: number; height?: number }>;
  providerMeta: { model: string; requestId?: string; seed?: number };
  actualCost?: CostEstimate;
  warnings: string[];
}

interface MediaProviderAdapter {
  readonly id: string;                 // ex.: 'runway'
  readonly models: readonly string[];
  capabilities(model: string): readonly ProviderCapability[];
  validate(request: unknown): { ok: true } | { ok: false; errors: string[] };
  estimateCost(request: unknown): Promise<CostEstimate>;
  submit(request: unknown, ctx: { signal: AbortSignal; approvalId: string }): Promise<{ externalId: string }>;
  poll(externalId: string, ctx: { signal: AbortSignal }): Promise<{
    state: 'queued'|'running'|'succeeded'|'failed'|'cancelled'; progress: number;
    error?: ProviderError;
  }>;
  cancel(externalId: string): Promise<{ cancelled: boolean; refunded?: boolean }>;
  normalizeResult(externalId: string): Promise<NormalizedResult>;
}
```

Regras do contrato: `submit` exige `approvalId`; `estimateCost` nunca chama rede paga; `normalizeResult` não baixa arquivo (quem baixa é o `MediaAssetStore`, com limite de tamanho e validação de host); todo erro é convertido em `ProviderError`.

### 13.2 `MediaAssetStore`

```ts
interface MediaAssetStore {
  importFromFile(projectId: string, filePath: string): Promise<MediaAsset>;
  ingestRemote(projectId: string, source: { url: string; allowedHosts: string[]; maxBytes: number },
               meta: Partial<MediaAsset>): Promise<MediaAsset>;
  get(assetId: string): Promise<MediaAsset | null>;
  list(projectId: string, filter?: { kind?: string; tag?: string }): Promise<MediaAsset[]>;
  resolvePath(asset: MediaAsset): string;         // valida raiz e hash
  verify(assetId: string): Promise<{ ok: boolean; actualSha256: string }>;
  moveToTrash(assetId: string, reason: string): Promise<void>;
  purgeOrphans(projectId: string, olderThanDays: number): Promise<number>;
}
```

### 13.3 `MediaJobService`

```ts
interface MediaJobService {
  create(input: CreateJobInput): Promise<MediaJob>;     // exige plano ou estimativa
  start(jobId: string): Promise<void>;                  // exige approval válido quando pago
  cancel(jobId: string, reason: string): Promise<void>;
  retry(jobId: string): Promise<MediaJob>;
  get(jobId: string): Promise<MediaJob | null>;
  list(filter?: { projectId?: string; state?: string }): Promise<MediaJob[]>;
  resumePending(): Promise<number>;                     // chamado no boot
  onEvent(handler: (e: MediaJobEvent) => void): () => void;
}
```

### 13.4 `StoryboardService` e `ScenePlannerService`

```ts
interface ScenePlannerService {
  plan(input: {
    projectId: string;
    analysis: AudioAnalysisReport;
    storyboard: Storyboard;
    visualBible: VisualBible;
    targetSceneSec?: [number, number];
  }): Promise<{ scenes: Scene[]; warnings: string[] }>;
}

interface VideoGenerationService {
  requestScene(input: {
    projectId: string; sceneId: string; revisionOf?: string;
    approvalId: string; providerHint?: { provider: string; model: string };
  }): Promise<{ jobId: string; estimate: CostEstimate }>;
  approveScene(sceneId: string, revisionId: string): Promise<void>;
  rejectScene(sceneId: string, revisionId: string, reason: string): Promise<void>;
}
```

### 13.5 `RenderService` e `ExportService`

```ts
interface RenderService {
  validate(timeline: Timeline, assets: MediaAsset[]): { ok: boolean; errors: string[]; warnings: string[] };
  start(input: { projectId: string; timelineId: string; revision: number;
                 preset: RenderPreset; approvalId?: string }): Promise<{ renderJobId: string }>;
  cancel(renderJobId: string): Promise<void>;
}

type RenderPreset = 'master-1080p' | 'master-4k' | 'preview-720p' | 'social-vertical' | 'audio-only';

interface ExportService {
  export(input: { projectId: string; assetId: string; format: 'mp4'|'wav'|'mp3'|'srt';
                  destination: string }): Promise<{ path: string; sha256: string; qa: QaReport }>;
}
```

### 13.6 `MediaQaService`

```ts
interface MediaQaService {
  inspect(asset: MediaAsset): Promise<QaReport>;
  compareToPlan(asset: MediaAsset, plan: { durationSec: number; codec: string; loudnessLufs?: number })
    : Promise<QaReport>;
}

interface QaReport {
  ok: boolean;
  checks: Array<{ name: string; ok: boolean; detail: string; severity: 'info'|'warn'|'block' }>;
  measured: { durationSec?: number; loudnessLufs?: number; truePeakDb?: number;
              width?: number; height?: number; fps?: number; blackRanges?: Array<[number, number]>;
              silenceRanges?: Array<[number, number]> };
}
```

### 13.7 Contrato de aprovação e custo

```ts
interface UserApprovalService {
  request(input: { projectId: string; scope: string[]; estimate: CostEstimate;
                   payload: unknown; ttlSec?: number }): Promise<{ approvalId: string; expiresAt: string }>;
  consume(approvalId: string, jobId: string, payloadHash: string, costUsd: number): Promise<boolean>;
  revoke(approvalId: string): Promise<void>;
}

interface CostLedger {
  record(entry: CostLedgerEntry): Promise<void>;
  summary(projectId: string, period: 'day'|'project'|'month'): Promise<CostSummary>;
  assertWithinBudget(projectId: string, estimateUsd: number): Promise<{ ok: boolean; reason?: string }>;
}
```

### 13.8 Eventos

```ts
type MediaJobEvent =
  | { type: 'job.created'|'job.started'|'job.progress'|'job.succeeded'|'job.failed'|'job.cancelled';
      jobId: string; projectId: string; state: MediaJobState; progress?: number;
      costUsd?: number; error?: ProviderError }
  | { type: 'asset.created'|'asset.trashed'; assetId: string; projectId: string; kind: string }
  | { type: 'approval.required'; projectId: string; estimate: CostEstimate; jobKind: string }
  | { type: 'budget.blocked'; projectId: string; reason: string };
```

Eventos são emitidos **depois** da persistência, nunca antes: a UI nunca mostra um estado que o disco não tem.
---

## 14. Fila de processamento

### 14.1 Máquina de estados

```mermaid
stateDiagram-v2
  [*] --> queued: create
  queued --> awaiting_approval: pago
  queued --> running: local/sem custo
  awaiting_approval --> queued: approval concedida
  awaiting_approval --> cancelled: recusada/expirada
  running --> succeeded: resultado normalizado + asset
  running --> retry_wait: erro retentável
  retry_wait --> queued: backoff
  running --> failed: erro não retentável ou tentativas esgotadas
  running --> cancelling: cancel()
  cancelling --> cancelled: confirmação do provedor
  cancelling --> succeeded: provedor já concluiu
  failed --> queued: retry manual
  succeeded --> [*]
  cancelled --> [*]
```

### 14.2 Regras de execução

| Regra | Valor inicial | Justificativa |
| --- | --- | --- |
| Concorrência global | 2 jobs | Evita saturar rede e disco em máquina de usuário |
| Concorrência por provedor | 1–3 (declarado no registry) | Respeita limite do fornecedor |
| Concorrência local (FFmpeg) | 1 | CPU/GPU compartilhada |
| Tentativas | 3 para erros retentáveis | 429/5xx/timeout |
| Backoff | 2 s, 8 s, 30 s + jitter | Evita rajada |
| Timeout de submit | 60 s | |
| Timeout de job | declarado por tipo (ex.: vídeo 20 min) | |
| Poll | 3 s inicial, até 15 s | Menos chamadas em jobs longos |
| Cancelamento | sinal + consulta de estado | Nunca assume cancelamento sem confirmação |

### 14.3 Recuperação após falha

1. No boot, `MediaJobService.resumePending()` lê jobs em `running`/`cancelling`/`retry_wait`.
2. Job com `externalId` é reconciliado por `poll`; se o provedor já concluiu, normaliza e persiste.
3. Job sem `externalId` volta para `queued` (submit não chegou a ser aceito).
4. Job preso em `running` além do timeout vai para `failed` com `code: timeout` e permite retry manual.
5. Assets em `tmp/` sem sidecar são removidos após 24 h; assets com binário mas sem sidecar são reparados a partir do hash, se possível.
6. Nenhum job é marcado como concluído sem asset verificado.

### 14.4 Idempotência

`create` aceita `idempotencyKey` opcional (hash do payload + escopo). Repetir a mesma chave devolve o job existente em vez de gastar de novo. Downloads usam o SHA-256 como chave: o mesmo arquivo não é baixado nem cobrado duas vezes por engano de retry.

### 14.5 Observabilidade

Cada job registra: `createdAt`, `startedAt`, `finishedAt`, duração por etapa, número de polls, custo estimado/real, código de erro e `requestId` do provedor. Logs são rotativos e **nunca** contêm chave, header de autorização ou URL assinada completa.

---

## 15. Controle de custos

### 15.1 Modelo

```mermaid
flowchart LR
  A["Pedido"] --> B["estimateCost"]
  B --> C{"Dentro do orçamento?"}
  C -->|não| D["Bloqueia + explica limite"]
  C -->|sim| E["UserApproval one-shot"]
  E --> F["Job"]
  F --> G["Custo real do provedor"]
  G --> H["CostLedger: estimado vs real"]
  H --> I{"≥80% do limite?"}
  I -->|sim| J["Alerta"]
  I -->|não| K["Segue"]
  H --> L{"≥100%?"}
  L -->|sim| M["Bloqueia novas submissões"]
```

### 15.2 Regras obrigatórias

| Regra | Comportamento |
| --- | --- |
| Limite por geração | `maxCostUsd` na aprovação; excedeu, novo pedido |
| Limite por projeto | `budget.limitUsd`; ao atingir, bloqueia |
| Limite diário | `dailyLimitUsd` global; ao atingir, bloqueia com reset à meia-noite local |
| Rerolls | Cada reroll é um novo job e um novo custo; contador visível |
| Confirmação | Diálogo mostra provedor, modelo, quantidade, unidade, custo e saldo restante |
| Alerta | 80% do limite gera aviso não bloqueante |
| Histórico | Ledger por projeto/dia/provedor, exportável |
| Comparação | UI mostra alternativas mais baratas antes de submeter |
| Falha | Erro do provedor não cobra (quando o provedor reembolsa) e é registrado como `actualUsd: 0` |
| Estimativa incerta | `confidence: estimated` exibe faixa e exige confirmação reforçada |

### 15.3 Nenhuma geração paga sem autorização

O `MediaJobService.start` chama `UserApprovalService.consume`. Sem aprovação válida, o job fica em `awaiting_approval` e **nada** é enviado ao provedor. A aprovação é vinculada a `payloadHash`; alterar prompt, duração ou modelo invalida.

### 15.4 Tabela de decisão de custo (exemplo real)

| Ação | Custo estimado | Alternativa mais barata | Economia |
| --- | --- | --- | --- |
| 12 × 10 s Gen-4.5 | US$ 14,40 | Gen-4 Turbo US$ 6,00 | 58% |
| 12 keyframes Gemini 3 Pro Image | US$ 1,61 | Imagen 4 US$ 0,48 | 70% |
| Música Eleven 3 min | US$ 0,45 | Lyria US$ 0,08 | 82% |
| Lip sync 60 s sync-3 | US$ 6,40 | lipsync-2 US$ 2,40 | 63% |

A UI deve oferecer essa comparação **antes** do submit, com o trade-off de qualidade declarado (não como equivalente).

---

## 16. Segurança

### 16.1 Modelo de ameaças (resumo)

| Ameaça | Vetor | Mitigação |
| --- | --- | --- |
| Vazamento de credencial | Log, sidecar, erro de provedor, renderer | Chave só no Main/`safeStorage`; redaction obrigatória; nunca em JSON de projeto |
| SSRF | URL de retorno do provedor, import por URL | Allowlist de host por provedor, HTTPS, bloqueio de IP privado/loopback/link-local, sem redirect fora da allowlist |
| Path traversal | Nome de arquivo, import, render | Resolução canônica sob raiz, rejeição de `..`, bloqueio de symlink/junction (já no `JsonStore`) |
| Execução arbitrária | FFmpeg, sidecar Python | Allowlist de ações, argumentos em array, sem shell, binário com hash, timeout, limite de saída |
| Consumo financeiro indevido | Loop de geração, reroll | Aprovação one-shot, limite diário/projeto, idempotência |
| Injeção de prompt em mídia | Letra/áudio com instruções | Conteúdo de mídia tratado como dado; nunca vira instrução de sistema |
| Arquivo malicioso | MP3/MP4/PDF | Probe em processo separado, limites de tamanho, sem parse nativo no Main, MIME + magic bytes |
| Corrupção de estado | Escrita concorrente | Dono único por arquivo, `JsonStore` atômico, lock por projeto |
| Perda de trabalho | Crash no meio do job | Fila persistida + reconciliação no boot |
| Uso indevido de imagem de pessoa | Referência de rosto | Consentimento registrado; bloqueio de pessoa real sem consentimento |

### 16.2 Regras de implementação

1. **Renderer nunca recebe credencial.** IPC só devolve `hasKey: true/false` e metadados públicos.
2. **Nenhuma URL do renderer é baixada.** Downloads usam URL devolvida pelo provedor e validação de host.
3. **Nenhum comando de shell.** `spawn(bin, args, {shell:false})` sempre; `args` montado por allowlist.
4. **Todo caminho é canônico** (`realpath`) e verificado dentro da raiz autorizada antes de abrir.
5. **Todo JSON é validado** por schema antes de escrever; versão desconhecida é rejeitada, não "corrigida".
6. **Redaction central.** Um módulo único remove `authorization`, `api-key`, `token`, `secret`, URLs assinadas e caminhos absolutos de log/erro.
7. **Janela confiável.** Handlers de mídia reutilizam a checagem de origem/janela já usada no IPC atual.
8. **Limites físicos.** Tamanho máximo por asset (ex.: 2 GB), por JSON (16 MB), por resposta HTTP, por saída de processo.
9. **Sem `eval`, sem `require` dinâmico** de caminho vindo de dados.
10. **Auditoria.** Toda submissão paga registra quem autorizou, quando, com qual payload e custo.

### 16.3 Privacidade

Áudio, letra e imagens do usuário são enviados a terceiros apenas quando o job é de geração e há aprovação explícita. A UI informa o provedor e o que será enviado. Retenção local é do usuário; o expurgo de órfãos exige confirmação. Nenhum conteúdo é usado para treinar modelo pela aplicação.

---

## 17. Biblioteca e armazenamento

### 17.1 Modelo de biblioteca

- **Um asset = um hash.** Conteúdo idêntico é deduplicado; metadados por projeto referenciam o mesmo binário.
- **Proveniência obrigatória.** Todo asset gerado sabe provedor, modelo, prompt, job, custo e licença.
- **Versionamento por revisão.** Regerar não apaga: cria novo asset + nova `SceneRevision`.
- **Biblioteca por projeto e global.** Filtro por tipo, tag, provedor, data, custo.
- **Busca** por nome, tag, prompt e hash curto.

### 17.2 Layout em disco

```text
<userData>/media/
  index/projects.json           # lista leve
  index/assets.json             # índice global (hash, kind, projectIds)
  projects/<id>/...             # documentos por projeto
  assets/<2>/<2>/<sha256>.<ext>
  assets/<2>/<2>/<sha256>.json
  thumbnails/<sha256>.jpg
  renders/<projectId>/<renderId>.mp4
  cache/waveforms/<sha256>.json
  tmp/
  trash/<entryId>/...
```

`index/assets.json` tem limite de tamanho; ao passar de 8 MB, é particionado por prefixo de projeto. Justificativa: manter o `JsonStore` dentro do seu limite de 16 MB sem introduzir banco (F-01).

### 17.3 Retenção e lixeira

| Classe | Retenção padrão | Configurável |
| --- | --- | --- |
| Assets de projeto ativo | indefinida | — |
| Assets não referenciados | 30 dias | sim |
| Renders de preview | 7 dias | sim |
| `tmp/` | 24 h | sim |
| Lixeira | 30 dias | sim |
| Logs de job | 90 dias | sim |

Reutiliza `ProjectTrashService` (E-07), com hash na restauração. Expurgo automático só ocorre com a política ativa e registra o que removeu.

### 17.4 Backup

Backup manual/agendado copia `projects/`, `index/` e sidecars (não os binários por padrão, para não explodir o tamanho), com manifesto de hashes. Restauração verifica hashes e marca assets ausentes como `missing` em vez de quebrar a biblioteca.

---

## 18. Timeline e renderização

### 18.1 Modelo temporal

- Tempo em segundos decimais, `fps` inteiro por timeline, `timebase` fixo.
- Clipes têm `startSec` (posição), `inSec`/`outSec` (recorte na fonte) e `enabled`.
- Sobreposição em trilha de vídeo exige transição explícita; sem transição, o clipe posterior cobre.
- Snap em beat, marcador, borda de clipe e grade de 1/fps.
- Undo/redo por comando, não por snapshot (permite histórico longo).

### 18.2 Pipeline de render

```mermaid
flowchart LR
  V["validate(timeline, assets)"] --> N["normalizar clipes<br/>fps/resolução/SAR"]
  N --> C["concat + transições"]
  C --> S["legendas (burn-in opcional)"]
  S --> A["mix de áudio + loudnorm"]
  A --> M["mux final"]
  M --> Q["QA: duração, codec, loudness, hash"]
  Q -->|ok| D["entrega"]
  Q -->|falha| E["erro com motivo técnico"]
```

### 18.3 Política de argumentos FFmpeg

| Regra | Implementação |
| --- | --- |
| Sem shell | `spawn(ffmpegPath, args, { shell: false })` |
| Filtros versionados | `filtergraph` definido no código por preset, com placeholders numéricos |
| Entrada validada | Só caminhos resolvidos pelo `MediaAssetStore` |
| Sem `-i` arbitrário | Lista de inputs montada pelo render, não pelo renderer |
| Sem `concat:` demuxer com arquivo do usuário | Concat por `filter_complex` com inputs explícitos |
| Limites | `-t` obrigatório, `-threads` limitado, timeout de processo |
| Saída | `tmp/` + hash + `rename` atômico |
| Auditoria | Argumentos registrados (sem caminho absoluto no log do usuário) |

### 18.4 Presets

| Preset | Vídeo | Áudio | Uso |
| --- | --- | --- | --- |
| `preview-720p` | H.264 CRF 28, 1280×720, 30 fps | AAC 128k | Revisão rápida |
| `master-1080p` | H.264 8 Mbps, 1920×1080, fps do projeto | AAC 320k | Entrega padrão |
| `master-4k` | H.265 25 Mbps, 3840×2160 | AAC 320k | Entrega premium |
| `social-vertical` | H.264 6 Mbps, 1080×1920, crop seguro | AAC 256k | Reels/Shorts |
| `audio-only` | — | WAV 48k/24-bit e MP3 320k | Distribuição musical |

### 18.5 Critérios de render válido

1. `validate` passou sem erro bloqueante.
2. Todas as cenas referenciadas existem e não estão `stale`.
3. Duração final = duração da timeline ±0,2 s.
4. Loudness integrado −14 LUFS ±1; true peak ≤ −1 dBTP.
5. Nenhum frame preto inesperado > 0,5 s.
6. Hash registrado no sidecar do render.
7. QA final `ok: true`; caso contrário, o render é marcado `failed` com motivo.
---

## 19. Matriz de requisitos

**Legenda de situação:** `OK` existe e funciona · `PAR` existe parcialmente · `CAT` catalogado/configurado, não executável · `AUS` ausente.

### 19.1 Matriz única (78 itens)

| ID | Funcionalidade | Situação atual | Decisão arquitetural | Serviço responsável | Dependências | Fase | Teste de aceitação |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A-01 | Composition root injeta serviços | OK | Reutilizar; registrar o Media Core no mesmo root | `composition.cjs` | — | 0 | Boot cria fachada de mídia sem erro e sem duplicar dono de estado |
| A-02 | Persistência JSON atômica + backup | OK | Reutilizar para documentos; assets binários em store separado | `json-store.cjs` | — | 0 | Escrita interrompida não corrompe; backup restaurável |
| A-03 | Histórico e sessões | OK | Reutilizar; correlacionar sessão ↔ projeto ↔ jobs | `history-store.cjs` | D-23 | 9 | Sessão reabre e mostra jobs do projeto |
| A-04 | Memória de projeto | OK | Reutilizar como memória de conversa; criar memória de produção estruturada | `project-memory.cjs` | B-03 | 4 | Briefing e decisões sobrevivem ao reinício |
| A-05 | Registro de agentes + `ORION Geral` | OK | Estender com papéis de produção (E-04) | `agent-registry.cjs` | E-04 | 4 | Agente antigo continua válido; novo papel valida schema |
| A-06 | Chat streaming com cancelamento | OK | Reutilizar como centro de controle | `chat-service.cjs` | D-26 | 9 | Comando de produção aparece no chat e cria job |
| A-07 | Credenciais de nuvem em `safeStorage` | OK | Reutilizar o mesmo mecanismo para chaves de mídia | `cloud-provider-service.cjs` | B-06 | 3 | Chave salva, nunca retorna ao renderer, teste de conexão funciona |
| A-08 | Runtime local supervisionado | OK | Reutilizar para sidecar Python/Whisper | `process-supervisor.cjs` | C-14 | 2 | Sidecar sobe, responde e é encerrado sem órfão |
| A-09 | Tool Manager com allowlist | OK | Estender com ações de mídia declarativas | `tool-manager/index.cjs` | E-06 | 1 | Ação não declarada é recusada e auditada |
| A-10 | Anexos validados | PAR | Generalizar tipos (E-03) | `attachment-service.cjs` | B-01 | 1 | MP3/WAV aceitos, tipo falso recusado |
| A-11 | Lixeira com hash | OK | Reutilizar com escopo de mídia (E-07) | `project-trash-service.cjs` | B-09 | 1 | Asset movido para lixeira e restaurado com hash igual |
| A-12 | Loja + detectores † | PAR | Consolidar na Fase 0; usar detecção para ffmpeg/GPU | `store/*` | — | 0 | Catálogo consistente; ffmpeg detectado como instalado/ausente |
| A-13 | Integridade de modelos † | PAR | Estender hash para assets de mídia | `model-integrity.cjs` | D-02 | 0 | Asset com hash divergente é bloqueado |
| A-14 | Shell com `contextBridge` | OK | Evoluir com views de mídia (E-02) | `pro-shell.js`, `preload.js` | B-07 | 9 | Workspace de mídia abre sem quebrar navegação existente |
| B-01 | Importação de áudio/vídeo | AUS | Novos tipos + probe + limites | `MediaAssetStore`, `attachment-service` | C-11 | 1 | MP3, WAV, FLAC, MP4 importados com metadados corretos |
| B-02 | Índice de biblioteca | AUS | Índices JSON particionados | `MediaAssetStore` | A-02 | 1 | 5.000 assets listados sem exceder limite |
| B-03 | Memória de produção | AUS | Documento estruturado por projeto | `MediaProjectService` | A-04 | 4 | Briefing, decisões e continuidade recuperados |
| B-04 | Handoff entre agentes | PAR | Artefatos tipados + profundidade 1 | orquestrador | D-25 | 4 | Agente não pode delegar em cadeia nem escrever sem permissão |
| B-05 | Ações de ferramentas de mídia | AUS | Allowlist declarativa (E-06) | `tool-manager` | C-11 | 1 | FFmpeg só executa ações declaradas, com args validados |
| B-06 | Credenciais de mídia | AUS | Escopo por fornecedor + teste | `MediaProviderRegistry` | A-07 | 3 | Chave por provedor, isolada e testável |
| B-07 | Views de mídia | AUS | Módulos separados na shell | `pro-shell.js` | E-02 | 9 | Nenhum arquivo de view > 1.200 linhas |
| B-08 | Registro IPC de mídia | AUS | `media-ipc.cjs` + validação | `MediaFacade` | E-01 | 0 | 15 canais registrados, payload inválido recusado |
| B-09 | Retenção de lixeira | AUS | Política configurável | `project-trash-service` | E-07 | 1 | Item expira conforme política e log registra |
| B-10 | Resolução de binários | PAR | Política de caminho + hash | `tool-manager` | A-09 | 1 | Binário fora da política é recusado |
| B-11 | Correlação histórico ↔ mídia | AUS | Referência por projeto/job | `history-store` | D-23 | 9 | Abrir conversa mostra jobs e custos associados |
| B-12 | Schema de configuração de mídia | AUS | `media-settings.schema.json` versionado | `MediaCore` | A-02 | 0 | Config inválida é rejeitada com mensagem clara |
| C-01 | MusicCreator API | AUS | Adaptador com generate/extend/remix/replace/status | `MusicGenerationService` | D-05 | 3 | Tarefa real concluída e asset persistido (com crédito autorizado) |
| C-02 | ElevenLabs Music | AUS | Adaptador `POST /v1/music` | idem | D-05 | 3 | Geração de 60 s concluída e custo real registrado |
| C-03 | Lyria 3.5 | AUS | Adaptador Gemini API | idem | D-05 | 3 | Faixa gerada e metadados coerentes |
| C-04 | Stable Audio 3.0 | AUS | Adaptador assíncrono + inpaint | idem | D-05 | 3 | Geração e transformação concluídas |
| C-05 | Runway Dev | AUS | Adaptador com créditos e versão de API | `VideoGenerationService` | D-05 | 6 | Cena de 10 s baixada, hash e QA ok |
| C-06 | Kling 4.0 | AUS | Adaptador com refs e duração 3–30 s | idem | D-05 | 6 | Cena com referência de personagem aceita |
| C-07 | Veo 3.1 | AUS | Adaptador com áudio nativo | idem | D-05 | 6 | Cena com áudio e duração correta |
| C-08 | Gemini/Imagen imagem | AUS | Adaptador de imagem | `ImageGenerationService` | D-05 | 5 | Keyframe 1K gerado e vinculado à cena |
| C-09 | OpenAI Images | AUS | Adaptador alternativo | idem | D-05 | 5 | Keyframe gerado e comparável |
| C-10 | sync.so | AUS | Adaptador de lip sync | `LipsyncService` | D-05 | 7 | 10 s sincronizados com desvio aceitável |
| C-11 | FFmpeg/FFprobe | CAT | Ações declarativas + probe | `RenderService`, `AudioAnalysis` | B-10 | 1 | Probe retorna streams corretos; transcode válido |
| C-12 | Whisper | AUS | Transcrição/alinhamento local | `LyricsService` | A-08 | 2 | Letra alinhada com timestamps estáveis |
| C-13 | Basic Pitch | AUS | Áudio→MIDI | `MidiService` | A-08 | 2 | MIDI gerado e reproduzível |
| C-14 | librosa sidecar | AUS | BPM/beats/tom/energia | `AudioAnalysisService` | A-08 | 2 | BPM correto em 3 fixtures; confiança exposta |
| D-01 | Bootstrap do Media Core | AUS | Instanciar no composition root | `media/index.cjs` | A-01 | 0 | Serviços criados uma vez, sem ciclo |
| D-02 | MediaAssetStore | AUS | Hash + sidecar + dedupe | — | A-02/A-13 | 1 | Mesmo arquivo importado duas vezes ocupa um binário |
| D-03 | MediaJobService | AUS | Fila persistente com retomada | — | D-02 | 0 | Job sobrevive a reinício e conclui |
| D-04 | MediaProviderRegistry | AUS | Catálogo de capacidades/preços | — | D-05 | 3 | Provedor sem capacidade é recusado |
| D-05 | Adaptador base + HTTP seguro | AUS | Contrato único, SSRF, timeout | — | — | 3 | Host fora da allowlist bloqueado |
| D-06 | AudioAnalysisService | AUS | Relatório com confiança e correção | — | C-11/C-14 | 2 | Seções e BPM com confiança; correção manual persiste |
| D-07 | LyricsService | AUS | Transcrição + alinhamento versionado | — | C-12 | 2 | Letra com timestamps e revisão |
| D-08 | MusicGenerationService | AUS | Brief → provedor → análise | — | D-03/D-04/D-06 | 3 | Faixa aprovada vinculada ao projeto |
| D-09 | MidiService | AUS | Áudio→MIDI e export | — | C-13 | 2 | MIDI exportado e reimportável |
| D-10 | StemSeparationService | AUS | Local e opcional | — | Demucs (licença) | 3 | Stems gerados somente se licença confirmada |
| D-11 | MasteringService | AUS | loudnorm + medição | — | C-11 | 3 | −14 LUFS ±1 e true peak ≤ −1 |
| D-12 | ImageGenerationService | AUS | Keyframes e referências | — | D-04 | 5 | Imagem com proveniência e custo |
| D-13 | StoryboardService | AUS | Storyboard versionado e aprovável | — | D-12/D-17 | 4 | Aprovação bloqueia alteração silenciosa |
| D-14 | ScenePlannerService | AUS | Cenas ancoradas em beat/seção | — | D-13/D-06 | 4 | Cada cena tem prompt, duração e âncora |
| D-15 | VideoGenerationService | AUS | Job por cena com revisão | — | D-03/D-04 | 6 | Regenerar cria revisão e preserva aprovada |
| D-16 | ConsistencyService | AUS | Referências canônicas e detecção de deriva | — | D-12/D-15 | 6 | Troca de figurino é sinalizada; cena fica `stale` |
| D-17 | LipsyncService | AUS | Job de sincronização | — | C-10 | 7 | Vídeo sincronizado aprovado |
| D-18 | TimelineService | AUS | Multipista não destrutiva | — | D-02 | 7 | Editar e desfazer sem perder assets |
| D-19 | RenderService | AUS | FFmpeg com filtros versionados | — | C-11 | 8 | Render 1080p válido e QA ok |
| D-20 | ExportService | AUS | Presets + hash + QA | — | D-19 | 8 | MP4/WAV/MP3 exportados e verificados |
| D-21 | CostLedger | AUS | Estimado vs real | — | D-03 | 2 | Soma do ledger confere com jobs |
| D-22 | UserApprovalService | AUS | Aprovação one-shot por custo/payload | — | D-21 | 2 | Sem aprovação não há submit; payload alterado invalida |
| D-23 | MediaProjectService | AUS | Ciclo de vida do projeto | — | D-02/D-18 | 0 | Projeto abre com estado coerente |
| D-24 | MediaQaService | AUS | Checks técnicos objetivos | — | C-11/C-12 | 5 | Arquivo inválido é bloqueado com motivo |
| D-25 | MediaEventBus | AUS | Eventos após persistência | — | A-06 | 0 | UI recebe progresso sem ler disco |
| D-26 | MediaFacade (IPC) | AUS | IPC tipado e validado | — | B-08/A-14 | 0 | Payload inválido recusado; nenhuma credencial exposta |
| E-01 | Extrair IPC por domínio | AUS | Refatorar `main.js` | `main.js` | — | 0 | Suíte passa; handlers existentes inalterados |
| E-02 | Extrair views da shell | AUS | Módulos `renderer/media/*` | `pro-shell.js` | — | 9 | Navegação atual intacta; views novas isoladas |
| E-03 | Generalizar anexos | PAR | Tipos de mídia sem quebrar contrato | `attachment-service` | — | 1 | Testes antigos passam; novos tipos aceitos |
| E-04 | Papéis no registro de agentes | PAR | Campos retrocompatíveis | `agent-registry` | — | 4 | Agente antigo carrega; papel novo validado |
| E-05 | Remover `D:\` do model-router | PAR | Injeção de configuração | `model-router.cjs` | — | 0 | Nenhum caminho absoluto hardcoded |
| E-06 | Ações em `registry.json` | PAR | Declarar ffmpeg/ffprobe | `registry.json` | — | 1 | Ação declarada executa; não declarada falha |
| E-07 | Lixeira com escopo e retenção | PAR | Reutilizar com política | `project-trash-service` | — | 1 | Retenção aplicada e reversível |
| F-01 | Banco relacional na Fase 0 | AUS | Não implementar | — | — | — | Reavaliação só com >10 mil jobs (ADR-07) |
| F-02 | Wrappers Suno/Udio | AUS | Não implementar | — | — | — | Provedor sem API oficial não aparece como integrável |
| F-03 | Download de serviço sem API | AUS | Não implementar | — | — | — | Nenhuma rota de scraping no código |
| F-04 | Essentia no núcleo | AUS | Não implementar | — | — | — | Nenhuma dependência AGPL no pacote |
| F-05 | Modelo próprio / render farm | AUS | Não implementar | — | — | — | Nenhum treinamento ou cluster no escopo |

### 19.2 Reconciliação de contagem

| Classe | Itens | IDs | Fases cobertas |
| --- | --- | --- | --- |
| A | 14 | A-01…A-14 | 0,1,2,3,4,9 |
| B | 12 | B-01…B-12 | 0,1,2,3,4,6,9 |
| C | 14 | C-01…C-14 | 1,2,3,5,6,7 |
| D | 26 | D-01…D-26 | 0,1,2,3,4,5,6,7,8 |
| E | 7 | E-01…E-07 | 0,1,4,9 |
| F | 5 | F-01…F-05 | — (descartados) |
| **Total** | **78** | — | — |

Percentuais: 42,3% reutilizam código (33/78); 51,3% são novos (40/78); 6,4% descartados (5/78). Sobre os 73 implementáveis, 45,2% de reutilização. Nenhum item da matriz fica sem fase, exceto os cinco descartados — que permanecem na matriz justamente para registrar a decisão.

### 19.3 Coerência fase ↔ requisito

| Fase | Requisitos | Observação |
| --- | --- | --- |
| 0 | A-01, A-02, A-12, A-13, B-08, B-12, D-01, D-03, D-23, D-25, D-26, E-01, E-05 | Fundação sem custo e sem mídia |
| 1 | A-09, A-10, A-11, B-01, B-02, B-05, B-09, B-10, C-11, D-02, E-03, E-06, E-07 | Importação e biblioteca |
| 2 | A-08, C-12, C-13, C-14, D-06, D-07, D-09, D-21, D-22 | Análise e controle de custo (sem gasto) |
| 3 | A-07, B-06, C-01…C-04, D-04, D-05, D-08, D-10, D-11 | Primeira geração musical |
| 4 | A-04, A-05, B-03, B-04, D-13, D-14, E-04 | Direção e storyboard |
| 5 | C-08, C-09, D-12, D-24 | Imagem/referências e QA |
| 6 | C-05, C-06, C-07, D-15, D-16 | Vídeo por cena |
| 7 | C-10, D-17, D-18 | Sync, lip sync, timeline |
| 8 | D-19, D-20 | Render e exportação |
| 9 | A-03, A-06, A-14, B-07, B-11, E-02 | Integração e acabamento |

---

## 20. Plano de implementação

### 20.1 Ajuste da sequência (justificado)

A ordem master propõe 8 fases (0–8). O repositório já fixou 10 fases (0–9), separando **importação/biblioteca** da fundação e colocando **integração com o chat** ao final. Mantido o plano do repositório porque: (i) fundação sem importação não é demonstrável ao usuário; (ii) importar e reabrir um projeto é o menor teste real de que o Media Core funciona; (iii) integrar o chat antes de existir fila confiável criaria a ilusão de produto pronto. O mapeamento com a ordem master: 0→0, 1→0/1, 2→1, 3→2, 4→3, 5→4, 6→5, 7→6/7, 8→7/8, 9→8.

Cada fase só começa com a anterior validada. Cada fase paga tem **gate de autorização independente**.

### 20.2 Fase 0 — Fundação e contratos

| Item | Conteúdo |
| --- | --- |
| Objetivo | Fixar propriedade, schemas e invariantes antes de importar qualquer arquivo |
| Componentes | D-01, D-03, D-23, D-25, D-26, B-08, B-12 + consolidar A-12/A-13 |
| Reaproveitados | `composition.cjs`, `json-store.cjs`, `preload.js`, `main.js` (registro), `model-integrity.cjs` † |
| Novos | `services/media/{index,media-facade,media-job-service,media-project-service,media-event-bus}.cjs`, `schemas/*.json`, `media-ipc.cjs` |
| Dependências | Nenhuma externa; nenhuma conta |
| Riscos | Duplicar dono de estado; canais IPC abertos demais; migração de schema |
| Testes | Payload inválido, schema desconhecido, traversal/symlink, escrita atômica, job sobrevive a reinício, canal não expõe segredo |
| Critérios | 100% dos schemas validados; fachada registrada; job persiste e retoma; nenhum asset ainda necessário |
| Resultado | Projeto de mídia criável com estado vazio, fila funcional e eventos na UI |
| Rollback | Remover registro do Media Core do composition root; nenhum dado de usuário é tocado |

### 20.3 Fase 1 — Importação e biblioteca

| Item | Conteúdo |
| --- | --- |
| Objetivo | Importar áudio/vídeo/imagem, reabrir projeto e exportar asset |
| Componentes | D-02, B-01, B-02, B-05, B-09, B-10, C-11, E-03, E-06, E-07, A-09, A-10, A-11 |
| Reaproveitados | `attachment-service`, `tool-manager`, `project-trash-service`, `json-store` |
| Novos | `media-asset-store.cjs`, `tools/ffmpeg-actions.json`, detector de binário, thumbnail |
| Dependências | FFmpeg/FFprobe disponíveis (detector da loja) |
| Riscos | Arquivo grande, disco cheio, MIME falso, symlink, perda do original |
| Testes | MP3/WAV/FLAC/MP4; truncado; extensão enganosa; > limite; permissão negada; dedupe; hash antes/depois; original intacto |
| Critérios | Arquivo importado com hash e metadados; projeto reabre sem a conversa; lixeira restaura com hash igual |
| Resultado | Biblioteca real com assets verificados |
| Rollback | Assets ficam órfãos na quarentena; nenhum arquivo do usuário é apagado |

### 20.4 Fase 2 — Análise de áudio e letra

| Item | Conteúdo |
| --- | --- |
| Objetivo | Produzir `AudioAnalysisReport` e letra alinhada para qualquer faixa |
| Componentes | D-06, D-07, D-09, D-21, D-22, C-12, C-13, C-14, A-08 |
| Reaproveitados | `process-supervisor` (sidecar), `assignment` de executáveis |
| Novos | sidecar Python (librosa), integração Whisper, `audio-analysis-service.cjs`, `lyrics-service.cjs` |
| Dependências | Python + wheel local; modelo Whisper |
| Riscos | BPM ambíguo; seções erradas; drift de timestamp; CPU lenta |
| Testes | Silêncio, ruído, faixa curta, half/double time, 44,1/48 kHz, mono/estéreo, confiança baixa, repetibilidade |
| Critérios | BPM e seções com origem e confiança; correção manual persiste; análise incerta não bloqueia o fluxo |
| Resultado | Música "entendida" e visualizável |
| Rollback | Desligar sidecar; manter apenas BPM por FFmpeg como fallback |

### 20.5 Fase 3 — Primeira geração musical real

| Item | Conteúdo |
| --- | --- |
| Objetivo | Gerar uma música real via **um** adaptador, com autorização e custo registrado |
| Componentes | D-04, D-05, D-08, C-01…C-04, A-07, B-06, D-10, D-11 |
| Reaproveitados | `safeStorage`, provider service (padrão de credencial), tool-manager |
| Novos | adaptadores de música, registry, HTTP seguro, music-generation-service |
| Dependências | **Conta e crédito no provedor** (gate humano) |
| Riscos | Custo inesperado; contrato instável; reembolso ausente; licença |
| Testes | Simulado (mock HTTP) obrigatório; real único com orçamento mínimo; erro 401/429/500; cancelamento; download; hash |
| Critérios | Faixa real armazenada, custo real registrado, aprovação exigida, sem chave no renderer |
| Resultado | Primeira música produzida pelo ORION |
| Rollback | `status: disabled` no registry; jobs pendentes cancelados; nenhum dado perdido |

### 20.6 Fase 4 — Direção criativa e storyboard

| Item | Conteúdo |
| --- | --- |
| Objetivo | Transformar música em conceito, roteiro, bíblia visual e storyboard aprovável |
| Componentes | D-13, D-14, B-03, B-04, E-04, A-04, A-05 |
| Reaproveitados | registro de agentes, memória de projeto, chat |
| Novos | papéis de produção, `storyboard-service`, `scene-planner-service`, schemas |
| Dependências | Fase 2 concluída (análise) |
| Riscos | Storyboard genérico; inconsistência entre cenas; excesso de cenas |
| Testes | Briefing vazio; música sem batida clara; 20 cenas; aprovação e `stale`; handoff inválido |
| Critérios | Cada cena com prompt, personagem, cenário, duração e âncora; aprovação versionada |
| Resultado | Storyboard completo e editável, sem gasto de vídeo |
| Rollback | Manter storyboard em `draft`; nenhum job criado |

### 20.7 Fase 5 — Imagem e referências

| Item | Conteúdo |
| --- | --- |
| Objetivo | Gerar keyframes e referências canônicas de personagem/cenário |
| Componentes | D-12, D-24, C-08, C-09 |
| Reaproveitados | registry, job, ledger, asset store |
| Novos | adaptadores de imagem, consistency-service (primeira versão) |
| Dependências | Fase 3/4 |
| Riscos | Rosto inconsistente; custo por reroll; direito de imagem |
| Testes | Keyframe por cena; regeneração; referência de personagem; consentimento; QA de imagem |
| Critérios | Referência canônica aprovada; toda cena aponta para uma versão da bíblia |
| Resultado | Storyboard visual com personagens estáveis |
| Rollback | Cenas voltam a `sem keyframe`; assets permanecem |

### 20.8 Fase 6 — Vídeo por cena

| Item | Conteúdo |
| --- | --- |
| Objetivo | Gerar cenas individuais com provedor adequado e revisão versionada |
| Componentes | D-15, D-16, C-05, C-06, C-07 |
| Reaproveitados | job, ledger, approval, asset store, QA |
| Novos | adaptadores de vídeo, scene revision, detecção de deriva |
| Dependências | Fase 5 |
| Riscos | Custo alto; fila longa; cancelamento sem reembolso; deriva visual |
| Testes | Cena única real; reroll; troca de provedor; timeout; cancelamento; revisão preservada |
| Critérios | Cena aprovada imutável; regenerar cria revisão; custo por cena visível |
| Resultado | Cenas de vídeo aprovadas por projeto |
| Rollback | Cenas revertidas à revisão aprovada; jobs cancelados registrados |

### 20.9 Fase 7 — Sincronização e timeline

| Item | Conteúdo |
| --- | --- |
| Objetivo | Montar o clipe com cortes na música, legendas e lip sync |
| Componentes | D-17, D-18, C-10, SyncPlanner |
| Reaproveitados | análise, assets, storyboard |
| Novos | timeline-service, sync-planner, editor UI, lipsync adapter |
| Dependências | Fases 2, 6 |
| Riscos | Desalinhamento; drift; edição destrutiva; complexidade de UI |
| Testes | Snap em beat; corte em seção; legenda; undo/redo; projeto grande; lip sync 10 s |
| Critérios | Timeline reproduzível; desvio ≤ 80 ms; nenhuma edição altera asset original |
| Resultado | Clipe montado e revisável no editor |
| Rollback | Timeline anterior preservada por revisão |

### 20.10 Fase 8 — Renderização e exportação

| Item | Conteúdo |
| --- | --- |
| Objetivo | Renderizar e exportar com qualidade verificada |
| Componentes | D-19, D-20 |
| Reaproveitados | tool-manager, QA, asset store |
| Novos | render-service, export-service, presets, filtergraphs |
| Dependências | Fase 7 |
| Riscos | FFmpeg ausente/incompatível; codec; tempo; arquivo corrompido |
| Testes | 1080p; 720p preview; vertical; audio-only; cancelamento; QA de loudness/duração; hash |
| Critérios | Render válido, QA `ok`, arquivo reproduzível em player externo |
| Resultado | MP4 entregável |
| Rollback | Render anterior mantido; novo render descartado |

### 20.11 Fase 9 — Integração com chat e acabamento

| Item | Conteúdo |
| --- | --- |
| Objetivo | Comandar toda a produção pelo chat, com painéis e histórico |
| Componentes | A-03, A-06, A-14, B-07, B-11, E-02 |
| Reaproveitados | chat, histórico, shell |
| Novos | comandos de produção, views de mídia, correlação sessão↔projeto |
| Dependências | Fases 0–8 |
| Riscos | Regressão na shell; confusão de comandos; latência de UI |
| Testes | Comando cria job; progresso na UI; retomar conversa; navegação completa; teclado/foco |
| Critérios | Produção inteira comandável pelo chat; nenhuma view acima de 1.200 linhas; acessibilidade mínima AA |
| Resultado | Estúdio integrado ao produto |
| Rollback | Desabilitar workspace de mídia sem afetar chat |
---

## 21. Testes e critérios de aceitação

### 21.1 Separação obrigatória

| Tipo | Definição | Prova |
| --- | --- | --- |
| **Simulado** | Fornecedor substituído por mock HTTP local | Prova contrato, erro, retry, normalização. **Não** prova geração real |
| **Real sem crédito** | Importação, análise, timeline, render local | Prova o pipeline local de ponta a ponta |
| **Real com crédito** | Chamada paga a fornecedor | Prova capacidade do fornecedor; exige autorização e orçamento |

Uma API simulada **nunca** pode ser apresentada como prova de geração real. Em relatório, cada teste declara o tipo.

### 21.2 Resultado da suíte existente nesta análise

Comando: `node --test "05-APLICACAO/tests/*.test.cjs"` — **64/64 aprovados** (7 arquivos). Cobre: ciclo de vida e segurança de provedores de nuvem (14), consentimento local-first (7), integridade de modelos (13), busca de histórico (5), alerta de modelo (5), análise da loja (5), fundação da loja (15).

`node scripts/verify-runtime.mjs` † — exit 0, com 3 avisos esperados de artefatos offline (llama-server, node_modules do MCP, GGUFs). Nada disso valida mídia, porque mídia não existe.

### 21.3 Testes por área (a implementar)

| Área | Casos mínimos | Tipo | Custo |
| --- | --- | --- | --- |
| Importação MP3/WAV | 4 fixtures + truncado + MIME falso + > limite | Real sem crédito | 0 |
| Importação MP4 | container válido, codec exótico, sem áudio | Real sem crédito | 0 |
| Análise de áudio | BPM 90/120/128; half/double; sem batida; mono | Real sem crédito | 0 |
| Letra/alinhamento | instrumentral, vocal, idioma, drift | Real sem crédito | 0 |
| Geração musical | mock de contrato + 1 real por provedor piloto | Simulado + real | US$ 0,08–0,75 |
| Estado do provedor | queued/running/succeeded/failed/timeout | Simulado | 0 |
| Download | URL válida, host proibido, 404, arquivo grande | Simulado | 0 |
| Armazenamento | hash, dedupe, sidecar, restauração | Real sem crédito | 0 |
| Imagem | keyframe, referência, regeneração | Simulado + real | US$ 0,02–0,24/img |
| Cena de vídeo | 5 s e 10 s, ref, reroll, cancelamento | Simulado + real | US$ 0,25–4,00 |
| Consistência | mesmo personagem em 3 cenas; troca de figurino | Real com crédito | varia |
| Sincronização | corte em beat; letra atravessando corte | Real sem crédito | 0 |
| Timeline | inserir/remover/dividir/undo; 100 clipes | Real sem crédito | 0 |
| Render | 1080p, 720p, vertical, audio-only | Real sem crédito | 0 |
| Exportação | MP4 reproduzível, WAV/MP3, SRT | Real sem crédito | 0 |
| Cancelamento | job em running; job concluído | Simulado | 0 |
| Recuperação | crash no submit, no poll, no download | Simulado | 0 |
| Custos | limite diário, limite projeto, aprovação expirada, payload alterado | Simulado | 0 |
| Credenciais | chave nunca no renderer/log/JSON; redaction | Real sem crédito | 0 |
| Agentes | handoff inválido, permissão negada, profundidade | Simulado | 0 |
| Segurança | traversal, symlink, SSRF, argumento malicioso | Real sem crédito | 0 |

### 21.4 Testes que exigem autorização e orçamento

| Teste | Orçamento sugerido | Por quê |
| --- | --- | --- |
| Primeira música real | ≤ US$ 1,00 | Prova contrato e licença na prática |
| Primeira imagem real | ≤ US$ 0,50 | Prova keyframe e consistência |
| Primeira cena real | ≤ US$ 2,00 | Prova vídeo, download e QA |
| Lip sync real (10 s) | ≤ US$ 1,50 | Prova sincronização |
| Produção completa (3 min) | ≤ US$ 40,00 | Prova o fluxo inteiro |

Nenhum desses testes foi executado nesta missão.

### 21.5 Testes de contrato (obrigatórios antes de qualquer provedor `piloted`)

1. `estimateCost` não faz chamada paga.
2. `submit` sem `approvalId` falha antes da rede.
3. Erro 401/429/500 mapeia para `ProviderError` correto e `retryable` coerente.
4. `poll` de job inexistente retorna `failed`, não exceção não tratada.
5. `cancel` de job concluído não altera o resultado.
6. `normalizeResult` rejeita URL fora da allowlist.
7. Resultado com duração/tamanho divergente do pedido gera warning e QA.
8. Custo real ausente no retorno é marcado `actualUsd: null` + warning (nunca estimado como real).

### 21.6 Testes de recuperação

| Cenário | Esperado |
| --- | --- |
| Queda após `submit`, antes de persistir `externalId` | Job volta a `queued`; idempotência evita cobrança dupla quando possível |
| Queda durante `poll` | Job retoma e reconcilia |
| Queda durante download | `tmp/` limpo após 24 h; job pode ser retentado sem novo custo |
| Queda durante render | Render marcado `failed`; timeline intacta |
| Disco cheio | Job falha com código claro; nenhum asset parcial publicado |
| Dois jobs no mesmo asset | Lock por asset; segundo espera ou reutiliza |

### 21.7 Critérios de aceitação por entrega

Uma entrega só é aceita quando: (1) testes da fase passam; (2) nenhum teste anterior regride; (3) nenhum segredo aparece em log/diff; (4) documentação da fase atualizada; (5) limites de custo respeitados; (6) nenhum arquivo do usuário alterado sem confirmação; (7) rollback descrito e viável.

### 21.8 O que **não** será aceito como prova

- Mock passando como geração real.
- Print de UI sem arquivo correspondente.
- "Compila" apresentado como "funciona".
- Estimativa apresentada como custo real.
- Métrica de qualidade sem fixture e sem método.
- Teste manual único apresentado como cobertura.

### 21.9 Validação documental desta entrega

Executada por script local: verifica que o documento existe, que todas as 25 seções obrigatórias estão presentes, que a matriz tem 78 linhas de requisito, que as contagens A–F fecham em 78, que não há tabela com número de colunas inconsistente e que todos os caminhos de arquivo citados existem no repositório (ou estão marcados com †). Resultado na seção de entrega do relatório final.

---

## 22. Riscos e limitações

### 22.1 Riscos técnicos

| # | Risco | Prob. | Impacto | Mitigação |
| --- | --- | --- | --- | --- |
| R-01 | Contrato de provedor muda sem aviso | Alta | Alto | Versão explícita, teste de contrato por release, `status: degraded` |
| R-02 | Custo real diverge do estimado | Média | Alto | Ledger com real do provedor; alerta; limite diário |
| R-03 | Deriva visual entre cenas | Alta | Alto | VisualBible + referências canônicas + QA por cena |
| R-04 | Fila trava em job órfão | Média | Médio | Timeout, reconciliação no boot, retry manual |
| R-05 | FFmpeg indisponível/incompatível | Média | Alto | Detector na Fase 1; binário empacotado; versão verificada |
| R-06 | Render longo bloqueia a máquina | Média | Médio | Concorrência 1, `-threads` limitado, progresso e cancelamento |
| R-07 | Corrupção de asset | Baixa | Alto | Escrita atômica + hash + verificação na leitura |
| R-08 | Vazamento de credencial | Baixa | Crítico | Main-only, `safeStorage`, redaction, teste dedicado |
| R-09 | Análise erra BPM/seção | Média | Médio | Confiança + correção manual + não bloquear |
| R-10 | UI regride com novas views | Média | Médio | Views isoladas, testes de navegação, limites de arquivo |
| R-11 | Licença de modelo impede uso comercial | Média | Alto | Só integrar licença confirmada; Demucs bloqueado até confirmação |
| R-12 | Sem GPU, motor local inviável | Alta | Baixo | Local é opcional; API é o caminho padrão |

### 22.2 Riscos de produto e jurídicos

| # | Risco | Mitigação |
| --- | --- | --- |
| R-13 | Conteúdo gerado viola direito de terceiro | Termos do provedor, filtro de prompt, revisão humana, registro de proveniência |
| R-14 | Uso de imagem de pessoa real | Consentimento explícito registrado; bloqueio padrão |
| R-15 | Letra com conteúdo protegido | Validação e aviso; não reproduzir letra de terceiros |
| R-16 | Expectativa de "grátis/ilimitado" | UI sempre mostra custo e limites; nenhum texto promete ilimitado |
| R-17 | Dependência de um único fornecedor | Registry multi-provedor desde a Fase 3 |

### 22.3 Limitações desta análise

1. Nenhuma geração real foi executada; nenhum crédito consumido.
2. Nenhuma UI foi renderizada (sem Electron); nenhuma captura de tela.
3. Nenhum teste em Windows, GPU ou `winget`.
4. Preços são de lista e mudam; a data de consulta está registrada.
5. Contratos de API podem ter detalhes não cobertos pela documentação pública (ex.: limites por conta, fila, política de reembolso).
6. A Buzzy foi analisada apenas como referência funcional pública; nenhuma API interna foi presumida.
7. O comportamento de modelos em produção (qualidade, aderência, consistência) não pode ser afirmado sem teste pago.

---

## 23. Decisões arquiteturais

| ADR | Decisão | Justificativa | Consequência |
| --- | --- | --- | --- |
| ADR-01 | Preservar Electron/CommonJS e composition root | Menor risco; contratos já validados | Media Core entra como serviços no root |
| ADR-02 | Media Core fora do núcleo de chat | Isola falha, custo e credencial | Chat apenas orquestra |
| ADR-03 | IPC explícito por canal, sem API genérica | Superfície auditável | Mais canais, menos risco |
| ADR-04 | Jobs persistidos antes de qualquer rede | Retomada e auditoria | Complexidade de fila assumida |
| ADR-05 | Aprovação one-shot vinculada a payload+custo | Impede gasto não autorizado e troca silenciosa | Fluxo com dois passos |
| ADR-06 | Assets imutáveis por hash | Integridade e dedupe | Nada é sobrescrito |
| ADR-07 | JSON particionado em vez de banco relacional | Volume atual, zero driver nativo | Reavaliar com >10 mil jobs ativos |
| ADR-08 | Adaptadores com capacidades, não marcas | Troca de fornecedor sem refatorar | Registry obrigatório |
| ADR-09 | Cena aprovada imutável + revisões | Consistência e histórico | Mais assets, mais clareza |
| ADR-10 | Render por filtergraph versionado | Sem shell livre, reprodutível | Menos flexibilidade criativa imediata |
| ADR-11 | Local é opcional, API é padrão | Funciona sem GPU | Custo recorrente assumido |
| ADR-12 | Reutilizar lixeira, histórico e credenciais existentes | Não duplicar dono de estado | Menos código novo |
| ADR-13 | 10 fases em vez de 8 | Importação demonstrável e chat ao final | Duas fases a mais, risco menor |
| ADR-14 | Sidecar Python em vez de nativo | Ecossistema de áudio maduro | Um processo extra para supervisionar |

---

## 24. Pendências

| ID | Pendência | Bloqueia | Como resolver |
| --- | --- | --- | --- |
| P-01 | Validar UI e fluxos no Windows real | Fase 9 e qualquer release | Executar em máquina Windows com Electron |
| P-02 | Versionar DOC-1 e DOC-2 no repositório | Rastreabilidade histórica | Commitar em `docs/auditorias/` |
| P-03 | Confirmar licença dos pesos do Demucs | D-10 | Consultar termos oficiais; se incerto, manter desativado |
| P-04 | Confirmar uso comercial da API MusicCreator | C-01 | Ler termos da API e, se necessário, contato comercial |
| P-05 | Confirmar termos de uso comercial ElevenLabs por plano | C-02 | Music terms oficiais |
| P-06 | Validar contrato real de Kling (cancelamento, reembolso) | C-06 | Teste de contrato com conta autorizada |
| P-07 | Escolher provedor de vídeo piloto após teste pago | Fase 6 | Comparar Gen-4 Turbo × Kling 4.0 × Veo 3.1 Fast |
| P-08 | Definir política de consentimento de imagem | Fase 5 | Documento jurídico/produto |
| P-09 | Confirmar disponibilidade de FFmpeg/FFprobe no pacote Windows | Fase 1 | Detector + build |
| P-10 | Definir retenção padrão com o usuário | Fase 1 | Configuração inicial documentada |
| P-11 | Implementar e validar QA de lip sync | Fase 7 | Métrica auxiliar + aceite humano |
| P-12 | Medir qualidade real dos modelos | Fase 6 | Protocolo com mesmas cenas em 3 provedores |

---

## 25. Parecer final e pacote de revisão

### 25.1 Parecer

**Apto, com condições.** O ORION IA tem a base correta para se tornar um estúdio de produção musical e audiovisual: composição de serviços clara, persistência íntegra, IPC fechado e uma UI que pode crescer sem ser reconstruída. O que falta não é "um gerador": é um subsistema de mídia com fila, orçamento, versionamento e verificação. A arquitetura proposta entrega exatamente isso, em fases que começam sem GPU e sem custo.

Riscos residuais concentram-se em três pontos: custo de API, consistência visual e estabilidade de contratos de terceiros. Todos têm mitigação explícita e gate humano. Nenhum impede o início.

**Recomendação:** aprovar a arquitetura e autorizar **apenas a Fase 0**, sem conta, sem crédito e sem instalar nada. A Fase 1 (importação) é o primeiro resultado demonstrável e deve ser o próximo gate.

### 25.2 Pacote para o segundo agente revisor

**Como revisar:**

1. Ler este documento e os sete normativos de 0.3.
2. Verificar no código os fatos citados: `composition.cjs`, `main.js` (105 handlers), `attachment-service.cjs` (whitelist), `json-store.cjs` (atomicidade), `registry.json` (ffmpeg sem ação), `agent-registry.cjs` (1 agente).
3. Conferir a matriz (19.1) contra as classes A–F e as fases (19.2, 19.3).
4. Conferir preços nas URLs de 10.6 e a data de consulta.
5. Procurar contradições entre este documento e os normativos.

**Perguntas de revisão (responder cada uma):**

1. A separação agente × serviço determinístico está respeitada em todos os fluxos?
2. Existe algum ponto em que o renderer receba credencial ou caminho arbitrário?
3. A fila garante que nenhum job pago começa sem aprovação válida?
4. A regeneração de cena preserva a revisão aprovada em todos os caminhos?
5. O custo estimado é distinguível do real em toda a UI e no ledger?
6. O plano de fases permite demonstrar valor antes de gastar dinheiro?
7. Algum requisito ficou sem serviço, fase ou teste?
8. Alguma capacidade foi atribuída a uma API sem evidência oficial?
9. As licenças de modelos e ferramentas estão classificadas corretamente?
10. O rollback de cada fase é realmente viável sem perda de dados?

**Critério de aprovação do revisor:** nenhuma resposta "não" sem justificativa registrada; divergências devem indicar seção e correção proposta.

**Formato de devolução:** lista numerada, por seção, com severidade (`bloqueante`, `relevante`, `cosmético`) e decisão sugerida.

### 25.3 Próximo passo autorizável

Fase 0 apenas: schemas, fachada, fila com retomada, projetos e eventos — sem importar mídia, sem provedor, sem custo. Ao final, apresentar: canais registrados, testes executados, comportamento de retomada e diff completo. Nenhuma implementação de Fase 1+ sem autorização expressa após revisão.

---

## Anexo A — Glossário

| Termo | Significado |
| --- | --- |
| Asset | Arquivo de mídia imutável identificado por SHA-256 |
| Job | Unidade de trabalho persistida, com estado, tentativas, custo e artefatos |
| Revisão | Versão de uma cena ou documento; nunca sobrescreve |
| VisualBible | Contrato de consistência visual do projeto |
| Storyboard | Sequência aprovada de cenas com prompt, duração e âncora |
| SyncPlanner | Componente que alinha música, cena e letra |
| Aprovação one-shot | Autorização vinculada a payload e custo, válida uma vez |
| Proveniência | Registro de origem de um asset (provedor, modelo, prompt, custo, licença) |
| Piloto | Provedor testado com sucesso, ainda não em uso pleno |
| Stale | Artefato invalidado por mudança em documento do qual depende |

## Anexo B — Fontes consultadas (2026-12-06)

| Fonte | Uso |
| --- | --- |
| ElevenLabs API pricing e Music docs | Preço por minuto, limite de 5 min, depreciação do `music_v1` |
| Google Gemini API pricing e Lyria docs | `lyria-3.5`, US$ 0,08/música, duração e saída |
| Stability API reference e pricing | Stable Audio 3.0, 8 créditos, ~6 min, assíncrono |
| MusicCreator open-api e docs | Base `openapi/v1`, Bearer, preços, operações |
| Runway Dev pricing e models | `gen4_turbo`, `gen4.5`, `veo3.1`, Kling via Runway, crédito = US$ 0,01 |
| Runway learn (Kling 4.0) | Faixas 720p/1080p/4K |
| Gemini/Vertex e OpenAI pricing | Custos por imagem |
| sync.so billing e API reference | Faixas de lip sync, `sync-3`, `lipsync-2` |
| ACE-Step 1.5 (GitHub) | MIT, VRAM, duração, desempenho |
| Documentação interna do repositório | Fatos do código e decisões anteriores |

## Anexo C — Histórico deste documento

| Versão | Data | Mudança |
| --- | --- | --- |
| 1.0.0 | 2026-12-06 | Índice documental consolidado (PR #10) |
| 2.0.0 | 2026-12-06 | Conteúdo consolidado completo: 25 seções, 78 requisitos, 10 fases, contratos, custos datados, riscos, ADRs e pacote de revisão |
