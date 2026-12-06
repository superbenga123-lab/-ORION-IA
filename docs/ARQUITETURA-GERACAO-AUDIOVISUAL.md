# Arquitetura proposta — produção audiovisual e videoclipe no ORION IA

**Revisão:** 2026-12-06  
**Estado:** especificação de domínio, pipeline e produto; não implementada.  
**Referência de experiência:** Buzzy AI Music Video.  
**Referências de motores:** APIs oficiais de vídeo avaliadas nesta revisão.

## 1. Objetivo e decisões principais

O ORION deverá transformar uma faixa de áudio em um videoclipe editável, com direção criativa, storyboard revisável, personagens e cenários reutilizáveis, geração de tomadas independentes, sincronização e render final local.

Decisões:
1. O áudio principal define o relógio temporal do projeto.
2. A produção é planejada em Storyboard antes de submeter jobs pagos de vídeo.
3. Cada cena é gerada e revisada isoladamente, com SceneRevision imutável.
4. O ORION mantém a Bíblia Visual e o histórico canônico; o fornecedor recebe referências e prompts limitados ao que seu modelo suporta.
5. A continuidade visual é uma meta mensurável, não uma garantia universal do provedor.
6. Lip sync, áudio nativo e referências de voz são capacidades variáveis por modelo e devem ser declaradas pelo adaptador.
7. O ORION monta a edição final localmente; a API entrega clipes de cena e não é dona do projeto inteiro.
8. O editor começa como montador de videoclipe, não como DAW/NLE profissional completa.

## 2. Jornada audiovisual completa

    MediaProject
      → selecionar/importar faixa principal
      → análise de áudio e estrutura musical
      → letra/alinhamento temporal (quando disponível)
      → CreativeBrief
      → direção narrativa / performance / híbrida
      → VisualBible (personagens, cenários, figurinos e estilo)
      → Storyboard
      → revisão e aprovação do storyboard
      → estimativa e aprovação de cada operação paga
      → geração individual das cenas
      → validação técnica e revisão visual
      → novas revisões apenas para cenas rejeitadas
      → sincronização de cortes, transições e legendas
      → Timeline multipista
      → RenderJob local
      → validação de saída e exportação

A geração deve poder começar com áudio importado, mesmo quando não há provedor de música configurado. A música gerada pelo próprio ORION e a importada são ambas MediaAsset e seguem o mesmo pipeline de análise e vídeo.

## 3. CreativeBrief — direção criativa estruturada

Não transformar uma instrução aberta em um prompt único e irreversível. O briefing deve possuir versões e campos explícitos:

| Campo | Propósito |
|---|---|
| concept | Ideia central e premissa visual |
| narrativeMode | NARRATIVE, PERFORMANCE ou HYBRID |
| logline | Resumo da história em uma frase |
| emotionalArc | Evolução emocional ao longo da faixa |
| audienceIntent | Público e intenção editorial, quando informados |
| visualGenre | Linguagem visual (documental, realismo, animação, fantasia etc.) |
| visualStyle | Referências e atributos de estilo |
| colorPalette | Cores dominantes e regras de contraste |
| lightingDirection | Luz, hora do dia e atmosfera |
| cameraLanguage | Lentes, enquadramento e movimento como intenção editorial |
| aspectRatio | Proporção de entrega |
| constraints | Elementos proibidos, requisitos e limitações |
| lyricPolicy | Letra fornecida, legendas, transcrição autorizada ou sem texto |
| rightsDeclaration | Declarações sobre áudio, letra, imagem, voz, rosto, marcas e referências |

O briefing pode ser assistido pelo ChatService atual, mas é armazenado como dado de MediaProject, não escondido em mensagens de chat.

## 4. Audio Map e estrutura narrativa

A análise musical gera MusicStructure com timestamps e confiança. O CreativeDirectionService usa essa estrutura para mapear energia e emoção em uma progressão visual.

Proposta de marcações:
- INTRO / VERSE / PRE_CHORUS / CHORUS / POST_CHORUS / BRIDGE / INSTRUMENTAL / BREAK / OUTRO / UNKNOWN.
- BeatGrid: timestamps de pulsos com confidence e analysisVersion.
- EnergyCurve: janelas temporais com valor normalizado e origem.
- VocalSegments: segmentos em que há voz detectável.
- LyricCues: linhas ou palavras com start/end e source USER_SUPPLIED, PROVIDER_ALIGNMENT, ASR ou MANUAL.

