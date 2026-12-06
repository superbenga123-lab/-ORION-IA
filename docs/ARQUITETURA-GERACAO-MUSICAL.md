# Arquitetura proposta — geração musical no ORION IA

**Revisão:** 2026-12-06  
**Estado:** especificação de domínio e integração; não implementada.

## 1. Objetivo

Permitir que o chat atual solicite criação musical real, com parâmetros, estimativa de custo, autorização explícita, execução assíncrona por um adaptador homologado, recepção e validação de arquivo, análise musical posterior, revisões e exportação.

O mesmo projeto também deve aceitar uma música existente importada pelo usuário. Geração de música e análise de áudio são capacidades separadas: o usuário pode importar uma faixa e avançar para produção audiovisual mesmo sem credenciais ou provedor musical ativo.

## 2. Fluxo de geração musical

    Solicitação no chat
      → interpretação e briefing musical
      → validação de letra e parâmetros
      → seleção de provedor/modelo e capacidade
      → estimativa atual de custo/limite
      → aprovação explícita do usuário
      → reserva no ledger
      → submissão ao provedor
      → polling/reconciliação da tarefa
      → download do áudio
      → validação + SHA-256 + metadados
      → análise de áudio
      → revisão/edição/regeneração
      → armazenamento e exportação

Não há chamada paga na etapa de interpretação, planejamento, validação local ou estimativa. A operação externa só acontece após aprovação no Main.

## 3. MusicGenerationRequest proposto

Campos comuns:
- requestId, projectId, correlationId;
- intent: TEXT_TO_MUSIC | LYRICS_TO_MUSIC | INSTRUMENTAL | RAP | COVER | EXTEND | REPLACE;
- prompt e/ou lyrics, sem enviar ambos quando o contrato do fornecedor proibir;
- language;
- genre/subgenre/style/mood;
- vocalMode: VOCAL | INSTRUMENTAL | PROVIDER_DEFAULT;
- targetDurationMs;
- tempoBpm, key, timeSignature, structure quando o modelo suportar;
- referenceAssetIds;
- providerId, modelId;
- outputFormat e numberOfOutputs;
- userRightsDeclaration;
- providerOptions normalizados e validados.

Não exigir que todo modelo respeite BPM, tonalidade, compasso ou letra. Cada adaptador publica suas capacidades e pode rejeitar parâmetro não suportado. Não simular suporte retirando silenciosamente parâmetros importantes.

## 4. MusicGenerationResult proposto

- jobId e providerTaskId;
- state;
- assets: audioAssetIds;
- lyricsReturned e structureReturned, se o fornecedor devolver;
- metadata: duration, codec, bitrate, sample rate, channels;
- provider/model/version;
- inputDigest e request provenance;
- costEstimate, costActual, currency, refund;
- warnings, safeError;
- licenseStatus e evidenceRefs.

A geração só fica COMPLETED quando o áudio estiver baixado e validado localmente. Resposta “sucesso” do provedor sem arquivo final não conclui o job.

## 5. Provedores musicais avaliados

### 5.1 MusicCreator AI

- Página Open API: https://www.musiccreator.ai/pt/open-api
- Base publicada: https://www.musiccreator.ai/openapi/v1
- Uma rota totalmente visível na página: POST /music/generate.
- Autenticação do exemplo: Authorization: Bearer.
- Exemplo de corpo publicado usa model V2_5, mode simple, prompt e instrumental false.
- A geração é descrita como assíncrona, com consulta periódica de status; tempo informado em geral de 1–2 minutos.
- Preço publicado por chamada: Generate US$ 0,10; Extend US$ 0,10; Cover US$ 0,10; Replace US$ 0,05. Uploads e consultas de status/saldo são anunciados como gratuitos.
- A documentação técnica completa não ficou acessível. Schemas/endpoints de Extend, Cover, Replace, polling, upload, download e saldo permanecem sem confirmação.
- Licença específica da API não é respondida na seção pública acessível. Não extrapolar direitos do produto web para API.

**Classificação:** adaptador de prioridade alta para prova de conceito, condicionado à obtenção de contrato técnico oficial integral e confirmação dos direitos para o uso API.

### 5.2 Google Lyria 3.5

- Documentação oficial de geração musical: https://aistudio.google.com/docs/music-generation
- Modelo divulgado: lyria-3.5.
- Gera canções completas com versos, refrões e pontes, com vocais, letras temporizadas e arranjos instrumentais; duração de alguns minutos, orientada por prompt.
- Entrada textual ou imagem; saída de áudio estéreo 44,1 kHz.
- Saída MP3 por padrão; WAV pode ser solicitado em response_format.
- Interactions API REST documentada em POST https://generativelanguage.googleapis.com/v1beta/interactions, com chave x-goog-api-key e Api-Revision 2026-05-20 no exemplo publicado.
- A página de preços consultada informa US$ 0,08 por música completa Lyria 3.5; sem tier gratuito nessa tabela.
- Áudio gerado contém marca d'água SynthID. Filtros podem bloquear prompts com voz específica de artista ou letras protegidas por direitos autorais.
- A documentação musical descreve saída e parâmetros, mas a análise de licença comercial/redistribuição de outputs deve ser concluída nos termos contratuais do fornecedor antes de produção.

