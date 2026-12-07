# Pipeline audiovisual local — Fases 1, 2, 4, 7 e 8

**Data:** 2026-12-07
**Branch:** `feature/media-production-pipeline` (base: `feature/media-core-fase-0` @ `8c63991`)
**Escopo:** importação verificada de mídia, análise musical local, storyboard derivado da música, plano de lip-sync, timeline sincronizada, renderização FFmpeg segmentada e QA de duração/integridade.
**Natureza:** implementação real e executável no ambiente Linux deste repositório. Não é maquete de UI nem simulação de provedor.

---

## 1. O que foi entregue

| Módulo | Arquivo | Responsabilidade |
| --- | --- | --- |
| Ferramentas externas | `05-APLICACAO/services/media/ffmpeg-tools.cjs` | Localiza FFmpeg/FFprobe, executa com `spawn` sem shell, timeout, limite de saída, cancelamento, probe JSON, SHA-256 de arquivo |
| Biblioteca de assets | `media-asset-store.cjs` | Importa com magic bytes + SHA-256, deduplica, índice, verificação de hash, lixeira e restauração com hash, nunca altera o original |
| Análise musical | `audio-analysis.cjs` | Decodifica WAV PCM/float nativo; outros formatos via FFmpeg; BPM, onsets, grade de batidas, perfil de energia, seções rotuladas, atividade vocal heurística |
| Letra e lip-sync | `lyrics-timing.cjs` | Tokeniza letra, sílabas, visemas, janelas vocais, palavras com quadro inicial/final, pista labial contínua, expressões, piscadas e gestos |
| Storyboard | `storyboard-planner.cjs` | Cortes em seções + downbeats, cenas de 4,5–14 s cobrindo 100% da faixa, bíblia visual, prompts/negativos, `lipSync` por cena |
| Timeline e Sync | `timeline-service.cjs` | Quantização em quadros, trilhas de áudio/vídeo/legenda/marcadores, SRT, desvio de corte em relação à batida |
| Render e QA | `render-service.cjs` | Presets, filtergraph versionado, render por segmento com cache, concatenação, mux com a música integral, probe + decodificação completa |
| Motores | `engine-registry.cjs` | Catálogo com status honesto (`available`, `needs_install`, `needs_credentials`, `adapter_pending`, `hardware_unknown`); nunca chama rede |
| Orquestração | `production-service.cjs` | Etapas sequenciais com artefatos persistidos, retomada, jobs de análise e render, canais de produção |
| Integração | `media-core.cjs`, `media-ipc.cjs`, `preload.js`, `composition.cjs` | Canais `orion:media:*` aditivos, envelope `{ ok, data }`, ponte do preload, wiring no composition root |

### 1.1 Contrato de dados principal

- `AudioAnalysisReport`: `durationSec`, `bpm{value,confidence,candidates}`, `beatGrid{offsetSec,intervalSec,beats}`, `energyProfile`, `sections[]`, `onsets`, `vocalActivity`, `capabilities`, `warnings`.
- `Storyboard`: `scenes[]` com `startSec/endSec`, `sectionLabel`, `shot`, `cameraMovement`, `characters[]`, `locationId`, `lyricRange`, `lipSync`, `prompt`, `negativePrompt`, `visualBibleRevision`; `planning.artificialCap: false`.
- `Timeline`: `fps`, `totalFrames`, trilhas `audio.music`, `video.main`, `video.overlay`, `subs`, `markers`; `sync{worstCutDeviationSec, withinTolerance}`.
- `LipSyncPlan`: `alignmentSource: 'estimated'`, `mouthTracks[]` com cues contínuos por quadro, `voiceSegments[]`, `blinks`, `gestures`, `expressions`.
- `RenderArtifact`: `outputPath` relativo, `sha256`, `segments`, `segmentsReused`, `qa{ok,checks,measured}`.

---

## 2. Fluxo executável

```text
importar (hash + magic bytes + dedupe)
  -> analisar (BPM, batidas, seções, energia, vocal aproximado)
  -> letra/lip-sync (janelas vocais + sílabas + visemas)
  -> storyboard (cenas em batidas/seções, cobertura exata)
  -> timeline (quadros inteiros, legendas, marcadores)
  -> render (segmentos normalizados -> concat -> música integral -> QA)
```