Um detector não deve rotular verso/refrão com certeza quando só estimou padrões. A UI deve permitir correção manual dos limites e reaproveitar as correções ao regenerar storyboard.

## 5. VisualBible — Bíblia Visual do projeto

A VisualBible armazena referências canônicas aprovadas pelo usuário e a definição de continuidade.

### 5.1 ProjectVisualIdentity
- identityId, projectId, revision;
- visualStyle, colorPalette, contrast, camera language;
- texture/grain, light behavior, visual motifs;
- aspectRatioTarget e guardrails;
- approvedReferenceAssetIds;
- description, exclusions, createdAt.

### 5.2 CharacterBible
- characterId e revision;
- displayName e roleNarrative;
- descrição visual autorizada pelo usuário;
- face/referenceAssetIds com proveniência e direitos declarados;
- cabelo, figurino e variações de outfit;
- acessórios, paleta e silhueta;
- voiceReferenceAssetId apenas se o provedor suportar e o usuário possuir direitos;
- negativeConstraints;
- approvedStatus e notas de continuidade.

### 5.3 ScenarioReference
- scenarioId e revision;
- name, location/concept, environment;
- arquitetura/paisagem, props, weather, light/time;
- palette/texture;
- referenceAssetIds;
- tags de reutilização e continuity constraints.

### 5.4 Reference package por job

O VisualBibleService resolve para cada cena um pacote explícito:
- imagem(ns) de referência apropriadas;
- identificação de personagem/ambiente;
- descrição curta e estável;
- restrições negativas relevantes;
- versão da Bíblia Visual e hashes dos assets;
- mapa de capacidades do provedor que consomem esses elementos.

Não enviar toda a Bíblia Visual cegamente. Alguns modelos limitam quantidades, formatos, duração, dimensão ou mistura de imagens, vídeos, vozes e elementos. A seleção é específica ao ProviderAdapter.

**Limitação inerente:** modelos generativos podem alterar rosto, cabelo, figurino, proporções, cenário ou detalhes entre takes. Referências, seeds quando suportadas, revisão de frames e encadeamento de planos reduzem inconsistência, mas não garantem identidade exata sem validação por modelo.

## 6. Storyboard e Scene

### 6.1 Storyboard

Campos:
- storyboardId, projectId, revision;
- creativeBriefRevision, audioAnalysisId, visualBibleRevision;
- totalDurationTicks, timebase;
- scenes[] ordenadas;
- narrativeArc;
- sourceMusicStructure;
- approvalState, approvedByUserAt;
- createdAt/updatedAt.

### 6.2 Scene

Campos propostos:
- sceneId, storyboardId, sequenceIndex;
- narrativePurpose, synopsis, visualDescription;
- musicStartTick, musicEndTick, durationTicks;
- sectionType, beatAnchors[], lyricCueRefs[];
- shotType, framing, cameraMovement, lensIntent;
- action, subject, environment, lighting, palette;
- characterIds, scenarioId, outfitRevision;
- providerCapabilitiesRequired;
- generationBrief, prompt, negativePrompt;
- referenceAssetIds e visualBibleRevision;
- generationPolicy, costEstimate, approvalId;
- status e acceptedRevisionId;
- transitionIn/transitionOut e editorial notes.

### 6.3 SceneRevision

Revisões são imutáveis:
- revisionId, sceneId, revisionNumber;
- promptDigest, normalizedRequest, providerId, modelId/modelVersion;
- referenceAssetHashes, seed ou generation controls quando suportados;
- jobId, timestamps, costEstimate/actual;
- outputs (assetIds), technicalValidation;
- visualReview (human accepted/rejected/needs-change);
- rejectionReason, parentRevisionId, provenance.

**Regra:** regenerar uma cena cria nova SceneRevision. Uma cena aceita e seu asset não são sobrescritos por uma tentativa posterior. Cenas aprovadas adjacentes só mudam quando o usuário explicitamente editar o storyboard/timeline.

## 7. Planejamento da quantidade e duração das cenas

Não assumir que uma API gera uma faixa inteira de 3–4 minutos num único pedido. Muitos modelos retornam clipes curtos. A cena tem tempo de destino na música, enquanto o output do modelo pode ter duração diferente e exigir trim, repetição ou retiming.

Planejador:
1. dividir a faixa por estrutura musical e pontos narrativos;
2. escolher duração visual desejada por segmento;
3. consultar limites por modelo;
4. subdividir cenas que excedam duração máxima;
5. calcular quantidade de tomadas e custo;
6. mostrar orçamento global e por cena;
7. pedir aprovação;
8. gerar cenas em ordem priorizada e limitar concorrência para evitar pico de custo.