**Classificação:** candidato prioritário para teste controlado de geração completa com vocais; validar latência, duração efetiva, suporte ao idioma pretendido, licenciamento, limites e estabilidade do Interactions API antes de adoção.

### 5.3 ACE-Step 1.5

- Repositório oficial: https://github.com/ACE-Music/ACE-Step-1.5
- O repositório declara licença MIT para o projeto e descreve geração local, Python API e REST API assíncrona.
- Documentação REST descreve POST /release_task, POST /query_result e download via GET /v1/audio?path=...; o servidor local padrão indicado pelo README abre API em localhost:8001.
- O README declara suporte a CUDA, ROCm, MPS, Intel XPU e CPU, com GPU recomendada. A família XL 4B usa cerca de 9 GB de VRAM para pesos e requer pelo menos 12 GB com offload/quantização ou 20 GB sem offload.
- O projeto declara funcionalidades como geração de música completa, análise de áudio com BPM/tonalidade/compasso e geração LRC; disponibilidade efetiva depende de modelo e configuração.
- Licença MIT do repositório não deve ser automaticamente aplicada a todo peso/modelo auxiliar ou dataset. Verificar licença de cada checkpoint e dependência antes de distribuir.
- CPU é opção técnica documentada, mas não equivale a performance adequada para uso interativo.

**Classificação:** candidato de execução local e controle de privacidade, condicionado a hardware/tempo, licenças dos checkpoints, segurança do servidor e isolamento do processo Python.

### 5.4 ElevenLabs Music

- Endpoint documentado: POST https://api.elevenlabs.io/v1/music.
- Autenticação: xi-api-key.
- Entrada por prompt textual ou composition_plan; as duas formas não podem ser usadas ao mesmo tempo.
- music_length_ms documentado entre 3.000 e 600.000 ms quando usado com prompt.
- Model IDs documentados: music_v1, music_v2 e music_v2_5.
- Formatos automáticos MP3 variam por geração/modelo; a página descreve opções de output_format. enable_logging=false/zero retention é reservado a clientes enterprise.
- A página de API consultada não apresenta um custo fixo por música nem direitos comerciais completos no endpoint. Preço e licença exigem análise contratual separada.

**Classificação:** candidato técnico forte pela clareza do contrato, com custo/licença pendentes.

### 5.5 Stability AI — Stable Audio 3.0

- API oficial: https://docs.stability.ai/api-reference
- Playground oficial mostra POST /v2beta/audio/stable-audio/text-to-audio para text-to-audio e exemplo de custo de 8 créditos (US$ 0,08) na interface consultada.
- Stable Audio 3.0 é assíncrono: recebe id de geração; consulta o endpoint de resultado até HTTP 202 (em processamento) ou 200 (arquivo pronto); os resultados são mantidos por 24 horas.
- A referência geral descreve multipart/form-data para inputs multimídia e saída em bytes ou JSON/base64 conforme Accept.
- Política oficial de licenciamento declara uso comercial em API pay-as-you-go, sujeito a Termos de Serviço e Acceptable Use Policy.
- Não assumir que esse modelo é equivalente a gerar canção pop completa com letra e performance vocal; validar limites concretos de duração, entrada, output e qualidade para o objetivo do ORION.

**Classificação:** candidato complementar para música instrumental, trilha e efeitos sonoros.

## 6. Matriz de comparação musical

| Provedor | Tipo | API / mecanismo | Custo público encontrado | Pontos pendentes |
|---|---|---|---|---|
| MusicCreator | Serviço remoto | API própria; rota Generate visível e tarefa assíncrona | US$ 0,10 Generate/Extend/Cover; US$ 0,05 Replace | Schemas das outras operações, polling, upload/download e licença API |
| Google Lyria 3.5 | Serviço remoto | Interactions API | US$ 0,08 por música completa na tabela consultada | Licença, disponibilidade, idioma, limites e comportamento em escala |
| ACE-Step 1.5 | Local/self-hosted | REST assíncrona/Python | Sem tarifa por chamada do fornecedor; hardware/energia/armazenamento próprios | VRAM/CPU, licença dos pesos, execução/isolamento, tempo |
| ElevenLabs Music | Serviço remoto | POST /v1/music | Não consolidado nesta revisão | Custo real por modelo/duração e licença |
| Stable Audio 3.0 | Serviço remoto | REST assíncrona | Exemplo público de 8 créditos / US$ 0,08 | Limites exatos, duração, foco musical e licença por uso concreto |

