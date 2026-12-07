# Ordem de migração — ORION IA + Freebeat Media Studio

## Fonte de verdade

A implementação acontece em branch de feature, fora de `BACKUP_*`. O código ativo do ORION é preservado; arquivos históricos não são editados nem tratados como fonte de runtime.

## Alvo arquitetural

Runtime híbrido: Electron desktop preservado + Media API HTTP independente + estúdio web local. O núcleo multimídia fica desacoplado do Renderer e reutiliza o `JsonStore` existente para metadados e filesystem gerenciado para binários.

## Entregas desta primeira fatia

- Contrato de jobs versionado e catálogo documentado de workflows Freebeat.
- Armazenamento owner-scoped de jobs e assets com validação de tipo, hash e chaves relativas.
- Fronteira de adaptadores de áudio, imagem e vídeo.
- Orquestrador assíncrono com transições de estado, idempotência e recuperação de jobs.
- API REST + SSE autenticada e limitada a loopback por padrão.
- Estúdio web local e presets.
- Testes de contrato e documentação operacional.

## Restrições

Não gravar credenciais no Git. Não habilitar chamadas pagas nem geração simulada como resultado real. Não expor a API à rede pública sem autenticação multiusuário e TLS. Não editar backups. Não afirmar que as skills originais foram importadas enquanto os ZIPs não estiverem disponíveis.

## Etapas ainda abertas

1. Importar os arquivos originais do Freebeat e verificar licença, referências e manifesto MCP.
2. Implementar e homologar adaptadores reais de cada provedor.
3. Conectar a shell Electron à mesma API por IPC seguro.
4. Implementar renderer/worker de mídia (incluindo FFmpeg quando disponível).
5. Projetar autenticação multiusuário, quotas e persistência/filas distribuídas antes de uma oferta SaaS.