Uma tomada de 10 segundos não pode ser esticada para 30 segundos sem avaliação de qualidade. Loop, speed change e interpolação são decisões editoriais separadas.

## 8. Sincronização e alinhamento

### 8.1 Fontes de sincronização

- beat grid e downbeats estimados;
- compassos quando detectáveis;
- seção musical e transições de energia;
- LyricCue e segmentos vocais;
- ação visual e movimento de câmera;
- preferências manuais do usuário.

### 8.2 SyncPlanner

O SyncPlanner propõe pontos de corte e duração, mas mantém origem:
- beat-aligned;
- section-boundary;
- lyric-aligned;
- energy-transition;
- editorial/manual.

O usuário pode mover qualquer corte. As posições originais sugeridas permanecem como referência para undo e comparação.

### 8.3 Lip sync e áudio

Lip sync só é habilitado quando:
- provedor/modelo documenta o recurso;
- modalidade de entrada aceita áudio ou referência vocal;
- usuário possui direitos e consentiu com uso de voz/imagem;
- áudio e referência cumprem formato, duração e limites;
- resultado passa por revisão.

Áudio nativo de uma geração não substitui a faixa principal automaticamente. O áudio principal do videoclipe será mixado na timeline, a menos que o usuário aprove explicitamente um asset diferente. Para performance, o pipeline pode gerar vídeo com áudio auxiliar, mas deverá silenciar/substituir esse áudio ao montar o master final se não fizer parte da mix aprovada.

## 9. Timeline multipista

### 9.1 Modelo temporal

Usar uma base de tempo racional no modelo canônico (timebase num/den) para evitar drift por floats; áudio e vídeo mantêm seus próprios timestamps de origem e são convertidos no RenderService. Cada clip tem start, sourceIn, sourceOut e duration em ticks inteiros. Persistir duração da fonte em samples ou frames quando disponível.

### 9.2 Tracks propostas

- VIDEO: cenas, B-roll, transições e overlays de vídeo;
- MAIN_AUDIO: faixa principal de música;
- AUDIO: stems, voice-over e áudio de origem aprovado;
- SFX: efeitos sonoros;
- CAPTIONS: letra e legendas temporizadas;
- GRAPHICS: títulos, imagens e elementos visuais.

### 9.3 Operações do editor

MVP:
- play/pause/seek;
- timecode;
- volume e mute;
- zoom da timeline;
- selecionar, mover e trim clips;
- split/cut;
- inserir/remover cena;
- transições básicas e fades;
- alinhar ao beat;
- legenda/cue;
- undo/redo;
- bloquear/desbloquear faixa;
- salvar e reabrir projeto;
- preview proxy de cenas e master preview.

Posterior:
- keyframes;
- speed ramp;
- máscaras e composição avançada;
- tracking;
- color grading;
- múltiplas câmeras;
- automação de áudio;
- edição de waveform detalhada;
- templates avançados.

Não prometer DAW ou editor NLE completo na primeira entrega.

### 9.4 Edição não destrutiva

- timeline referencia MediaAsset; não altera fonte;
- toda edição gera novo documento revisionado;
- render usa snapshot da timeline para reprodutibilidade;
- trim/split/transição mantêm sourceIn/sourceOut;
- undo/redo guarda comandos de edição com IDs estáveis;
- projeto reabre na última versão persistida;
- assets em uso por timeline não podem ser removidos definitivamente sem decisão clara.

## 10. Renderização e exportação

### 10.1 RenderJob

Parâmetros:
- renderJobId, projectId, timelineId/revision;
- destination chosen via Main native dialog;
- container, videoCodec, audioCodec;
- width/height, fps rational, bitrate/quality profile;
- pixel format, color space/range when supported;
- loudness/audio profile;
- subtitles/burn-in or sidecar;
- progress, logs redacted, exit status;
- outputAssetId, hash and validation.

### 10.2 Pipeline local

1. congelar snapshot da timeline;
2. resolver todos os assetIds por path gerenciado no Main;
3. validar arquivos/fontes e disponibilidade de codecs;
4. construir argumentos do FFmpeg sem shell, cada argumento em item próprio;
5. executar subprocesso em pasta temporária isolada e limitada;
6. emitir progresso/erros tipados;
7. ao fim, executar FFprobe e validar duração, resolução, codec, áudio, tamanho e hash;
8. marcar COMPLETED apenas com artefato íntegro e reabrível;
9. preservar logs técnicos redigidos e permitir cancelamento/limpeza apenas dos temporários de propriedade confirmada.