Todos os valores são os publicados nas páginas consultadas em 2026-12-06; não são cotação garantida ou custo contratado pelo usuário.

## 7. Análise de áudio — compartilhada por música e vídeo

A análise acontece tanto para arquivo importado como para geração recebida. Relatório proposto:

### Metadados objetivos
- duração, container, codec, sample rate, bit depth, canais, bitrate;
- peaks e loudness, quando as ferramentas estiverem disponíveis;
- hash e tamanho;
- waveform/thumbnail e proxies de reprodução.

### Estrutura e ritmo
- BPM estimado, método, possíveis ambiguidades (half-time/double-time);
- onset/beat grid com timestamp e confiança;
- compassos estimados somente quando o detector suportar;
- segmentos propostos: intro, verso, pré-refrão, refrão, ponte, instrumental, outro;
- mudanças de energia e dinâmica com timestamp.

### Conteúdo vocal
- detecção de trechos com voz;
- letra fornecida pelo usuário ou transcrição feita por serviço autorizado;
- alinhamento temporal de palavras/linhas com confiança;
- vocal stems apenas quando o usuário pedir e o algoritmo/provedor estiver homologado.

### Qualidade epistemológica
- cada campo pode ser MEASURED, ESTIMATED, MODEL_INFERRED ou USER_SUPPLIED;
- relatório informa versão do algoritmo, sample rate analisado, ferramentas, confiança e advertências;
- não usar “BPM exato” ou “refrão detectado” como certeza sem revisão humana.

## 8. MusicStructure e alinhamento temporal

Estrutura proposta:

    MusicStructure
      durationMs
      tempoCandidates[]
      beatGrid[]
      barGrid[]
      sections[]
      vocalSegments[]
      lyricCues[]
      energyCurve[]
      confidence
      sourceAnalysisVersion

Cada cue temporal tem t0Ms, t1Ms e source (USER_LYRICS, ASR, PROVIDER_ALIGNMENT, MANUAL_EDIT). O timeline de vídeo referencia o mesmo tempo-base. Isso permite trocar cortes, clipes e legendas sem recalcular tudo a partir de prompts.

## 9. Operações e custo

- Estimar antes de submeter.
- Mostrar provedor, modelo, operação, quantidade de saídas, unidade de cobrança, moeda, retries e incerteza de preço.
- Autorizar teto em USD ou moeda convertida com taxa e timestamp.
- Reservar orçamento ao criar o job.
- Registrar custo real e refunds retornados.
- Revalidar estimativa quando o usuário alterar parâmetros.
- Bloquear chamadas se preço/tabela estiver vencido ou não for conhecido, salvo confirmação expressa de custo máximo.
- Limite por projeto, por job e por dia; contador de regenerações.

## 10. Regras de seleção do primeiro provedor

Não escolher por marketing isolado. Pontuar:
- documentação API reproduzível e versionada;
- capacidade vocal e suporte de letra em português;
- qualidade e duração;
- preço e clareza de medição;
- upload/inputs e controle;
- taxa de sucesso, latência e idempotência;
- direitos comerciais e retenção;
- estabilidade e caminho para cancelar/reconciliar;
- facilidade de rodar sem rede em modo local.

A primeira fase real deve implementar apenas um adaptador musical e um modo instrumental/local alternativo se o hardware permitir. Adicionar vários provedores ao mesmo tempo multiplica superfícies de risco sem validar a cadeia principal.

## 11. Critérios de aceitação futura

- [ ] Música importada é processada sem provedor de geração.
- [ ] Parâmetros não suportados são rejeitados claramente.
- [ ] Custo e limite aparecem antes da aprovação.
- [ ] Nenhuma chamada faturável ocorre sem aprovação válida.
- [ ] Falha de rede após submit não causa retry pago cego.
- [ ] Arquivo de áudio é recebido e validado antes de concluir.
- [ ] SHA-256, metadados, licença e provenance são registrados.
- [ ] Análise registra confiança e origem de cada campo.
- [ ] Regeneração cria novo asset/revisão e preserva o anterior.
- [ ] Saída e letras podem ser exportadas sem depender do histórico de chat.

## 12. Fontes técnicas consultadas

- MusicCreator API: https://www.musiccreator.ai/pt/open-api
- Google Lyria 3.5: https://aistudio.google.com/docs/music-generation
- Google pricing: https://ai.google.dev/gemini-api/docs/pricing
- ACE-Step 1.5: https://github.com/ACE-Music/ACE-Step-1.5
- ACE-Step REST API: https://ace-step.github.io/ACE-Step-1.5/en/API
- ElevenLabs Music API: https://elevenlabs.io/docs/api-reference/music/compose
- Stability API: https://docs.stability.ai/api-reference
- Stability licensing: https://kb.stability.ai/knowledge-base/stable-audio-commerical-and-usage-licensing

Consulta em 2026-12-06. Não foram realizadas requisições de geração, uso de credenciais ou consumo de créditos.
