# Matriz comparativa — Buzzy, MusicCreator AI e arquitetura-alvo do ORION

**Revisão:** 2026-12-06  
**Objetivo:** separar experiência observada, recurso anunciado no site, API comprovada e capacidade a construir no ORION.

## 1. Leitura executiva

- **Buzzy** é a referência de experiência audiovisual: áudio → análise → direção criativa → storyboard → cenas → revisão → exportação.
- **MusicCreator** é a referência de suíte musical e API de geração, mas a API pública acessível não documenta com profundidade todas as ferramentas que o site anuncia.
- **ORION** deve ser proprietário da estrutura do projeto, análise, planejamento, storyboard, versões, arquivos, custos, autorizações, timeline e render local. Provedores externos executam operações especializadas, sem controlar o estado canônico do projeto.

Nenhuma das duas referências deve ser tratada como arquitetura interna conhecida. O desenho próprio deriva dos resultados funcionais públicos, não de cópia de implementação.

## 2. Legenda de evidência

| Estado | Significado |
|---|---|
| CONFIRMADO_SITE | Recurso descrito publicamente pela plataforma |
| CONFIRMADO_API | Endpoint, método ou parâmetro diretamente descrito em documentação oficial acessível |
| ANUNCIADO_API | Operação/serviço aparece na página de API, mas o schema detalhado não foi confirmado |
| CANDIDATO | Existe documentação ou página oficial relevante, mas precisa de homologação/avaliação de contrato, custo ou licença |
| NÃO_VERIFICADO | Não foi encontrada evidência pública suficiente nesta revisão |
| PROPOSTA_ORION | Recurso ou contrato recomendado para o ORION; ainda não implementado |

## 3. Matriz comparativa funcional

| Capacidade | Buzzy | MusicCreator | Proposta para ORION |
|---|---|---|---|
| Música gerada do texto | Não é o foco desta página | CONFIRMADO_SITE; API Generate anunciada e exemplo de rota disponível | MusicGenerationService + adaptadores independentes |
| Música gerada de letra | Não é o foco desta página | CONFIRMADO_SITE; API schema específico ainda não confirmado | MusicGenerationRequest com letra e estrutura versionadas |
| Música instrumental | Música como entrada do vídeo | CONFIRMADO_SITE; campo instrumental no exemplo API | Opção explícita e validada por adaptador |
| Upload de música pronta | CONFIRMADO_SITE: MP3/link compatível | Ferramentas de edição e entrada variam no site; API de upload não confirmada | AudioImportService isolado do chat AttachmentService |
| Análise de BPM/tempo | CONFIRMADO_SITE: ritmo/andamento | Calculadora BPM no site | AudioAnalysisService próprio + confiança/versão |
| Estrutura musical | CONFIRMADO_SITE: estrutura/clima | Texto/produção musical; análise de estrutura não confirmada na API | Segmentos e beat grid com origem temporal |
| Foto como entrada para música | Não identificado nesta página | CONFIRMADO_SITE | Opcional, não bloquear primeira versão |
| Rap | Inspiração/modelos de videoclipe de rap | CONFIRMADO_SITE | Modo criativo dentro do briefing musical |
| Covers | Não é o foco | CONFIRMADO_SITE; operação API anunciada, schema não confirmado | Adaptador quando contrato e direitos forem validados |
| Extend musical | Não é o foco | CONFIRMADO_SITE; operação API anunciada | Adaptador, após schema oficial |
| Replace musical | Não é o foco | Ferramenta no site; operação API anunciada | Adaptador, após schema e regras de segmento |
| Stem splitting | Não comprovado nesta página | CONFIRMADO_SITE; API não confirmada | Serviço independente ou adaptador homologado |
| Remoção de vocais | Não comprovado nesta página | CONFIRMADO_SITE; API não confirmada | Serviço opcional |
| MIDI | Não identificado | CONFIRMADO_SITE (editor e áudio para MIDI no menu) | Fase posterior, fora do MVP |
| Masterização | Não identificado | CONFIRMADO_SITE | Serviço opcional, fora do MVP |
| Direção criativa | CONFIRMADO_SITE | Ferramentas de criação musical, não equivalentes a direção de videoclipe | CreativeDirectionService |
| Upload de referência visual | CONFIRMADO_SITE | Foto-para-música no site, não prova API para vídeo | Asset Manager + referências aprovadas |
| Personagem recorrente | CONFIRMADO_SITE: imagem/ personagem para aparência/figurino/estilo | Não comprovado na API | VisualBible e CharacterBible |
| Cenários recorrentes | Continuidade visual é anunciada; gestão formal de cenários não detalhada | Não comprovado | ScenarioReference versionada |
| Storyboard | CONFIRMADO_SITE: planejar/revisar | Não é o foco da API musical | StoryboardService |
| Cena individual | CONFIRMADO_SITE: atualizar cena | Não é o foco | SceneService com revisão imutável |
| Lip sync | CONFIRMADO_SITE, resultado variável | Geração de voz/canto no site; sincronização audiovisual pela API não confirmada | Recurso por adaptador, gate de qualidade |
| Sincronização musical | CONFIRMADO_SITE: ritmo/tempo/estrutura orientam cortes/movimento/transições | Não é a finalidade da API musical | SyncPlanner e TimelineService |
| Letra/legenda temporal | CONFIRMADO_SITE: editar letra/legendas | Letra e conteúdo musical no site | CaptionTrack independente e alinhamento temporal |
| Timeline editável | Não detalhada tecnicamente na página | Não é o foco | Proposta ORION; timeline própria |
| Renderização final local | Exportação é anunciada, motor não divulgado | Exportação de áudio no produto | RenderService com FFmpeg/FFprobe avaliados |
| Export MP3/WAV | Não é foco | Produtos de música oferecem arquivos; formatos variam por ferramenta | Artefatos validados e metadados |
| Export de vídeo | Proporções 16:9, 9:16, 1:1 | Buzzy tem a referência mais direta para MV | MP4 primeiro; formatos e codecs em preset |
| Custos por operação | Dependem de plano/modelo; não publicados integralmente nesta página | API: Generate/Extend/Cover US$ 0,10, Replace US$ 0,05 por chamada | CostLedger e aprovação antes de cada job pago |
| API pública | Não identificada para este fluxo na pesquisa pública | Página de Open API presente; documentação integral de endpoints parcialmente inacessível | Adaptadores somente com contrato oficial |
| Histórico e versões | Revisão de cenas declarada, esquema não publicado | Site com ferramentas de edição; esquema não publicado | Histórico local, revisões imutáveis e manifest |
| Licença comercial | Depende de plano/recursos/termos; usuário deve ter direitos de entrada | Site anuncia licença; escopo API exige confirmação | Direito por asset/job/export com evidência |