Cada etapa grava um artefato em `<userData>/media/projects/<projectId>/artifacts/` e pode ser reexecutada sem refazer as anteriores. O render falha com `MISSING_SCENE_MEDIA` quando falta clipe de cena — não há placeholder silencioso.

### 2.1 Regra matemática de duração

1. A duração de referência é a duração da faixa analisada.
2. As fronteiras das cenas são quantizadas em quadros (`fps` inteiro: 24/25/30/50/60).
3. O último clipe absorve a sobra de arredondamento.
4. O mux usa `-t <duração da timeline>`; o QA mede o arquivo final e reprova se a duração divergir mais que `max(0,2 s, 2/fps)`.
5. A faixa musical nunca é cortada para caber em vídeo, nem acelerada.

---

## 3. Segurança e integridade

- `spawn(bin, args, { shell: false })` em todas as chamadas; argumentos são arrays.
- Filtergraph montado no código; nenhum texto do usuário vira filtro.
- Caminhos de cena e de áudio resolvidos pelo `MediaAssetStore`; `resolvePath` valida raiz, existência e estado da lixeira.
- Importação exige extensão suportada **e** magic bytes compatíveis; arquivo vazio, acima do limite ou com extensão enganosa é recusado.
- Original do usuário nunca é movido, alterado ou apagado; lixeira restaura somente após conferir o SHA-256.
- Erros de job passam por redaction de caminho, URL e chave.
- Nenhum provedor remoto é chamado; jobs pagos continuam bloqueados por `MEDIA_APPROVAL_REQUIRED`.

---

## 4. Testes executados (evidência)

Ambiente: Linux, Node `v24.22.1`, FFmpeg/FFprobe `7.0.2-static` obtidos apenas para a validação (não empacotados, não adicionados como dependência).

```bash
ORION_FFMPEG_PATH=/tmp/orion-tools/ffmpeg-7.0.2-amd64-static/ffmpeg \
ORION_FFPROBE_PATH=/tmp/orion-tools/ffmpeg-7.0.2-amd64-static/ffprobe \
node --test "05-APLICACAO/tests/*.test.cjs"
```

Resultado: **49 testes, 49 aprovados, 0 falhas, 0 pulados** (21 preexistentes + 13 da Fase 0 + 15 novos desta entrega).

Cobertura nova verificada:

| Área | Verificação |
| --- | --- |
| WAV nativo | BPM ~120 em click track, grade de batidas, seções contíguas, duração exata, onsets |
| Letra/lip-sync | sílabas, continuidade da pista labial (sem lacunas), boca em repouso na introdução instrumental, múltiplos personagens, quadros dentro da faixa |
| Storyboard | 42 s, 120 s e **1.800 s (30 min)** com cobertura 100%, sem teto artificial, cenas 4,5–14 s, prompts e continuidade |
| Timeline | quadros contíguos, total = `round(duração × fps)`, SRT válido, desvio de corte declarado |
| Biblioteca | importação, dedupe por hash, verificação, lixeira/restauração, extensão enganosa, vazio, limite, ID inválido |
| Motores | remoto nunca `available` sem adaptador; credencial presente vira `adapter_pending`; preços datados |
| Produção | artefatos persistidos, `run` para sem mídia de cena, job de render assíncrono, IPC de produção |
| Render real | MP4 1280×720 com vídeo **e** áudio de 24 s, 2+ segmentos, QA aprovado, reutilização de segmentos na segunda renderização, falha explícita sem cenas |

### 4.1 Demonstração ponta a ponta

```bash
ORION_FFMPEG_PATH=... ORION_FFPROBE_PATH=... \
node scripts/media-demo.cjs --out ./.media-demo --seconds 30
```

Saída real desta sessão:

```json
{
  "ok": true,
  "durationSec": 30,
  "videoDurationSec": 30,
  "audioDurationSec": 30,
  "scenes": 4,
  "segments": 4,
  "sha256": "44c3f879331af63fe0618b7222ef40c2686f85aa07b3b05f9d2d129a479cb01a",
  "timingsMs": { "ingest": 142, "analysis": 138, "storyboard": 94, "timeline": 86, "render": 5430 }
}
```

