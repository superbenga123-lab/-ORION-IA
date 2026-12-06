# Buzzy — engenharia reversa funcional do fluxo de videoclipe

**Revisão:** 2026-12-06  
**Fonte primária:** https://www.buzzy.now/pt/features/ai-music-video  
**Tipo de investigação:** páginas e descrições públicas do produto. Não houve acesso a conta, área privada, tráfego autenticado ou código proprietário.

## 1. Conclusão executiva

A Buzzy apresenta uma jornada de produção audiovisual orientada pela música: o usuário fornece uma faixa, informa uma direção criativa e recebe uma proposta de storyboard/vídeo que pode ser refinada por cena, incluindo letra/legendas, com exportação em formatos de proporção social. O diferencial funcional anunciado não é somente gerar clipes isolados, mas organizar conceito, história, tomadas e ritmo antes da geração.

A página pública sustenta uma referência de experiência para o ORION, mas não revela a arquitetura interna, os algoritmos de análise, os contratos de API, os provedores realmente selecionados em cada etapa nem os critérios técnicos de renderização. As afirmações abaixo são, portanto, capacidades anunciadas pela interface/documentação pública, não uma validação independente da qualidade de cada geração.

## 2. Evidências públicas identificadas

| Área | Evidência pública | Estado da evidência |
|---|---|---|
| Entrada musical | Upload MP3 ou link de música compatível | Declarado na página de produto |
| Análise musical | Ritmo, andamento, estrutura e clima da faixa | Declarado; algoritmo e precisão não publicados |
| Direção criativa | Conceito, história, tomadas e ritmo planejados antes do vídeo | Declarado |
| Sincronização | Cortes, movimento e transições acompanham a música | Declarado |
| Lip sync | Movimento da boca ajustado aos vocais e à letra | Declarado; resultado variável conforme áudio, referência e configurações |
| Continuidade de artista | Imagem de referência ou criação de personagem para manter aparência, figurino e estilo | Declarado |
| Direção visual | Clima, cor, iluminação, estilo de câmera e direção geral; presets ou descrição textual | Declarado |
| Storyboard | Revisar o storyboard e atualizar cenas individuais | Declarado |
| Letra/legendas | Editar letra e legendas | Declarado |
| Exportação | Proporções 16:9, 9:16 e 1:1 | Declarado; resolução, duração e opções dependem do plano/modelo |

Fontes: página oficial, seções de recursos, fluxo em três passos e perguntas frequentes:  
- https://www.buzzy.now/pt/features/ai-music-video

## 3. Jornada funcional reconstruída

### Etapa A — seleção e entrada da faixa

1. O usuário inicia um fluxo de videoclipe ou escolhe um modelo/exemplo de videoclipe.
2. Envia um MP3 ou cola um link compatível.
3. A plataforma anuncia uma análise inicial da faixa, envolvendo ritmo, andamento, estrutura e clima.
4. A página ilustra escolha de modelo como parte da preparação, mas não especifica a lista de modelos elegíveis por tipo de cena nem a política de seleção automática.

**O que não foi divulgado:** lista exaustiva de codecs, duração máxima de upload, limites do link, tratamento de direitos autorais, tamanho máximo, transcodificação, algoritmo de BPM ou resposta estruturada da análise.

### Etapa B — briefing e direção visual

O usuário descreve o que deseja ver, adiciona uma imagem de referência, escolhe uma direção narrativa ou de performance e define a proporção de saída. A descrição visual pode começar em texto livre ou em presets; a direção citada inclui clima, paleta/cor, iluminação, estilo de câmera e direção geral.

Para o ORION, isso deve ser convertido num briefing versionado, não enviado diretamente como um único prompt opaco ao provedor. O briefing deve separar:
- intenção narrativa;
- objetivo emocional;
- estilo visual;
- linguagem de câmera;
- iluminação e paleta;
- personagens e referências autorizadas;
- modo de vídeo (narrativo, performance ou híbrido);
- proporção e restrições de entrega.

### Etapa C — planejamento antes da geração

A Buzzy descreve uma etapa em que a IA planeja conceito, história, tomadas e ritmo antes de produzir o vídeo. A sequência pública pode ser representada assim:

    Faixa + análise musical
        → briefing e direção visual
        → conceito e narrativa
        → storyboard / tomadas
        → geração de vídeo
        → revisão de cenas e texto
        → exportação

A página não fornece um esquema de storyboard, número máximo de tomadas, lógica exata de duração nem uma regra verificável de mapeamento de compasso para corte. O ORION deve projetar esses elementos explicitamente e tornar a decisão editorial revisável.

### Etapa D — sincronização musical e performance

São anunciadas duas classes de sincronização:

- **Sincronização rítmica:** cortes, movimentos e transições acompanham ritmo, tempo e estrutura musical.
- **Lip sync:** movimentos de boca acompanham vocais e letra em cenas de performance.

A própria Buzzy ressalva que o lip sync varia com a qualidade/adequação do áudio, a imagem de referência e as configurações de geração. Não deve ser tratado como garantia de correspondência fonema-a-fonema nem como substituto de alinhamento temporal de letra.

