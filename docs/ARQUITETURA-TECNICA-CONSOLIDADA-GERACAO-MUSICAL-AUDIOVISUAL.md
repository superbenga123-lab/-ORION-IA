# ARQUITETURA TÉCNICA CONSOLIDADA — GERAÇÃO MUSICAL E AUDIOVISUAL

**Projeto:** ORION IA
**Arquivo:** `docs/ARQUITETURA-TECNICA-CONSOLIDADA-GERACAO-MUSICAL-AUDIOVISUAL.md`
**Status:** Rascunho consolidado — gerado a partir da arquitetura existente do ORION IA
**Referência de base:** `main` @ `2440a5dc39430e64b06c6dbb18a2fe6b8a442b8a` (merge PR #8)
**Data de consolidação:** 2026-12-06
**Natureza da entrega:** Exclusivamente documental. Nenhum código de execução, configuração, banco de dados, dependência, instalador, serviço ou interface foi alterado.

---

## 1. Objetivo e Escopo

Este documento consolida a arquitetura técnica proposta para a capacidade de **geração musical e audiovisual** no ORION IA, integrando-a aos padrões já estabelecidos pelo produto:

- Electron CommonJS (Main/Preload/Composition Root) como runtime ativo;
- Serviços CJS em `05-APLICACAO/services/`;
- Provedores de nuvem registrados em `cloud-provider-service.cjs` com consentimento por sessão;
- Runtime local (`llama.cpp`/GGUF) em CPU-only nesta configuração;
- Orquestração multiagente (`specialist-orchestrator`, `multiagent-coordinator`, `adaptive-planning-engine`, `decision-engine`, `context-evaluator`);
- Persistência via `json-store`, `history-store`, `project-memory`;
- Acesso a ferramentas via `tool-broker`/`tool-intelligence` e MCP filesystem;
- Política de segurança, isolamento de workspace e consentimento remoto (Etapa F1).

O escopo cobre: geração de música (faixas, stems, letras, variantes), geração audiovisual (vídeo curto, trilha sonora sincronizada, clipes), mixagem/masterização assistida e exportação de artefatos. Não cobre edição não-linear profissional, DAW completa nem renderização 3D em tempo real.

### 1.1 Fora de escopo

- Alteração do runtime Electron ativo ou migração para Kernel TS.
- Ativação de REIA.
- Homologação Windows/GPU/safeStorage (permanece bloqueada até gate pré-Windows).
- Provedores não expostos (Groq, Gemini, OpenRouter, Cloudflare, Mistral, Cohere, endpoint compatível) — permanecem `PARCIAL / NÃO EXPOSTO` até fase autorizada.

---

## 2. Princípios Arquiteturais

1. **Local-first:** o boot inicia exclusivamente o servidor local; nenhum provedor remoto é ativado automaticamente. Consentimento remoto é volátil por sessão (`sessionId`).
2. **Duas fontes de execução:** local (GGUF via `llama-server`) e remoto (provedores de nuvem via `cloud-provider-service`). A geração musical/audiovisual é, por natureza, predominantemente remota (modelos grandes), mas a orquestração, planejamento, custo e cache são locais.
3. **Propriedade de estado única:** estado de jobs de geração pertence a um serviço dedicado (`media-generation-service`), não duplicado em renderer ou memória de agente.
4. **Consentimento explícito:** toda chamada remota exige `consent: true` validado no Main, com sender/frame/origem verificados (Etapa F1).
5. **Segurança de transporte:** HTTPS obrigatório, sem redirects, DNS seguro (`requireRemoteDns`), máscara de chaves, `no-store`, limite de tamanho e timeout.
6. **Reversibilidade:** checkpoints antes de operações de escrita; histórico imutável de artefatos gerados.
7. **Observabilidade:** logs estruturados por componente, métricas de custo/latência por job.

---

## 3. Visão de Alto Nível

```mermaid
flowchart TB
    subgraph UI["01-INTERFACE (Electron Renderer PRO)"]
        Shell[pro-shell.js]
        Plan[plan-preview.js]
        MediaPanel[Painel de Geração Musical/Audiovisual]
    end
    subgraph Main["01-INTERFACE/main.js (Main Process)"]
        IPC[IPC Bridge + validação sender/frame/origem]
        Consent[Consentimento remoto por sessão]
        SafeStorage[safeStorage / fallback session-only]
    end
    subgraph Services["05-APLICACAO/services (CJS)"]
        CPS[cloud-provider-service]
        MGS[media-generation-service (novo)]
        MRS[model-router]
        SO[specialist-orchestrator]
        APE[adaptive-planning-engine]
        DE[decision-engine]
        CE[context-evaluator]
        MC[multiagent-coordinator]
        PM[project-memory]
        HS[history-store]
        JS[json-store]
        TB[tool-broker / tool-intelligence]
        MCP[mcp-host / mcp-gateway]
        LRC[local-runtime-controller]
    end
    subgraph Local["Runtime Local"]
        LS[llama-server 127.0.0.1:8081]
        GGUF[(02-MODELOS *.gguf)]
    end
    subgraph Remote["Provedores Remotos"]
        NIM[NVIDIA NIM]
        EXT[Provedores adicionais (fase futura)]
    end
    subgraph Gen["Provedores de Geração (fase futura)"]
        SUNO[Suno / Udio (música)]
        ELEVEN[ElevenLabs (voz/TTS)]
        RUNWAY[Runway / Pika (vídeo)]
        STABLE[Stability (imagem/áudio)]
    end
    UI <--> IPC
    IPC <--> Services
    Services <--> Local
    CPS <--> Remote
    MGS <--> Gen
    MGS <--> CPS
    TB <--> MCP
    Services <--> PM
    Services <--> HS
```

---

## 4. Componentes e Responsabilidades

### 4.1 Novos componentes propostos

| Componente | Arquivo proposto | Responsabilidade |
|---|---|---|
| Media Generation Service | `05-APLICACAO/services/media-generation-service.cjs` | Ciclo de vida de jobs de geração (criar, consultar, cancelar, exportar), normalização de parâmetros, polling de status remoto, cache de artefatos. |
| Media Provider Adapter | `05-APLICACAO/services/media-provider-adapter.cjs` | Adaptador unificado para provedores de geração (Suno/Udio/ElevenLabs/Runway/Stability), traduzindo contratos ORION para APIs específicas. |
| Cost Estimator | `05-APLICACAO/services/media-cost-estimator.cjs` | Estimativa de custo por job antes da execução, com base em tabela de preços por provedor/modalidade/duração. |
| Artifact Store (mídia) | extensão de `project-memory`/`history-store` | Registro de artefatos gerados (áudio/vídeo), metadados, hash, origem, custo real. |

### 4.2 Componentes existentes reutilizados

| Componente | Reuso |
|---|---|
| `cloud-provider-service.cjs` | Autenticação, consentimento, transporte seguro, streaming SSE. Reutilizado para provedores OpenAI-compatíveis; provedores de geração podem exigir adaptador próprio. |
| `model-router.cjs` | Seleção de provedor/modelo; estendido com modalidades (`audio`, `video`, `music`). |
| `specialist-orchestrator.cjs` | Orquestra especialistas (Compositor, Sound Designer, Video Editor) sobre o plano. |
| `adaptive-planning-engine.cjs` | Compara estratégias de geração (custo vs. qualidade vs. latência). |
| `decision-engine.cjs` | Registra decisões (ex.: escolha de provedor, fallback). |
| `context-evaluator.cjs` | Avalia suficiência de contexto (prompt, referências, duração alvo). |
| `multiagent-coordinator.cjs` | Coordena execução paralela de jobs (stems, variantes). |
| `tool-broker.cjs` / `tool-intelligence.cjs` | Ferramentas locais (ffmpeg, ffprobe) para pós-processamento. |
| `mcp-host.cjs` / `mcp-gateway.cjs` | Acesso a filesystem para leitura/escrita de artefatos. |
| `project-memory.cjs` / `history-store.cjs` / `json-store.cjs` | Persistência de jobs e artefatos. |
| `local-runtime-controller.cjs` | Boot local-first; não ativa remoto no boot. |


---

## 5. Fluxos

### 5.1 Fluxo de geração musical (síncrono/assíncrono)

```mermaid
sequenceDiagram
    participant U as Usuário
    participant R as Renderer PRO
    participant M as Main (IPC)
    participant MGS as media-generation-service
    participant APE as adaptive-planning-engine
    participant CPS as cloud-provider-service
    participant GEN as Provedor de Geração
    participant PM as project-memory/history

    U->>R: Solicita geração musical (prompt, duração, estilo)
    R->>M: media:generate {modality:music, params, consent}
    M->>M: valida sender/frame/origem + consent boolean
    M->>MGS: createJob(params)
    MGS->>APE: comparar estratégias (custo/qualidade/latência)
    APE-->>MGS: estratégia recomendada + decisão registrada
    MGS->>CPS: autorização remota (provider/model/session)
    CPS-->>MGS: autorizado (volátil)
    MGS->>GEN: submit job (HTTPS, sem redirects)
    GEN-->>MGS: jobId remoto + status queued
    MGS->>PM: persistir job (queued)
    MGS-->>M: jobId local
    M-->>R: jobId local (async)
    loop polling
        MGS->>GEN: status(jobId)
        GEN-->>MGS: status + progresso
        MGS->>PM: atualizar job
        MGS-->>R: progresso (evento)
    end
    GEN-->>MGS: artefato final (URL/bytes)
    MGS->>MGS: download + verificação hash + cache local
    MGS->>PM: registrar artefato (hash, custo real, origem)
    MGS-->>R: concluído + caminho local
```

### 5.2 Fluxo de geração audiovisual

1. Entrada: prompt textual e/ou imagem de referência, duração alvo, resolução, FPS.
2. Planejamento: `adaptive-planning-engine` compara (a) geração de vídeo direto, (b) geração de música + composição de vídeo, (c) imagem-chave + interpolação.
3. Decisão registrada em `decision-engine` com alternativas e incertezas.
4. Contexto avaliado por `context-evaluator` (suficiência de prompt, referências, restrições de custo).
5. Execução: submissão ao provedor; polling; download; pós-processamento local via `tool-broker` (ffmpeg) para normalização de container/codec.
6. Persistência de artefato + metadados + custo real.

### 5.3 Fallback e cancelamento

- Cancelamento: `AbortSignal` propagado ao provedor quando suportado; caso contrário, job marcado `cancelled` localmente e artefato parcial descartado.
- Fallback: se provedor primário falhar (timeout/erro), `model-router` pode selecionar provedor alternativo **somente** se autorizado na sessão e dentro do orçamento; decisão registrada.
- Sem fallback automático silencioso: toda troca de provedor gera evento visível ao usuário.

---

## 6. Contratos

### 6.1 Contrato de job de geração (interno)

```json
{
  "jobId": "uuid",
  "modality": "music | audio | video | audiovisual",
  "status": "queued | running | succeeded | failed | cancelled",
  "provider": "suno | udio | elevenlabs | runway | stability | local",
  "model": "string",
  "params": {
    "prompt": "string",
    "durationSec": 30,
    "style": "string",
    "referenceAssets": ["path|hash"],
    "outputFormat": "mp3 | wav | mp4 | webm",
    "resolution": "1280x720",
    "fps": 24
  },
  "progress": 0.0,
  "costEstimate": { "currency": "USD", "amount": 0.0 },
  "costActual": null,
  "artifacts": [
    { "type": "audio | video | image | text", "path": "string", "hash": "sha256", "sizeBytes": 0 }
  ],
  "createdAt": "ISO8601",
  "updatedAt": "ISO8601",
  "sessionId": "string",
  "error": null
}
```

### 6.2 Contrato IPC (Main ↔ Renderer)

| Canal | Direção | Payload | Retorno |
|---|---|---|---|
| `media:generate` | R→M | `{ modality, params, consent: boolean }` | `{ jobId }` ou erro tipado |
| `media:status` | R→M | `{ jobId }` | `Job` |
| `media:cancel` | R→M | `{ jobId }` | `{ ok }` |
| `media:list` | R→M | `{ filter? }` | `Job[]` |
| `media:export` | R→M | `{ jobId, targetPath }` | `{ path }` |
| `media:progress` | M→R (evento) | `{ jobId, progress, status }` | — |

Regras:
- `consent` deve ser boolean validado no Main; sender/frame/origem verificados (Etapa F1).
- Chaves de provedor nunca trafegam no IPC; apenas referência ao provedor/modelo.
- Respostas de erro mascaram segredos.

### 6.3 Contrato de adaptador de provedor

```ts
interface MediaProviderAdapter {
  id: string;
  modalities: ("music"|"audio"|"video"|"image")[];
  submit(job: Job): Promise<{ remoteJobId: string }>;
  status(remoteJobId: string): Promise<{ state: string; progress: number; resultUrl?: string }>;
  cancel(remoteJobId: string): Promise<void>;
  download(remoteJobId: string, targetPath: string): Promise<{ path: string; hash: string }>;
  estimateCost(params): { currency: string; amount: number };
}
```

### 6.4 Contrato de ferramenta local (pós-processamento)

Ferramentas registradas no `tool-broker` com `allowShell=false`, `allowArbitraryArguments=false`, timeout ≤ 15s, output ≤ 32 KiB. Exemplos: `ffmpeg-normalize`, `ffprobe-inspect`. Caminhos de executáveis pinados por SHA-256 (política do registry).

---

## 7. Provedores e Capacidades

### 7.1 Matriz de provedores de geração (propostos)

| Provedor | Modalidades | API | Autenticação | Estado atual no ORION | Classe |
|---|---|---|---|---|---|
| NVIDIA NIM | texto/LLM (planejamento, letras) | OpenAI-compat | `nvapi-` | Implementado e exposto (Main/UI) | IMPLEMENTADO |
| Suno | música completa, stems | REST (não OpenAI-compat) | API key | Não integrado | FUTURO |
| Udio | música completa | REST | API key | Não integrado | FUTURO |
| ElevenLabs | TTS, voice cloning, SFX | REST | API key | Não integrado | FUTURO |
| Runway | vídeo (gen-3), imagem | REST | API key | Não integrado | FUTURO |
| Pika | vídeo curto | REST | API key | Não integrado | FUTURO |
| Stability AI | imagem/áudio | REST | API key | Não integrado | FUTURO |
| Local (llama.cpp) | texto (letras, prompts) | HTTP local | token local | Código presente, CPU-only | PARCIAL |

**Regra:** provedor registrado ≠ provedor testado. Nenhum provedor de geração recebeu request real. Integração exige fase autorizada e testes.

### 7.2 Provedores de texto/LLM reutilizados (já no ORION)

Conforme `docs/auditorias/R02/06-MATRIZ-PROVEDORES-E-INTEGRACOES.md`: NVIDIA NIM (exposto); Groq, Gemini, OpenRouter, Cloudflare Workers AI, Mistral, Cohere, endpoint compatível (parciais, não expostos). Esses provedores sustentam planejamento, geração de letras e prompts criativos, não a geração de áudio/vídeo em si.


---

## 8. Custos

### 8.1 Modelo de custo

- **Estimativa pré-execução:** `media-cost-estimator` calcula custo esperado com base em tabela de preços por provedor/modalidade/duração/resolução.
- **Custo real:** registrado após conclusão, comparado à estimativa (variação %).
- **Orçamento por sessão:** limite configurável pelo usuário; job bloqueado se exceder.
- **Moeda:** USD (padrão); conversão para BRL opcional (fora de escopo nesta fase).

### 8.2 Tabela de referência (estimativas de mercado, a validar)

| Modalidade | Provedor (exemplo) | Unidade | Custo estimado (USD) |
|---|---|---|---|
| Música completa (3 min) | Suno/Udio | por faixa | 0.05 – 0.20 |
| TTS (1k chars) | ElevenLabs | por 1k chars | 0.30 |
| Vídeo (10s, 720p) | Runway/Pika | por segundo | 0.05 – 0.10 |
| Imagem (1024px) | Stability | por imagem | 0.02 – 0.04 |
| Texto/LLM (letras) | NVIDIA NIM | por 1k tokens | conforme plano |

**Importante:** valores são referência de mercado e devem ser validados contra a documentação oficial de cada provedor antes de uso em produção. Nenhum provedor foi testado nesta rodada.

### 8.3 Controle de custo

- Aviso ao usuário quando estimativa > limite configurado.
- Log de custo real por job em `history-store`.
- Relatório agregado por período (fora de escopo de implementação nesta fase documental).

---

## 9. Armazenamento e Persistência

- Artefatos de mídia armazenados em diretório de projeto (`14-BACKUP/` ou pasta de artefatos do projeto), nunca em repositório Git.
- Metadados em `json-store` (job) + `history-store` (execução) + `project-memory` (contexto).
- Hash SHA-256 de cada artefato para verificação de integridade.
- Retenção: configurável; padrão 30 dias para artefatos temporários, indefinido para artefatos "fixados" pelo usuário.
- Backup automático antes de atualizações (PERS-001 do roadmap) aplica-se também a jobs de mídia.

---

## 10. Segurança e Consentimento

- **Consentimento remoto:** volátil por sessão (`sessionId`), mantido em `Map` em memória; seleção persistida não concede autorização (Etapa F1).
- **Transporte:** HTTPS obrigatório, sem userinfo/query/fragment, sem redirects, DNS seguro, máscara de chaves, `no-store`, limite de tamanho, timeout.
- **Credenciais:** `safeStorage` quando disponível; fallback session-only em memória; nunca persistir chave cifrada no fallback.
- **Isolamento de workspace:** `AccessPolicy`, `ToolBroker`, `WriteService` garantem que um workspace não acesse arquivos de outro.
- **Pós-processamento local:** ferramentas pinadas por SHA-256, `allowShell=false`, `allowArbitraryArguments=false`.
- **Trust boundary:** `consent: boolean` trafega do renderer para Main; Main valida sender/frame/origem e tipo. Risco P2 documentado (shell comprometida poderia chamar com `consent:true`). Mitigação futura: desafio one-shot no Main.

---

## 11. Observabilidade e Testes

### 11.1 Observabilidade

- Logs estruturados (JSON) por componente (OBS-002).
- Métricas: tempo de submissão, polling, download, pós-processamento, custo real vs. estimado.
- Alertas: falhas de provedor, estouro de orçamento, jobs travados (sem progresso > N min).

### 11.2 Testes (propostos, a implementar em fase autorizada)

| Nível | Escopo |
|---|---|
| Unitário | `media-generation-service`, `media-provider-adapter`, `media-cost-estimator` |
| Integração | IPC `media:*`, consentimento, polling, cancelamento |
| Contrato | Adaptadores de provedor (mock de API) |
| E2E | Fluxo completo de geração musical (mock de provedor) |
| Segurança | Mascaramento de chaves, HTTPS, DNS seguro, isolamento |

**Regra de ouro:** nenhum dos 253+ testes existentes pode regredir.

---

## 12. Fases de Implementação

| Fase | Período | Foco | Entregáveis |
|---|---|---|---|
| F0 | — | Documentação e arquitetura (esta) | Este documento, ADR |
| F1 | Mês 1 | Serviço de geração + adaptador (mock) | `media-generation-service.cjs`, testes unitários |
| F2 | Mês 2 | Integração de 1 provedor real (ex.: ElevenLabs TTS) | Adaptador real, testes de contrato |
| F3 | Mês 3 | Geração musical (Suno/Udio) + orquestração | Especialistas, planejamento de custo |
| F4 | Mês 4 | Geração audiovisual + pós-processamento (ffmpeg) | Pipeline de vídeo, normalização |
| F5 | Mês 5 | Custos, orçamento, observabilidade | Estimador, métricas, alertas |
| F6 | Mês 6 | Homologação Windows/GPU/instalador | Smoke tests, DPAPI, GPU |

**Gate:** cada fase exige autorização expressa, revisão independente e regressão verde antes de avançar.

---

## 13. Critérios de Aceitação

- [ ] Serviço de geração cria, consulta, cancela e exporta jobs com persistência.
- [ ] Consentimento remoto volátil por sessão para cada provedor de geração.
- [ ] Transporte seguro (HTTPS, sem redirects, DNS seguro, máscara de chaves).
- [ ] Estimativa de custo pré-execução e registro de custo real.
- [ ] Artefatos persistidos com hash SHA-256 e metadados.
- [ ] Pós-processamento local via ferramentas pinadas (ffmpeg).
- [ ] Eventos de progresso em tempo real no renderer.
- [ ] Cancelamento propagado ao provedor quando suportado.
- [ ] Fallback de provedor apenas com autorização e visibilidade ao usuário.
- [ ] Nenhuma regressão nos testes existentes.
- [ ] Logs estruturados e métricas de custo/latência.
- [ ] Documentação atualizada (VERSION, CHANGELOG, PROJECT-STATUS).

---

## 14. Riscos e Mitigações

| Risco | Impacto | Mitigação |
|---|---|---|
| Provedor de geração indisponível/muda API | Alto | Adaptador isolado; testes de contrato; fallback autorizado |
| Custo inesperado | Médio | Estimativa prévia; limite de orçamento; aviso |
| Artefatos grandes em disco | Médio | Retenção configurável; limpeza de temporários |
| Trust boundary (consent boolean) | Médio | Desafio one-shot no Main (futuro) |
| Dependências não versionadas (ffmpeg) | Alto | Pinning por SHA-256; documentar instalação |
| GPU não disponível (CPU-only) | Alto | Orquestração remota; local apenas texto |
| Regressão de testes | Alto | Gate de regressão verde por fase |

---

## 15. Referências

- `AGENTS.md` — instruções permanentes do projeto.
- `docs/GITHUB-VERSIONING-POLICY.md` — política de versionamento.
- `docs/PROJECT-STATUS.md` — status do projeto.
- `docs/auditorias/R02/03-MAPA-ARQUITETURA-E-FLUXOS.md` — mapa de arquitetura e fluxos.
- `docs/auditorias/R02/06-MATRIZ-PROVEDORES-E-INTEGRACOES.md` — matriz de provedores.
- `05-APLICACAO/DOCUMENTACAO/ARQUITETURA/ADR-006-PROPRIEDADE-ESTADO-NUCLEO-CENTRAL.md` — propriedade de estado.
- `05-APLICACAO/DOCUMENTACAO/ROADMAP/ORION-IA-3.1-ROADMAP.md` — roadmap 3.1.
- `05-APLICACAO/services/cloud-provider-service.cjs` — serviço de provedores.
- Etapa F1 — boot local-first e consentimento remoto por sessão.

---

## 16. Nota sobre status

Este documento é um **rascunho consolidado** gerado a partir da arquitetura existente do ORION IA. Não substitui documentos anteriores. Nenhuma implementação foi realizada. Provedores de geração musical/audiovisual não estão integrados; classificados como `FUTURO` até fase autorizada e testada. Validações Windows/GPU/safeStorage permanecem bloqueadas.