Fontes principais:
- Buzzy: https://www.buzzy.now/pt/features/ai-music-video
- MusicCreator: https://www.musiccreator.ai/pt
- MusicCreator API: https://www.musiccreator.ai/pt/open-api
- MusicCreator preços: https://www.musiccreator.ai/pt/pricing

## 4. Comparação dos fluxos

### Buzzy — produzir videoclipe a partir de música

    Arquivo ou link de música
      → análise de ritmo/andamento/estrutura/clima
      → briefing e referência visual
      → direção narrativa ou performance
      → storyboard
      → geração de cenas
      → revisão/ajuste por cena
      → edição de letra/legenda
      → exportação em proporção escolhida

### MusicCreator — criar/editar música

    Texto / letra / ideia visual / ferramenta musical
      → seleção de ferramenta e parâmetros
      → geração ou edição
      → revisão e processamento
      → exportação da faixa

    API confirmada:
    POST /openapi/v1/music/generate
      → tarefa assíncrona
      → consulta de estado (rota exata ainda não validada)
      → resultado de áudio (schema de download não validado)

### ORION — fluxo integrado proposto

    Chat existente
      → MediaProject
      → escolher gerar ou importar música
      → analisar áudio
      → aprovar briefing e orçamento
      → gerar/selecionar faixa
      → CreativeBrief + VisualBible
      → storyboard editável
      → aprovar plano de cenas/custo
      → gerar/revisar cenas individualmente
      → timeline multipista
      → renderizar localmente
      → validar e exportar

## 5. Decisões de produto derivadas

1. O projeto audiovisual deve ser criado em torno de uma faixa de áudio principal; a faixa é a fonte temporal canônica.
2. Toda geração de vídeo começa por uma ou mais cenas de storyboard, e não por um único prompt de videoclipe sem rastreabilidade.
3. A geração de cada cena é uma operação individual e auditável, com custo, provedor, modelo, parâmetros, referências e revisão.
4. A continuidade visual é gerida pelo ORION por Bíblia Visual e referências persistidas; o modelo externo recebe o subconjunto de contexto que suporta.
5. O editor local é o ponto de montagem final; provedores externos retornam clipes/cenas, não o projeto inteiro.
6. Os serviços do ORION devem continuar funcionando com áudio importado mesmo quando nenhum provedor pago estiver configurado.
7. O chat atual permanece a interface de comando e aprovação. Não haverá equipe de agentes internos nesta fase.
8. A API de música, API de vídeo, APIs de imagem e ferramentas locais são contratos distintos, embora compartilhem Media Core.

## 6. Prioridade de integração sugerida

| Prioridade | Recurso | Razão |
|---|---|---|
| P0 | MediaProject, MediaAssetStore, MediaJobService, CostLedger | Fundação compartilhada; previne inconsistência e cobrança sem controle |
| P1 | Importar áudio e analisar | Permite criar vídeo com músicas já existentes sem depender de geração |
| P2 | Um provedor de geração musical | Validar ciclo real de job/arquivo/custo |
| P3 | Briefing, Bíblia Visual e storyboard | Faz o planejamento revisável antes do custo de vídeo |
| P4 | Um provedor de imagem e um provedor de vídeo | Validar referência visual e geração por cena |
| P5 | Timeline e render local | Fecha o fluxo de ponta a ponta e reduz dependência de exportação de terceiros |
| P6 | Outros provedores, stems, MIDI, masterização e features avançadas | Expandir depois que a cadeia principal estiver estável |

## 7. Lacunas que permanecem

- A API do MusicCreator precisa de documentação OpenAPI/contratos completos fornecidos pelo fabricante.
- A Buzzy não revelou internals nem API pública verificável para este fluxo.
- Custos por plano/modelo de Buzzy não foram validados para uma conta específica.
- Direitos comerciais específicos de chamadas MusicCreator API precisam ser confirmados no contrato aplicável.
- A qualidade de consistência de personagem e lip sync exige testes comparativos reais; página de marketing não basta.
- As capacidades e os preços dos fornecedores de vídeo mudam com frequência; devem ser armazenados com data/versão na matriz de provedores e revalidados antes de cada integração.
