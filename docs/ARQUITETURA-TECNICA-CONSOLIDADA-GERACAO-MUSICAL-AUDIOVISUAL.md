# Arquitetura técnica consolidada — geração musical e audiovisual

**Estado:** índice documental consolidado, revisado em 2026-12-06.  
**Base arquitetural observada:** main @ d85fbf7fdb8d8463f60e559fffe460ed78a13c0d.  
**Natureza:** documentação de arquitetura proposta. Nenhuma das capacidades de mídia descritas está implementada por este documento.

## 1. Finalidade deste documento

Este arquivo é o ponto de entrada para a arquitetura de produção musical e audiovisual do ORION IA. A versão anterior deste documento, incluída pela PR #9 (commit de origem c2cdd0f3edfa728daf903d850e9446c5bab45337), foi substituída nesta branch por este índice para evitar duas especificações concorrentes e conservar uma fonte de verdade documental.

O conteúdo original permanece recuperável no histórico Git e na branch main até a revisão/merge desta Pull Request. Os documentos listados abaixo tornam-se a especificação detalhada proposta.

## 2. Documentos normativos desta proposta

| Documento | Responsabilidade |
|---|---|
| docs/engenharia-reversa/BUZZY-ENGENHARIA-REVERSA-FUNCIONAL.md | Fluxo público de vídeo musical da Buzzy, recursos anunciados, evidência e lacunas |
| docs/engenharia-reversa/MUSICCREATOR-ENGENHARIA-REVERSA-FUNCIONAL.md | Recursos do site MusicCreator separados da API pública, endpoints, preços e lacunas |
| docs/engenharia-reversa/MATRIZ-COMPARATIVA-DE-REFERENCIAS.md | Matriz Buzzy × MusicCreator × capacidade proposta do ORION |
| docs/ARQUITETURA-MEDIA-CORE.md | Camada central de mídia, componentes, estado, jobs, aprovação, IPC, armazenamento e segurança |
| docs/ARQUITETURA-GERACAO-MUSICAL.md | Geração musical, análise de áudio, contratos e provedores candidatos |
| docs/ARQUITETURA-GERACAO-AUDIOVISUAL.md | Direção, Bíblia Visual, storyboard, cenas, lip sync, timeline, render e vídeo |
| docs/PLANO-DE-ADAPTACAO-MIGRACAO-INCREMENTAL.md | Reuso do legado, fases, gates, testes e autorização |

## 3. Decisões arquiteturais consolidadas

1. Preservar o runtime Electron existente e a composição CommonJS ativa.
2. Manter chat atual como centro de comunicação/controle; não criar equipe interna autônoma de agentes nesta fase.
3. Criar Media Core como serviços de domínio separados dos provedores LLM.
4. Manter credenciais, chamadas externas, aprovação financeira, import/download e subprocessos no Main.
5. Usar IPC explícito pelo Preload; não expor APIs genéricas ao Renderer.
6. Manter binários em armazenamento gerenciado e metadados em manifests versionados.
7. Criar MediaJobService próprio; não converter ProjectExecutionManager ou HistoryStore em fila de mídia.
8. Reutilizar ProjectTrashService; não duplicar lixeira.
9. Usar aprovação one-shot vinculada ao payload/custo para qualquer operação faturável.
10. Exigir validação real do arquivo final e provenance antes de declarar geração/render concluído.
11. Versionar VisualBible, Storyboard, SceneRevision e Timeline; regeneração de cena não sobrescreve revisão aceita.
12. Revalidar API, preços e termos de cada provedor antes da implementação.

## 4. Estado atual versus arquitetura proposta

### Observado na base
- Electron 0.2.9 / runtime Electron 45.4.1.
- Main/Preload CommonJS, Renderer PRO e Composition Root.
- Chat, sessões, projetos, permissões, provedor de chat e lixeira já existentes.
- Importação de chat aceita documentos e imagens, mas não mídia de áudio/vídeo.
- Não foram localizados serviços ativos de geração de música, geração de vídeo por cena, jobs de mídia, timeline ou render.

### Proposto, ainda não implementado
- MediaProject, MediaAssetStore, MediaJobService, MediaProviderRegistry/Adapters, CostLedger, UserApprovalService.
- AudioImport/Analysis, MusicGeneration, CreativeDirection, VisualBible, Storyboard, Scene/SceneRevision, Timeline, Render e Quality.
- Novos canais IPC orion:media:* e Workspace de Mídia integrado à shell existente.

## 5. Limitações da investigação

A Buzzy foi analisada como referência funcional pública; nenhum código interno, conta privada ou API privada foi acessado. O MusicCreator foi analisado separando catálogo do site da documentação da API; parte dos contratos da API e o alcance da licença comercial para chamadas API permanecem não confirmados. Kling, Runway, Google Omni e ferramentas locais são candidatos, não integrações homologadas.

A REA foi escolhida pelo usuário como recurso autorizado, mas sua integração MCP/CLI não estava exposta no contexto de ferramentas desta sessão. Hydra também não estava disponível. Nenhuma delas foi instalada ou configurada. Nenhuma chamada paga de geração foi realizada.

## 6. Próximos passos

1. Revisar esta documentação e aprovar a arquitetura/ordem de fases.
2. Em missão posterior autorizada, implementar apenas a Fase 0 do Media Core.
3. Homologar importação e análise de áudio antes de integrar vários provedores.
4. Escolher um adaptador de música e um adaptador de vídeo após confirmar contrato, custo, licença e qualidade.
5. Desenvolver timeline/render apenas depois de jobs e assets serem confiáveis.

Ver o plano detalhado em docs/PLANO-DE-ADAPTACAO-MIGRACAO-INCREMENTAL.md.