O `demo-evidence.json` registra análise, storyboard, plano de lip-sync, sync da timeline, QA e probe do arquivo final.

> **Natureza das cenas:** os cartões de cor usados na demonstração são gerados pelo FFmpeg e provam montagem/duração/QA. **Não** são vídeo gerado por IA.

---

## 5. Limitações reais (não contornadas por simulação)

1. **Nenhum provedor de IA foi implementado ou chamado.** Os adaptadores remotos estão catalogados como `adapter_pending`/`needs_credentials`; jobs de música, imagem, vídeo e lip-sync externo continuam bloqueados.
2. **Sem separação vocal.** A atividade vocal é heurística espectral (razão 300–3400 Hz + planicidade), declarada com confiança baixa. Não há Demucs instalado.
3. **Sem alinhamento forçado.** Os instantes por palavra são estimados por sílabas e janelas vocais (`alignmentSource: 'estimated'`). A meta de ±1 quadro depende de um alinhador real e de voz separada.
4. **O lip-sync não é aplicado a um rosto real.** Existe o plano (visemas, quadros, expressões, piscadas, gestos) e a arquitetura de adaptador; falta o motor de animação/lip-sync e a cena com personagem.
5. **A geração de cenas não existe.** O render exige `sceneSources` reais; sem eles falha com a lista de cenas pendentes.
6. **Interface Electron não executada.** Não há display/Windows neste ambiente. Os canais IPC e a ponte do preload foram testados por unidade; nenhum painel visual novo foi validado.
7. **FFmpeg não está empacotado.** O detector procura `ORION_FFMPEG_PATH`, `ORION_FFPROBE_PATH` e PATH. Empacotar binário no Windows continua pendência (`P-09`).
8. **Áudio não-WAV depende de FFmpeg** para decodificação; sem ele, a análise responde `DECODER_UNAVAILABLE`.
9. **Análise musical é heurística.** BPM pode sofrer erro de oitava; seções são estimadas por energia, não por modelo musical.
10. **Render de imagens é estático** (sem movimento de câmera sintético). Movimento real vem do clipe gerado por provedor.

---

## 6. Próximos passos recomendados

1. **Adaptador de música real** (Fase 3) com aprovação one-shot, orçamento e ledger — primeiro com um único provedor e orçamento mínimo.
2. **Separação vocal local (Demucs) + alinhador forçado** para elevar o lip-sync de estimado para medido.
3. **Adaptador de lip-sync** sobre vídeo de personagem com referência canônica; teste de ±1 quadro com fala conhecida.
4. **Geração de keyframes e cenas** com bíblia visual e revisões imutáveis.
5. **Painel de estúdio** consumindo os canais já expostos (`production.status`, `assets.*`, `render.start`), com validação real no Windows.
6. **Empacotar FFmpeg/FFprobe** e detector no instalador.

---

## 7. Arquivos novos e alterados nesta entrega

Novos:

- `05-APLICACAO/services/media/{ffmpeg-tools,media-asset-store,audio-analysis,lyrics-timing,storyboard-planner,timeline-service,render-service,engine-registry,production-service}.cjs`
- `05-APLICACAO/tests/media-pipeline.test.cjs`
- `05-APLICACAO/tests/media-render.test.cjs`
- `scripts/media-demo.cjs`
- `docs/MEDIA-STUDIO-PIPELINE.md`

Alterados:

- `05-APLICACAO/services/media/media-core.cjs` — canais de produção e pipeline anexável
- `05-APLICACAO/services/media/media-project-service.cjs` — referências `musicAssetId`, `visualBibleId`, `storyboardId`, `timelineId`
- `05-APLICACAO/services/nucleo/composition.cjs` — wiring dos serviços
- `01-INTERFACE/src/main/services/media-ipc.cjs` — canais de produção e await
- `01-INTERFACE/preload.js` — 21 métodos novos
- `package.json` — script `media:demo`
- `docs/PROJECT-STATUS.md` — registro da fase

Nenhuma alteração foi feita na `main`, nos 32 arquivos staged do pacote 1.1.0 ou em módulos fora do subsistema de mídia.