### 10.3 FFmpeg/FFprobe e licenciamento

FFmpeg/FFprobe são candidatos naturais para probe, trim, concat, fade, mix, legenda e render. Não foram localizados como integração ativa nesta revisão nem verificados no computador Windows.

A licença depende de build e flags: o projeto FFmpeg informa LGPL 2.1 ou posterior por padrão, mas componentes opcionais/otimizações sob GPL podem colocar o FFmpeg completo sob GPL; --enable-gpl, --enable-nonfree, codecs externos e distribuição do binário exigem revisão específica. A documentação oficial também aponta condições de disponibilização de source/notice para LGPL e alerta para possíveis patentes de codecs em usos comerciais.

Antes de empacotar:
- escolher uma distribuição/build identificável;
- obter source correspondente e checksum;
- verificar configuração de compilação;
- catalogar licenças dos codecs/libs;
- incluir notices e source conforme obrigação aplicável;
- avaliar patentes/formatos por jurisdição;
- não renomear/obfuscar DLLs;
- não presumir que todo binário FFmpeg disponível é LGPL-only.

## 11. Provedores de vídeo — evidência e papel

### 11.1 Kling 4.0

Documentação oficial:
- https://kling.ai/document-api/api/video/4-0/text-to-video
- https://kling.ai/document-api/api/video/4-0
- https://kling.ai/document-api/updates/api

Na consulta de 2026-12-06:
- POST /text-to-video/kling-4.0 com Bearer e JSON;
- recebe prompt e settings de resolução, duração e proporção;
- estados assíncronos submitted, processing, succeeded e failed;
- query por task id ou external task id;
- saídas incluem URL protegida; a documentação informa retenção de 30 dias, portanto o ORION deve baixar/validar prontamente;
- duração aceita no endpoint: 3–30 segundos;
- resoluções 720p/1080p/4k, com 4K adicionado em atualização de 2026-11-19;
- HDR disponível somente em 1080p e 4K;
- proporções documentadas incluem 21:9, 16:9, 9:16, 1:1, 4:3 e 3:4;
- Omni Video aceita referências multimodais, com regras e limites próprios; não misturar endpoint text-to-video simples com Omni;
- Usage/output_duration e billing podem ser informados ao completar; usar valor de duração cobrado pelo provedor, não estimativa local.

**Não confirmado nesta revisão:** cancelamento de tarefa Kling em progresso e termos/licença comercial completos. Tratar como candidato forte para piloto de vídeo por cena, condicionado a prova de contrato, custo real e licenças.

### 11.2 Runway Dev

Documentação oficial: https://docs.dev.runwayml.com/api/

A referência pública atual lista:
- POST /v1/text_to_video;
- POST /v1/image_to_video;
- POST /v1/video_to_video;
- uploads e endpoints de gestão de tasks;
- GET /v1/tasks/{id};
- DELETE /v1/tasks/{id} para cancelar tarefas ainda pending/throttled/running ou apagar tasks em outros estados;
- POST /v1/organization/usage para consulta de consumo de créditos.

A API exige Authorization Bearer e o header X-Runway-Version: 2024-11-06. O contrato/SDK pode mudar com releases; manter versão explícita e teste de contrato. Cancelar não garante interrupção ou reembolso: a resposta de DELETE depende do estado observado pelo servidor, e uma tarefa running pode não ser reembolsada.

A página pública enumera também geração de música/áudio, SFX, TTS, voice dubbing e outros grupos. Isso não significa que todos esses endpoints sejam parte do mesmo modelo ou tenham custo/licença idênticos.

**Estado:** candidato para adaptador de vídeo e recursos adjacentes, não homologado no ORION. Consultar preços API por modelo e versão, não usar preços do produto web como custo API.

### 11.3 Google Gemini Omni Flash 1.2

Documentação oficial: https://aistudio.google.com/docs/video

A documentação corrente consultada diz:
- gemini-omni-1.2-flash suporta geração de clipes e edição conversacional;
- usa texto e imagens de referência para vídeos de 3 a 15 segundos;
- áudio nativo é incluído;
- refinamento/extensão multi-turn via Interactions API;
- Veo 3.1 Preview da Gemini API foi encerrado em 2026-10-22; não usar essa Preview como integração ativa.

