# Inventário ativo — migração Media Studio

## Fontes ativas reaproveitadas

- `05-APLICACAO/services/json-store.cjs`: persistência JSON com escrita durável, validação de caminho físico, quarentena e backups.
- `05-APLICACAO/services/cloud-provider-service.cjs`: provedor de chat/modelos existente; não é um adaptador de geração de música/imagem/vídeo.
- `05-APLICACAO/services/model-router.cjs`, `tool-broker.cjs`, `context-broker.cjs`, `access-policy.cjs` e `quality-intelligence.cjs`: serviços existentes; a primeira fatia multimídia não altera nem presume contratos não validados destes módulos.
- `01-INTERFACE/`: shell Electron existente, preservada nesta etapa.
- `06-SERVIDOR-LOCAL/`: espaço ativo para o runtime/API independente.

## Novos arquivos da migração

- `03-MOTOR-IA/freebeat-workflows/`: catálogo, proveniência e contrato task-result.
- `05-APLICACAO/services/media-*.cjs`: job store, asset store, adaptadores e orquestrador.
- `06-SERVIDOR-LOCAL/media-api-server.cjs`, `media-runtime.cjs` e `studio-web/`: REST/SSE, runtime independente e estúdio web local.
- `07-CONFIGURACOES/media-presets.json`: opções iniciais de música, personagem e vídeo.
- `05-APLICACAO/tests/`: testes de contrato e integração local.

## Backups históricos

Todos os diretórios `05-APLICACAO/DOCUMENTACAO/ARQUITETURA/BACKUP_*` permanecem congelados e fora do escopo de edição. Não são fonte de verdade para novos módulos.

## Limitações da inspeção

O ZIP original Freebeat não estava acessível no ambiente conectado durante esta implementação; só havia resumo de seus IDs e finalidades. Os nomes das skills foram catalogados, mas os corpos `SKILL.md`, referências e `mcp.json` ainda não foram incorporados.