No ORION, a sincronização deve usar uma linha temporal musical analisada e preservar a origem temporal das marcações. A sincronização labial precisa ser uma capacidade opcional do adaptador/provedor, validada por cena e nunca pressuposta para todos os modelos.

### Etapa E — revisão e exportação

A jornada pública permite revisar o storyboard, atualizar cenas individuais, editar letra e legendas e exportar em 16:9, 9:16 ou 1:1. A página avisa que resolução, duração e opções variam conforme plano e versão do produto. A página também condiciona uso comercial aos planos, recursos e termos e exige que o usuário detenha direitos sobre música, imagem, semelhança, marcas e demais materiais.

A regra de produto recomendada para o ORION é preservar versões imutáveis por cena. Regenerar uma tomada deve produzir uma nova revisão, sem sobrescrever a tomada aprovada nem alterar cenas irmãs.

## 4. Modelo de domínio que a experiência sugere

A experiência pública justifica as seguintes entidades propostas para o ORION (não são contratos conhecidos da Buzzy):

- **MusicSource:** faixa local ou origem externa validada.
- **AudioAnalysisReport:** duração, BPM estimado, grade de batidas, estrutura, energia, segmentos vocais e níveis de confiança.
- **CreativeBrief:** narrativa, performance, mood, estilo, paleta, câmera, proporção e restrições.
- **VisualBible:** identidade visual canônica do projeto, personagens, figurinos, cenários e referências.
- **Storyboard:** sequência ordenada de cenas e objetivo narrativo.
- **Scene:** intervalo musical, plano, prompt, referências, continuidade, provedor/modelo e estado.
- **SceneRevision:** histórico imutável de cada tentativa/resultado.
- **CaptionTrack:** letra/legenda, idioma, fonte e alinhamento temporal.
- **ExportPreset:** proporção e perfil técnico de entrega.

## 5. Requisitos transferíveis ao ORION

| ID | Requisito proposto | Critério verificável futuro |
|---|---|---|
| BZ-01 | Importar áudio de forma gerenciada | Arquivo validado, metadados e SHA-256 registrados |
| BZ-02 | Analisar música antes do storyboard | Relatório com duração, BPM/beat grid, segmentos e confiança |
| BZ-03 | Briefing visual editável | Usuário pode revisar e salvar versões do briefing |
| BZ-04 | Gerar storyboard antes de consumir vídeo | Cenas com objetivo, duração e relação com música |
| BZ-05 | Manter Bíblia Visual | Identidades/referências canônicas ligadas a cenas |
| BZ-06 | Regenerar uma cena isolada | Nova revisão sem alterar cenas aceitas |
| BZ-07 | Sincronizar cortes com estrutura musical | Posições dos cortes rastreáveis a beat/segmentos |
| BZ-08 | Editar letra e legendas | Faixa de texto temporal independente da geração visual |
| BZ-09 | Oferecer 16:9, 9:16 e 1:1 | Export presets com validação de resolução/crop |
| BZ-10 | Exibir limitações e direitos | Avisos de qualidade, uso comercial e direitos de entrada |

## 6. O que não foi possível confirmar

- Algoritmo de BPM, detecção de batidas e segmentação.
- Uso de áudio stems/vocais isolados na análise.
- Se as cenas são geradas em lote, em sequência ou por um plano interno.
- Modelo de dados e contratos do storyboard.
- Disponibilidade de API pública da Buzzy para este fluxo.
- Endpoint, autenticação, preço por geração e política de falhas.
- Limites de duração de faixa, cenas, resolução e tamanho de arquivo além do que varia por plano/modelo.
- Formatos de exportação além das proporções divulgadas.
- Garantia técnica de consistência de personagem entre provedores/modelos.

A página pública lista diversos modelos no catálogo geral da Buzzy, mas isso não comprova que todos estejam disponíveis no fluxo específico de videoclipe musical, para toda conta ou plano.

## 7. Implicações para arquitetura

1. Tratar a Buzzy como benchmark de fluxo de produto, não como provedor nem como arquitetura a copiar.
2. Separar análise musical, planejamento criativo, storyboard, geração de cena, edição e renderização.
3. Fazer storyboard e revisão precederem as operações pagas de vídeo.
4. Modelar continuidade por referências canônicas e versões, reconhecendo que modelos generativos podem variar.
5. Não prometer lip sync ou sincronização perfeita sem teste de cada adaptador.
6. Definir direitos sobre música, imagem, pessoa/semelhança e marca como requisito de entrada e de exportação.

## 8. Referências e data da consulta

- Página do produto: https://www.buzzy.now/pt/features/ai-music-video
- Recursos, direção, sincronização, personagens, estilo e edição: mesma página, seções “Principais recursos”.
- Fluxo em três passos: mesma página, seção “Crie um vídeo musical em 3 passos”.
- Limitações e uso comercial: mesma página, FAQ.

Consulta documental realizada em 2026-12-06. A página do fornecedor pode mudar; revisar antes de implementar adaptador ou reproduzir limites comerciais.