**Estado:** candidato multimodal para cenas com áudio nativo e refinamento conversacional; custo, limites de escala, disponibilidade regional, licença/uso comercial e contrato completo precisam de confirmação antes da seleção. Não confundir Gemini Omni com Genie 4 (mundo interativo em tempo real), que é outro produto/modelo.

### 11.4 Seleção recomendada

Manter adaptadores independentes e escolher somente um provedor de vídeo para a primeira prova de conceito. Priorizar:
- qualidade de personagens/estilo em cenas sucessivas;
- API e limites documentados;
- custo por segundo/tarefa com ledger;
- capacidade de referência de imagem/vídeo/elemento;
- áudio nativo/lip sync somente se necessário;
- duração máxima por clip;
- entrega de arquivo e expiração da URL;
- cancelamento, reembolso e reconciliação;
- termos de retenção/licença;
- estabilidade, latência e suporte.

Kling 4.0 é candidato natural a uma prova por cena por expor duração até 30s, referências multimodais em endpoint Omni e task status; Runway é candidato com catálogo modular e gestão de tasks; Gemini Omni é candidato para vídeo curto com áudio nativo e edição conversacional. Não há seleção definitiva até testes de contrato e avaliação de custo/qualidade.

## 12. Qualidade técnica de vídeo

QualityService deverá testar:
- container e stream reconhecíveis por FFprobe;
- tamanho maior que zero e limite de arquivo;
- duração real versus solicitada;
- resolução, aspect ratio e FPS;
- presença de áudio e política de mix;
- primeiro/último frame e frames extraídos em checkpoints;
- black/frozen frames e cortes de falha, quando detector confiável;
- sincronização de cena com intervalo da faixa;
- hash, proveniência e integridade;
- licenciamento e watermarks de provedor.

Checks automatizados não substituem avaliação humana de narrativa, estética e consistência. A UI deve suportar marcar ACEITA / REJEITADA / REVISAR com motivo.

## 13. Segurança, direitos e privacidade

- confirmar direitos sobre faixa, letra, imagem, rosto, voz, personagem, marcas e vídeos de referência;
- evitar voice cloning/lip sync com pessoas sem autorização;
- não remover marca d'água sem autorização;
- nunca abrir links de usuário como URLs arbitrárias do servidor;
- downloads via host allowlist, TLS, redirect control e limite de bytes;
- signed URLs não podem aparecer em logs;
- guardar keys e tokens somente no Main;
- render com paths do projeto resolvidos e autorizados pelo Main;
- processar media não confiável com limites de CPU, memória, duração e tamanho;
- não executar scripts/metadata do arquivo importado;
- registrar retenção e exclusão remota/expiração conforme provider.

## 14. Critérios de aceitação futuros

- [ ] Projeto pode usar faixa existente ou gerada.
- [ ] O áudio é o relógio canônico e os timestamps não derivam por float.
- [ ] CreativeBrief, VisualBible e Storyboard são editáveis/versionados.
- [ ] Cenas possuem intervalos musicais e objetivo narrativo.
- [ ] Cada job tem custo/aprovação e referência a revisão de cena.
- [ ] Regeneração nunca sobrescreve a revisão aceita.
- [ ] Continuidade usa referências aprovadas e reporta limitações.
- [ ] Lip sync só aparece em modelos que o suportam.
- [ ] Timeline é não destrutiva e reabre sem perda.
- [ ] Render final tem FFprobe validation, hash e relatório.
- [ ] Export aceita presets 16:9, 9:16 e 1:1 (outros ficam conforme saída de geração e perfil local).
- [ ] Nenhum asset é deletado quando referenciado sem uma operação de lifecycle explícita.

## 15. Fontes

- Buzzy AI Music Video: https://www.buzzy.now/pt/features/ai-music-video
- Kling 4.0 text-to-video: https://kling.ai/document-api/api/video/4-0/text-to-video
- Kling 4.0 Omni: https://kling.ai/document-api/api/video/4-0
- Kling API Updates: https://kling.ai/document-api/updates/api
- Runway API Reference: https://docs.dev.runwayml.com/api/
- Runway Getting Started: https://docs.dev.runwayml.com/guides/using-the-api/
- Google Video generation: https://aistudio.google.com/docs/video
- FFmpeg licensing: https://ffmpeg.org/legal.html

Consulta pública realizada em 2026-12-06. Preços, disponibilidade, modelos e termos devem ser revalidados na aprovação de cada integração. Nenhuma chamada paga foi realizada.
