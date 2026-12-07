# ADR-007 — Runtime híbrido do ORION Media Studio

- **Status:** Aceito para a primeira fatia de implementação.
- **Data:** 2026-12-07.
- **Decisão:** preservar o Electron como cliente desktop e introduzir uma Media API HTTP independente, consumível pela shell desktop e por uma interface web local.

## Contexto

O ORION já possui serviços de aplicação CommonJS, uma interface Electron e persistência local. A integração multimídia acrescenta upload/armazenamento de assets, tarefas longas e adaptadores para áudio, imagem e vídeo. Acoplar esses fluxos ao Renderer ou ao ciclo de vida do Electron impediria o reuso pelo navegador e complicaria filas/recuperação.

## Decisão e limites

1. O contrato de job e os serviços de domínio residem fora do Electron.
2. A Media API em `06-SERVIDOR-LOCAL/media-api-server.cjs` fornece REST e SSE.
3. O processo `media-runtime.cjs` é independente do Electron e usa o `JsonStore` existente para metadados; binários permanecem no diretório gerenciado `.orion/media`.
4. O estúdio web local é servido pelo mesmo processo em `/studio/`.
5. O cliente desktop existente permanece preservado; a integração IPC/Renderer com a Media API é etapa posterior, sem duplicar a lógica de domínio.
6. A autenticação local inicial é Bearer estático com identidade de operador única. Não é login SaaS, JWT multiusuário ou gestão de planos.
7. O bind padrão é loopback. A exposição remota exige autenticador de produção injetado e TLS em proxy confiável.
8. Adaptadores de provedores são injetáveis. O runtime padrão não faz geração real, não chama APIs pagas e não finge que resultados simulados são reais.
9. O executor de primeira fatia é serial e em processo. Redis/BullMQ, PostgreSQL e S3/R2 permanecem decisões de escala/implantação futura.

## Fluxo

1. Cliente autentica na Media API.
2. Cliente envia áudio/imagem ou solicita job.
3. API deriva o proprietário do contexto autenticado; não aceita `ownerId` informado no corpo.
4. Orquestrador valida a solicitação e persiste `queued`.
5. Executor transita para `processing`, chama adaptadores injetados e valida que cada saída foi ingerida no armazenamento gerenciado.
6. Job termina em `completed` ou `failed`; cliente acompanha status por REST ou SSE.
7. Consulta de jobs e assets sempre aplica o proprietário autenticado.

## Consequências

- Desktop e navegador podem compartilhar um único backend local.
- O primeiro estúdio web é uma interface local de desenvolvimento, não uma SaaS pública.
- A persistência local via JSON atende a uma instalação single-process, não a concorrência distribuída ou alta disponibilidade.
- Login multiusuário, billing, créditos, webhook de provedor, Redis, PostgreSQL, object storage, workers FFmpeg e renderização final não fazem parte desta entrega.
- O pacote Freebeat original ainda precisa ser importado para habilitar o conteúdo integral das skills e o manifesto MCP.
